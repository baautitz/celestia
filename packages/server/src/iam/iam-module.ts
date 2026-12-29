import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { CookieOptions } from "hono/utils/cookie";
import { zValidator } from "../validation.js";
import { z } from "zod";
import { defineModule, type ModuleDef } from "@platform/core/module";
import type { AuthTokens, JWTAccessPayload, PermissionItem, User } from "@platform/shared";
import { grantDeniedMessage, missingGrants } from "./can-grant.js";
import { IAM_PERMISSIONS } from "./iam-permissions.js";
import { getAuthenticatedUser, requireAdmin, requirePermission } from "./middleware.js";
import { hasPermission } from "./has-permission.js";
import { TokenService } from "./token-service.js";
import type { SessionService } from "./session-service.js";
import type { SessionRecord } from "./session-store.js";
import { ConflictError, NotFoundError, RoleNotFoundError, UserNotFoundError, type UserStore } from "./user-store.js";
import {
  CertificateAuthorityUnavailableError,
  CertificateAuthorityValidationError,
  DeviceNotFoundError,
  DeviceStillActiveError,
  type CertificateAuthorityClient,
} from "./certificate-authority-client.js";
import type { AuditLog } from "../audit/audit-log.js";
import { DEVICE_AUDIT_TARGET, IAM_AUDIT_PLUGIN, ROLE_AUDIT_TARGET, USER_AUDIT_TARGET, declareIamAudit } from "./iam-audit.js";
import { LoginRateLimiter } from "./login-rate-limiter.js";
import { PASSWORD_RULES, PasswordService, PasswordPolicySchema } from "./password-service.js";

/** Pasta de migrations do Module `iam` (schema Postgres "iam"). */
export const IAM_MIGRATIONS = { folder: resolve(import.meta.dirname, "migrations"), schema: "iam" };

export interface IamModuleDeps {
  userStore: UserStore;
  /** Permissões `system:*` de áreas ainda não modularizadas, registradas no catálogo junto das do iam. */
  extraPermissions?: readonly PermissionItem[];
  tokenService: TokenService;
  /** Refresh tokens opacos: rotação a cada uso e detecção de reuso. */
  sessions: SessionService;
  auth: MiddlewareHandler;
  withAdminBypass: (payload: JWTAccessPayload) => JWTAccessPayload;
  /** Autoridade certificadora: dona dos Dispositivos e do certificado que cada um apresenta. */
  certificateAuthority: CertificateAuthorityClient;
  auditLog: AuditLog;
  /** Limite de tentativas de login; por padrão 5 falhas por username e 20 por IP a cada 15 min. */
  loginRateLimiter?: LoginRateLimiter;
}

let dummyHash: string | undefined;
/** Hash descartável para igualar o tempo do login quando o usuário não existe. */
function getDummyHash(): string {
  dummyHash ??= PasswordService.hash(`${randomUUID()}Aa1!`);
  return dummyHash;
}

const REFRESH_COOKIE = "refresh_token";
/** Cookie do Desafio de Certificado: só vale entre a senha e a volta da CA. */
const LOGIN_CHALLENGE_COOKIE = "login_challenge";

/**
 * Opções dos cookies de autenticação, as mesmas para gravar e para apagar (o navegador só remove o cookie
 * quando path e `Secure` coincidem). `Secure` em produção (HTTPS); fora dela o cookie precisa funcionar em http://localhost.
 */
const cookieOptions = (maxAge?: number): CookieOptions => ({
  path: "/api/auth",
  httpOnly: true,
  sameSite: "Lax",
  ...(maxAge === undefined ? {} : { maxAge }),
  secure: process.env.NODE_ENV === "production",
});

const ADMIN_TARGET_ONLY = "Somente administradores podem inativar outro administrador.";
const CERTIFICATE_REQUIRED = "Dispositivo não autorizado.";
const SESSION_LOCKED = "Sessão bloqueada por inatividade.";
const CERTIFICATE_EXEMPTION_ADMIN_ONLY = "Somente administradores podem alterar o acesso sem certificado.";
const WILDCARD_ADMIN_ONLY = "Somente administradores podem conceder acesso total (*) a um grupo de acesso.";

/**
 * Module `iam`: autenticação (/api/auth), Users e Roles (/api/iam).
 *
 * Eventos (before/after; o payload nunca carrega senha nem passwordHash):
 * iam.login, iam.user.create, iam.user.update, iam.user.delete, iam.user.reset_password,
 * iam.role.create, iam.role.update, iam.device.create, iam.device.update, iam.device.revoke. Um `before` que cancela responde 409 com o motivo.
 */
export function createIamModule({
  userStore,
  certificateAuthority,
  auditLog,
  extraPermissions = [],
  tokenService,
  sessions,
  auth,
  withAdminBypass,
  loginRateLimiter = new LoginRateLimiter(),
}: IamModuleDeps): ModuleDef {
  return defineModule({
    id: "iam",
    version: "1.0.0",
    prefix: "/api",
    permissions: IAM_PERMISSIONS,
    migrations: IAM_MIGRATIONS,
    register({ routes, events, permissions, services }) {
      // Só estes campos saem para outros Modules (ADR 0002): nunca passwordHash, Role ou e-mail.
      services.expose("users", {
        list: async () => (await userStore.listUsers()).map(({ id, fullname, username, status }) => ({ id, fullname, username, status })),
      });
      declareIamAudit(auditLog);
      permissions.registerProvider(() => extraPermissions.map((p) => ({ ...p, module: p.module ?? "system" })));
      const cancelled = (c: Context, reason: string) => c.json({ error: reason }, 409);
      const P = IAM_PERMISSIONS.keys;
      const recordIamAudit = (actor: { id: string; name: string }, action: string, target: { type: string; id: string }, attributes: Record<string, unknown>, device?: { id: string; name: string }) =>
        auditLog.record({ plugin: IAM_AUDIT_PLUGIN, action, actor, target, attributes, device });
      /** Audita um evento da sessão em nome do dono dela (o endpoint é chamado só com o cookie, sem Access Token). */
      const auditSession = async (userId: string, action: string) => {
        const owner = await userStore.findById(userId);
        if (owner) await recordIamAudit({ id: owner.id, name: owner.fullname }, action, { type: USER_AUDIT_TARGET, id: owner.id }, { username: owner.username });
      };
      const requestActor = (c: Context) => {
        const caller = getAuthenticatedUser(c);
        return { id: caller.sub, name: caller.fullname };
      };

      const completeLogin = async (c: Context, user: User, usedDevice?: { id: string; name: string }, withoutDeviceReason: "no_device" | "ca_unavailable" = "no_device") => {
        loginRateLimiter.recordSuccess(user.username);
        const role = await userStore.getRole(user.roleId);
        const ran = await events.run("iam.login", { userId: user.id, username: user.username }, async () => {
          const access = await tokenService.generateAccessToken(user, role || undefined, usedDevice);
          const refresh = await sessions.open(user, usedDevice?.id);
          return { accessToken: access.token, refreshToken: refresh.token, payload: access.payload };
        });
        if (ran.cancelled) return cancelled(c, ran.reason);
        const { accessToken, refreshToken, payload } = ran.result;
        if (usedDevice) {
          await recordIamAudit({ id: user.id, name: user.fullname }, "login_with_device", { type: DEVICE_AUDIT_TARGET, id: usedDevice.id }, { username: user.username, deviceName: usedDevice.name }, usedDevice);
        } else {
          await recordIamAudit({ id: user.id, name: user.fullname }, "login_without_certificate", { type: USER_AUDIT_TARGET, id: user.id }, { username: user.username, reason: withoutDeviceReason });
        }

        // O refresh token vive só no cookie HttpOnly: o corpo da resposta nunca o carrega.
        setCookie(c, REFRESH_COOKIE, refreshToken, cookieOptions());

        const body: AuthTokens = { accessToken, expiresIn: tokenService.accessTtlSeconds, idleSeconds: sessions.idleSeconds, user: withAdminBypass(payload) };
        return c.json(body);
      };

      routes.post(
        "/auth/login",
        zValidator("json", z.object({ username: z.string(), password: z.string() })),
        async (c) => {
          const { username, password } = c.req.valid("json");
          const retryAfter = loginRateLimiter.retryAfterSeconds(username);
          if (retryAfter > 0) {
            c.header("Retry-After", String(retryAfter));
            return c.json({ error: "Muitas tentativas de login. Tente novamente mais tarde." }, 429);
          }
          const user = await userStore.findByUsername(username);

          // Mesma mensagem e mesmo custo (hash dummy) para inexistente, senha errada e inativo.
          const isPasswordValid = PasswordService.verify(password, user?.passwordHash || getDummyHash());
          if (!user || user.status === "inactive" || !isPasswordValid) {
            loginRateLimiter.recordFailure(username);
            return c.json({ error: "Credenciais inválidas." }, 401);
          }

          // Depois da senha, todo login passa pela CA, que lê o certificado do navegador e o devolve pelo callback
          // (/auth/login/certificate). Sem a opção de acesso sem certificado, o Dispositivo ativo é obrigatório; com
          // ela, o certificado só serve para rastrear o Dispositivo, e quem não tem um (ou com a CA fora do ar) entra
          // sem ele. A exigência só aparece depois da senha, para não revelá-la a quem não a conhece.
          let challenge: { challengeId: string; verifyUrl: string };
          try {
            challenge = await certificateAuthority.createChallenge(user.id);
          } catch (err: unknown) {
            if (!(err instanceof CertificateAuthorityUnavailableError)) throw err;
            if (user.allowWithoutCertificate) return completeLogin(c, user, undefined, "ca_unavailable");
            return c.json({ error: err.message }, 503);
          }
          setCookie(c, LOGIN_CHALLENGE_COOKIE, await tokenService.generateLoginChallengeToken(user.id, challenge.challengeId), cookieOptions(TokenService.LOGIN_CHALLENGE_TTL_SECONDS));
          return c.json({ certificateRequired: true, verifyUrl: challenge.verifyUrl });
        },
      );

      // Segundo passo do login por certificado: troca o código que a CA devolveu ao navegador pelo Dispositivo.
      routes.post(
        "/auth/login/certificate",
        zValidator("json", z.object({ challengeId: z.string().min(1), code: z.string().optional() })),
        async (c) => {
          const { challengeId, code } = c.req.valid("json");
          // O desafio só vale no navegador que digitou a senha: o cookie dele tem que apontar para este desafio.
          const challengeToken = getCookie(c, LOGIN_CHALLENGE_COOKIE);
          deleteCookie(c, LOGIN_CHALLENGE_COOKIE, cookieOptions(0));
          const bound = challengeToken ? await tokenService.verifyLoginChallengeToken(challengeToken).catch(() => null) : null;
          if (!bound || bound.challengeId !== challengeId) return c.json({ error: CERTIFICATE_REQUIRED }, 403);

          let exchange: Awaited<ReturnType<CertificateAuthorityClient["exchangeChallenge"]>>;
          try {
            exchange = await certificateAuthority.exchangeChallenge({ challengeId, code });
          } catch (err: unknown) {
            if (!(err instanceof CertificateAuthorityUnavailableError)) throw err;
            const exempt = await userStore.findById(bound.userId);
            if (exempt?.allowWithoutCertificate && exempt.status !== "inactive") return completeLogin(c, exempt, undefined, "ca_unavailable");
            return c.json({ error: err.message }, 503);
          }
          const user = exchange.userId === bound.userId ? await userStore.findById(exchange.userId) : null;
          if (!user || user.status === "inactive") return c.json({ error: CERTIFICATE_REQUIRED }, 403);
          if (exchange.granted) return completeLogin(c, user, { id: exchange.deviceId, name: exchange.deviceName });
          // Quem tem a opção de acesso sem certificado e não apresentou um entra sem Dispositivo.
          if (user.allowWithoutCertificate) return completeLogin(c, user);
          await recordIamAudit({ id: user.id, name: user.fullname }, "deny_login_without_certificate", { type: USER_AUDIT_TARGET, id: user.id }, { username: user.username });
          return c.json({ error: CERTIFICATE_REQUIRED }, 403);
        },
      );

      /**
       * Renova a sessão do refresh token já conferido: reavalia o usuário e o Dispositivo, rotaciona o token e devolve
       * um Access Token novo. Serve à renovação silenciosa e ao desbloqueio com a senha.
       */
      const renewSession = async (c: Context, session: SessionRecord) => {
        try {
          const user = await userStore.findById(session.userId);

          if (!user || user.status === "inactive" || (user.sessionVersion ?? 0) !== session.userSessionVersion) {
            return c.json({ error: "Usuário não encontrado ou inativo." }, 401);
          }

          // A sessão continua enquanto o Dispositivo que a abriu seguir ativo; o certificado não é pedido de novo.
          // Quem exige certificado e tem uma sessão sem Dispositivo não renova (falha fechado). Quem tem a opção de
          // acesso sem certificado não depende do Dispositivo: revogado, a sessão segue sem ele; com a CA fora do
          // ar, renova sem o nome dele e o tenta de novo na próxima renovação.
          let sessionDevice: { id: string; name: string } | undefined;
          let sessionDeviceId = session.deviceId;
          if (sessionDeviceId) {
            let device: Awaited<ReturnType<CertificateAuthorityClient["getDevice"]>> | undefined;
            try {
              device = await certificateAuthority.getDevice(sessionDeviceId);
            } catch (err: unknown) {
              if (!(err instanceof CertificateAuthorityUnavailableError) || !user.allowWithoutCertificate) throw err;
            }
            if (device?.status === "active") sessionDevice = { id: device.id, name: device.name };
            else if (!user.allowWithoutCertificate) return c.json({ error: CERTIFICATE_REQUIRED }, 401);
            else if (device !== undefined) sessionDeviceId = undefined;
          } else if (!user.allowWithoutCertificate) {
            return c.json({ error: CERTIFICATE_REQUIRED }, 401);
          }

          const role = await userStore.getRole(user.roleId);
          const { token: newAccessToken, payload: userPayload } = await tokenService.generateAccessToken(user, role || undefined, sessionDevice);
          const { token: newRefreshToken } = await sessions.next(session, sessionDeviceId);

          setCookie(c, REFRESH_COOKIE, newRefreshToken, cookieOptions());

          const body: AuthTokens = { accessToken: newAccessToken, expiresIn: tokenService.accessTtlSeconds, idleSeconds: sessions.idleSeconds, user: withAdminBypass(userPayload) };
          return c.json(body);
        } catch (err: unknown) {
          // Com a CA fora do ar, quem exige certificado não renova (falha fechado), mas sem confundir com token inválido.
          if (err instanceof CertificateAuthorityUnavailableError) return c.json({ error: err.message }, 503);
          return c.json({ error: "Refresh token inválido ou expirado." }, 401);
        }
      };

      // Silent refresh via cookie HttpOnly
      routes.post("/auth/refresh", async (c) => {
        const refreshToken = getCookie(c, REFRESH_COOKIE);
        if (!refreshToken) return c.json({ error: "Refresh token não fornecido." }, 401);
        const checked = await sessions.check(refreshToken);
        // Sessão ociosa: o cliente pede a senha por cima da tela em vez de mandar de volta ao login.
        if (!checked.ok && checked.reason === "locked") {
          const owner = await userStore.findById(checked.record.userId);
          return c.json({ error: SESSION_LOCKED, code: "session_locked", ...(owner ? { user: { fullname: owner.fullname, username: owner.username } } : {}) }, 401);
        }
        if (!checked.ok && checked.reason === "reuse") await auditSession(checked.record.userId, "detect_session_reuse");
        if (!checked.ok) return c.json({ error: "Refresh token inválido ou expirado." }, 401);
        return renewSession(c, checked.record);
      });

      // O cliente ficou ocioso e bloqueou a tela: a sessão passa a recusar renovar (inclusive depois de recarregar a página).
      routes.post("/auth/lock", async (c) => {
        const refreshToken = getCookie(c, REFRESH_COOKIE);
        const locked = refreshToken ? await sessions.lock(refreshToken) : undefined;
        if (!locked) return c.json({ error: "Refresh token inválido ou expirado." }, 401);
        await auditSession(locked.userId, "lock_session");
        return c.json({ success: true });
      });

      // Desbloqueio: a sessão ociosa volta com a senha do próprio usuário, sem novo login nem perda do trabalho aberto.
      routes.post("/auth/unlock", zValidator("json", z.object({ password: z.string() })), async (c) => {
        const refreshToken = getCookie(c, REFRESH_COOKIE);
        if (!refreshToken) return c.json({ error: "Refresh token não fornecido." }, 401);
        const checked = await sessions.check(refreshToken, { allowLocked: true });
        if (!checked.ok) return c.json({ error: "Refresh token inválido ou expirado." }, 401);
        const user = await userStore.findById(checked.record.userId);
        if (!user || user.status === "inactive" || (user.sessionVersion ?? 0) !== checked.record.userSessionVersion) {
          return c.json({ error: "Usuário não encontrado ou inativo." }, 401);
        }
        const retryAfter = loginRateLimiter.retryAfterSeconds(user.username);
        if (retryAfter > 0) {
          c.header("Retry-After", String(retryAfter));
          return c.json({ error: "Muitas tentativas de login. Tente novamente mais tarde." }, 429);
        }
        if (!PasswordService.verify(c.req.valid("json").password, user.passwordHash ?? getDummyHash())) {
          loginRateLimiter.recordFailure(user.username);
          // Estourou o limite: a sessão cai e o usuário volta ao login.
          if (loginRateLimiter.retryAfterSeconds(user.username) > 0) await sessions.revoke(refreshToken);
          return c.json({ error: "Credenciais inválidas." }, 401);
        }
        loginRateLimiter.recordSuccess(user.username);
        const renewed = await renewSession(c, checked.record);
        if (renewed.status === 200) await auditSession(user.id, "unlock_session");
        return renewed;
      });

      routes.post("/auth/logout", async (c) => {
        const refreshToken = getCookie(c, REFRESH_COOKIE);
        if (refreshToken) {
          // Revoga só a sessão deste navegador; token desconhecido ou expirado não há o que revogar.
          const ended = await sessions.revoke(refreshToken);
          if (ended) await auditSession(ended.userId, "logout");
        }
        deleteCookie(c, REFRESH_COOKIE, cookieOptions(0));
        return c.json({ success: true, message: "Sessão encerrada com sucesso." });
      });

      routes.get("/auth/me", auth, async (c) => c.json(c.get("user")));

      // Preferências do próprio Usuário (p.ex. a visualização de uma tela): o valor é opaco para o iam.
      const PREFERENCE_KEY = /^[a-z0-9][a-z0-9:._-]{0,99}$/;
      const MAX_PREFERENCE_BYTES = 4096;
      const PreferenceParam = z.object({ key: z.string().regex(PREFERENCE_KEY, "Chave de preferência inválida.") });
      routes.get("/iam/preferences/:key", auth, zValidator("param", PreferenceParam), async (c) => {
        const { key } = c.req.valid("param");
        const value = await userStore.getPreference(getAuthenticatedUser(c).sub, key);
        return c.json({ key, value: value ?? null });
      });
      routes.put(
        "/iam/preferences/:key",
        auth,
        zValidator("param", PreferenceParam),
        zValidator(
          "json",
          z.object({ value: z.json() }).refine(({ value }) => Buffer.byteLength(JSON.stringify(value)) <= MAX_PREFERENCE_BYTES, {
            message: "Preferência grande demais.",
            path: ["value"],
          }),
        ),
        async (c) => {
          const { key } = c.req.valid("param");
          const { value } = c.req.valid("json");
          await userStore.setPreference(getAuthenticatedUser(c).sub, key, value);
          return c.json({ key, value });
        },
      );

      // A tela mostra o que a senha já cumpre; a validação continua no servidor.
      routes.get("/iam/password-policy", auth, (c) =>
        c.json({ rules: PASSWORD_RULES.map(({ label, pattern }) => ({ label, pattern: pattern.source })) }),
      );

      // ───────── Users e Roles ─────────
      const actorOf = (c: Context): string => getAuthenticatedUser(c).sub;
      // Só erros de domínio das stores viram 4xx; o resto (driver, bug) sobe para o onError global.
      const storeFailure = (c: Context, err: unknown) => {
        if (err instanceof ConflictError) return c.json({ error: err.message }, 409);
        if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
        throw err;
      };

      // Responde 403 quando o chamador tenta conceder chaves que não possui; devolve undefined se pode.
      const grantViolation = (c: Context, targets: readonly string[]) => {
        const caller = getAuthenticatedUser(c);
        const missing = missingGrants(caller.permissions, targets, caller.isAdmin === true);
        return missing.length > 0 ? c.json({ error: grantDeniedMessage(missing) }, 403) : undefined;
      };
      const invalidKeys = (keys: string[]): string[] => {
        const valid = permissions.allKeys();
        return keys.filter((p) => p !== "*" && !valid.has(p));
      };

      routes.get("/iam/permissions/catalog", auth, requirePermission(P["roles:read"]), async (c) => {
        const grouped: Record<string, PermissionItem[]> = {};
        for (const item of permissions.catalog().flatMap((m) => m.items)) {
          const [namespace, resource] = item.key.split(":");
          // Module declarado agrupa; o namespace "system" não é um Module, então usa o recurso.
          const group = namespace === "system" ? (resource ?? "general") : (item.module ?? namespace);
          const bucket = grouped[group] ?? [];
          grouped[group] = bucket;
          bucket.push({ ...item, module: group });
        }
        return c.json({ system: grouped });
      });

      const auditExemption = (c: Context, target: { id: string; username: string }, allowWithoutCertificate: boolean) =>
        recordIamAudit(requestActor(c), "change_certificate_exemption", { type: USER_AUDIT_TARGET, id: target.id }, { username: target.username, allowWithoutCertificate });

      // ───────── Dispositivos ─────────
      const DeviceBody = z.object({ name: z.string().trim().min(1).max(100) });
      const auditDevice = (c: Context, action: "issue_device" | "revoke_device" | "delete_device", device: { id: string; name: string }) =>
        recordIamAudit(requestActor(c), action, { type: DEVICE_AUDIT_TARGET, id: device.id }, { name: device.name });

      // Só as falhas conhecidas da CA viram resposta; o resto sobe para o onError global.
      const deviceFailure = (c: Context, err: unknown) => {
        if (err instanceof CertificateAuthorityUnavailableError) return c.json({ error: err.message }, 503);
        if (err instanceof CertificateAuthorityValidationError) return c.json(err.body, 400);
        if (err instanceof DeviceNotFoundError) return c.json({ error: err.message }, 404);
        if (err instanceof DeviceStillActiveError) return c.json({ error: err.message }, 409);
        throw err;
      };

      routes.get("/iam/devices", auth, requirePermission(P["devices:read"]), async (c) => {
        try {
          return c.json(await certificateAuthority.listDevices());
        } catch (err: unknown) {
          return deviceFailure(c, err);
        }
      });

      routes.post("/iam/devices", auth, requirePermission(P["devices:create"]), zValidator("json", DeviceBody), async (c) => {
        const { name } = c.req.valid("json");
        const actor = getAuthenticatedUser(c);
        try {
          // O .pfx e a senha só existem nesta resposta: a CA não guarda nada além do fingerprint e dos metadados.
          const ran = await events.run("iam.device.create", { actorId: actor.sub, name }, () =>
            certificateAuthority.issueDevice({ name, createdBy: actor.sub }),
          );
          if (ran.cancelled) return cancelled(c, ran.reason);
          await auditDevice(c, "issue_device", ran.result.device);
          return c.json(ran.result, 201);
        } catch (err: unknown) {
          return deviceFailure(c, err);
        }
      });

      // Quem emite também corrige o nome.
      routes.put("/iam/devices/:id", auth, requirePermission(P["devices:create"]), zValidator("json", DeviceBody), async (c) => {
        const id = c.req.param("id");
        const { name } = c.req.valid("json");
        try {
          const before = await certificateAuthority.getDevice(id);
          if (!before) return c.json({ error: new DeviceNotFoundError().message }, 404);
          if (before.name === name) return c.json(before);
          const ran = await events.run("iam.device.update", { actorId: getAuthenticatedUser(c).sub, deviceId: id, name }, () => certificateAuthority.renameDevice(id, name));
          if (ran.cancelled) return cancelled(c, ran.reason);
          await recordIamAudit(requestActor(c), "rename_device", { type: DEVICE_AUDIT_TARGET, id }, { name, previousName: before.name });
          return c.json(ran.result);
        } catch (err: unknown) {
          return deviceFailure(c, err);
        }
      });

      routes.post("/iam/devices/:id/revoke", auth, requirePermission(P["devices:revoke"]), async (c) => {
        const id = c.req.param("id");
        const actor = getAuthenticatedUser(c);
        try {
          const before = await certificateAuthority.getDevice(id);
          const ran = await events.run("iam.device.revoke", { actorId: actor.sub, deviceId: id }, () => certificateAuthority.revokeDevice(id, actor.sub));
          if (ran.cancelled) return cancelled(c, ran.reason);
          // Só registra a primeira revogação; repetir o pedido não duplica a entrada.
          if (before?.status === "active") await auditDevice(c, "revoke_device", ran.result);
          return c.json(ran.result);
        } catch (err: unknown) {
          return deviceFailure(c, err);
        }
      });

      // Excluir apaga o registro de um Dispositivo já revogado: só Administrador.
      routes.delete("/iam/devices/:id", auth, requireAdmin("Somente administradores podem excluir Dispositivos."), async (c) => {
        const id = c.req.param("id");
        try {
          const device = await certificateAuthority.getDevice(id);
          if (!device) return c.json({ error: new DeviceNotFoundError().message }, 404);
          await certificateAuthority.deleteDevice(id);
          await auditDevice(c, "delete_device", device);
          return c.json({ success: true });
        } catch (err: unknown) {
          return deviceFailure(c, err);
        }
      });

      routes.get("/iam/users", auth, requirePermission(P["users:read"]), async (c) => c.json(await userStore.listUsers()));

      routes.post(
        "/iam/users",
        auth,
        requirePermission(P["users:create"]),
        zValidator(
          "json",
          z.object({
            fullname: z.string().min(2),
            username: z.string().min(3),
            password: PasswordPolicySchema,
            roleId: z.string(),
            email: z.email().optional(),
            allowWithoutCertificate: z.boolean().optional(),
          }),
        ),
        async (c) => {
          const body = c.req.valid("json");
          if (body.allowWithoutCertificate && !getAuthenticatedUser(c).isAdmin) {
            return c.json({ error: CERTIFICATE_EXEMPTION_ADMIN_ONLY }, 403);
          }
          const targetRole = await userStore.getRole(body.roleId);
          if (targetRole) {
            const denied = grantViolation(c, targetRole.permissions);
            if (denied) return denied;
          }
          try {
            const ran = await events.run(
              "iam.user.create",
              { actorId: actorOf(c), username: body.username, fullname: body.fullname, roleId: body.roleId },
              () => userStore.createUser(body),
            );
            if (ran.cancelled) return cancelled(c, ran.reason);
            const created = ran.result;
            await recordIamAudit(requestActor(c), "create_user", { type: USER_AUDIT_TARGET, id: created.id }, { username: created.username, fullname: created.fullname, roleId: created.roleId });
            if (body.allowWithoutCertificate) await auditExemption(c, { id: created.id, username: created.username }, true);
            return c.json(created, 201);
          } catch (err: unknown) {
            // Role inexistente no corpo é entrada inválida (400), não recurso ausente.
            if (err instanceof RoleNotFoundError) return c.json({ error: err.message }, 400);
            return storeFailure(c, err);
          }
        },
      );

      routes.put(
        "/iam/users/:id",
        auth,
        requirePermission(P["users:update"]),
        zValidator(
          "json",
          z.object({
            fullname: z.string().min(2).optional(),
            roleId: z.string().optional(),
            status: z.enum(["active", "inactive"]).optional(),
            // Texto vazio limpa o e-mail; ausente mantém.
            email: z.union([z.email(), z.literal("")]).optional(),
            isAdmin: z.boolean().optional(),
            allowWithoutCertificate: z.boolean().optional(),
          }),
        ),
        async (c) => {
          const id = c.req.param("id");
          const { isAdmin, ...body } = c.req.valid("json");
          const caller = getAuthenticatedUser(c);
          // Ativar e desativar tem permissão própria ("Inativar Usuários"), além de editar.
          if (body.status !== undefined && !hasPermission(caller.permissions, P["users:deactivate"])) {
            return c.json({ error: "Acesso negado: permissões insuficientes.", required: [P["users:deactivate"]] }, 403);
          }
          // Isentar do certificado é tão sensível quanto o flag de administrador: só administrador altera.
          if (body.allowWithoutCertificate !== undefined && !caller.isAdmin) {
            return c.json({ error: CERTIFICATE_EXEMPTION_ADMIN_ONLY }, 403);
          }
          // Único caminho pela API para o flag de administrador: só quem já é admin altera, e ninguém se rebaixa.
          if (isAdmin !== undefined) {
            if (!caller.isAdmin) {
              return c.json({ error: "Somente administradores podem alterar o acesso de administrador." }, 403);
            }
            if (id === caller.sub && !isAdmin) {
              return c.json({ error: "Você não pode remover o seu próprio acesso de administrador." }, 400);
            }
          }
          const previous = await userStore.findById(id);
          if (!previous) return c.json({ error: new UserNotFoundError(id).message }, 404);
          // Só admin age sobre admin: nenhum campo de um administrador é alterável por não-admin.
          if (!caller.isAdmin && previous.isAdmin) {
            const message = body.status === "inactive" ? ADMIN_TARGET_ONLY : "Somente administradores podem alterar outro administrador.";
            return c.json({ error: message }, 403);
          }
          if (body.roleId) {
            const targetRole = await userStore.getRole(body.roleId);
            if (targetRole) {
              const denied = grantViolation(c, targetRole.permissions);
              if (denied) return denied;
            }
          }
          try {
            const ran = await events.run(
              "iam.user.update",
              { actorId: actorOf(c), userId: id, fullname: body.fullname, roleId: body.roleId, status: body.status, isAdmin },
              () => userStore.updateUser(id, { ...body, isAdmin }),
            );
            if (ran.cancelled) return cancelled(c, ran.reason);
            const updated = ran.result;
            const target = { type: USER_AUDIT_TARGET, id };
            const deactivated = body.status === "inactive" && previous.status !== "inactive";
            // Só nomes de campos: nada de valores (e-mail, senha, hash) no Audit Log.
            const fields = [
              body.fullname !== undefined && body.fullname !== previous.fullname ? "fullname" : undefined,
              body.roleId !== undefined && body.roleId !== previous.roleId ? "roleId" : undefined,
              body.email !== undefined && (body.email || undefined) !== previous.email ? "email" : undefined,
              body.status !== undefined && body.status !== previous.status && !deactivated ? "status" : undefined,
              isAdmin !== undefined && isAdmin !== (previous.isAdmin ?? false) ? "isAdmin" : undefined,
            ].filter((field): field is string => field !== undefined);
            if (fields.length > 0) await recordIamAudit(requestActor(c), "update_user", target, { username: updated.username, fields });
            if (deactivated) await recordIamAudit(requestActor(c), "deactivate_user", target, { username: updated.username });
            if (body.allowWithoutCertificate !== undefined && body.allowWithoutCertificate !== (previous.allowWithoutCertificate ?? false)) {
              await auditExemption(c, { id, username: updated.username }, body.allowWithoutCertificate);
            }
            return c.json(updated);
          } catch (err: unknown) {
            if (err instanceof RoleNotFoundError) return c.json({ error: err.message }, 400);
            return storeFailure(c, err);
          }
        },
      );

      // A nova senha nunca entra em evento nem no Audit Log.
      routes.post(
        "/iam/users/:id/reset-password",
        auth,
        requirePermission(P["users:reset_password"]),
        zValidator("json", z.object({ newPassword: PasswordPolicySchema })),
        async (c) => {
          const id = c.req.param("id");
          const { newPassword } = c.req.valid("json");

          const target = await userStore.findById(id);
          if (!target) return c.json({ error: new UserNotFoundError(id).message }, 404);
          if (target.isAdmin && !getAuthenticatedUser(c).isAdmin) {
            return c.json({ error: "Somente administradores podem redefinir a senha de outro administrador." }, 403);
          }

          try {
            const ran = await events.run("iam.user.reset_password", { actorId: actorOf(c), userId: id }, () =>
              userStore.resetPassword(id, PasswordService.hash(newPassword)),
            );
            if (ran.cancelled) return cancelled(c, ran.reason);
            await recordIamAudit(requestActor(c), "reset_password", { type: USER_AUDIT_TARGET, id }, { username: target.username });
            return c.json({ success: true, message: "Senha redefinida com sucesso." });
          } catch (err: unknown) {
            return storeFailure(c, err);
          }
        },
      );

      // Excluir é definitivo: só Administrador. Para impedir o acesso, há a inativação.
      routes.delete("/iam/users/:id", auth, requireAdmin("Somente administradores podem excluir usuários."), async (c) => {
        const id = c.req.param("id");
        if (id === getAuthenticatedUser(c).sub) {
          return c.json({ error: "Não é possível excluir a si mesmo." }, 409);
        }
        const target = await userStore.findById(id);
        if (!target) return c.json({ error: new UserNotFoundError(id).message }, 404);
        try {
          const ran = await events.run("iam.user.delete", { actorId: actorOf(c), userId: id }, () => userStore.deleteUser(id));
          if (ran.cancelled) return cancelled(c, ran.reason);
          await recordIamAudit(requestActor(c), "delete_user", { type: USER_AUDIT_TARGET, id }, { username: target.username });
          return c.json({ success: true });
        } catch (err: unknown) {
          return storeFailure(c, err);
        }
      });

      routes.get("/iam/roles", auth, requirePermission(P["roles:read"]), async (c) => c.json(await userStore.listRoles()));

      routes.post(
        "/iam/roles",
        auth,
        requirePermission(P["roles:create"]),
        zValidator(
          "json",
          z.object({
            id: z.string().min(2),
            name: z.string().min(2),
            description: z.string().optional(),
            permissions: z.array(z.string()),
          }),
        ),
        async (c) => {
          const body = c.req.valid("json");
          if (body.permissions.includes("*") && !getAuthenticatedUser(c).isAdmin) {
            return c.json({ error: WILDCARD_ADMIN_ONLY }, 403);
          }
          const invalid = invalidKeys(body.permissions);
          if (invalid.length > 0) {
            return c.json({ error: `Permissões inválidas: ${invalid.join(", ")}` }, 400);
          }
          const denied = grantViolation(c, body.permissions);
          if (denied) return denied;

          try {
            const ran = await events.run(
              "iam.role.create",
              { actorId: actorOf(c), roleId: body.id, name: body.name, permissions: body.permissions },
              () => userStore.createRole(body),
            );
            if (ran.cancelled) return cancelled(c, ran.reason);
            await recordIamAudit(requestActor(c), "create_role", { type: ROLE_AUDIT_TARGET, id: ran.result.id }, { name: ran.result.name, permissions: ran.result.permissions });
            return c.json(ran.result, 201);
          } catch (err: unknown) {
            return storeFailure(c, err);
          }
        },
      );

      routes.put(
        "/iam/roles/:id",
        auth,
        requirePermission(P["roles:update"]),
        zValidator(
          "json",
          z.object({
            name: z.string().min(2).optional(),
            description: z.string().optional(),
            permissions: z.array(z.string()).optional(),
          }),
        ),
        async (c) => {
          const id = c.req.param("id");
          const body = c.req.valid("json");

          const current = await userStore.getRole(id);
          if (!current) return c.json({ error: new RoleNotFoundError(id).message }, 404);

          // Alterar a posse do curinga "*" (conceder ou retirar) é ato de administrador.
          if (body.permissions && !getAuthenticatedUser(c).isAdmin) {
            if (body.permissions.includes("*") !== current.permissions.includes("*")) {
              return c.json({ error: WILDCARD_ADMIN_ONLY }, 403);
            }
          }

          if (body.permissions) {
            const invalid = invalidKeys(body.permissions);
            if (invalid.length > 0) {
              return c.json({ error: `Permissões inválidas: ${invalid.join(", ")}` }, 400);
            }
            // Só as chaves ADICIONADAS precisam ser possuídas; remover é permitido.
            const denied = grantViolation(c, body.permissions.filter((key) => !current.permissions.includes(key)));
            if (denied) return denied;
          }

          try {
            const ran = await events.run(
              "iam.role.update",
              { actorId: actorOf(c), roleId: id, name: body.name, permissions: body.permissions },
              () => userStore.updateRole(id, body),
            );
            if (ran.cancelled) return cancelled(c, ran.reason);
            const updated = ran.result;
            const nextPermissions = body.permissions ?? current.permissions;
            const fields = [
              body.name !== undefined && body.name !== current.name ? "name" : undefined,
              body.description !== undefined && body.description !== (current.description ?? "") ? "description" : undefined,
              nextPermissions.length !== current.permissions.length || nextPermissions.some((key) => !current.permissions.includes(key)) ? "permissions" : undefined,
            ].filter((field): field is string => field !== undefined);
            if (fields.length > 0) {
              await recordIamAudit(
                requestActor(c),
                "update_role",
                { type: ROLE_AUDIT_TARGET, id },
                {
                  name: updated.name,
                  fields,
                  addedPermissions: nextPermissions.filter((key) => !current.permissions.includes(key)),
                  removedPermissions: current.permissions.filter((key) => !nextPermissions.includes(key)),
                },
              );
            }
            return c.json(updated);
          } catch (err: unknown) {
            return storeFailure(c, err);
          }
        },
      );
    },
  });
}
