import { readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { sql } from "drizzle-orm";
import { assertMigrationsUpToDate, runModuleMigrations, type MigrationResult } from "@platform/core/migrations";
import { migrationPlan } from "../src/boot/compose.js";
import { upsertAdminUser } from "../src/cli/create-admin.js";
import { createPlatform } from "../src/index.js";
import { DEFAULT_ADMIN_ROLE_ID, INITIAL_ROLES } from "../src/iam/initial-roles.js";
import { PostgresUserStore } from "../src/iam/postgres-user-store.js";
import { LastAdminError, RoleIdTakenError, UsernameTakenError } from "../src/iam/user-store.js";
import { PasswordService } from "../src/iam/password-service.js";
import { PostgresErpStore } from "../src/erp/postgres-erp-store.js";
import { PostgresEstoquePreVencidoStore } from "../../../integrations/inovafarma/src/postgres-estoque-pre-vencidos-store.js";
import { PostgresBaixasCongeladasStore } from "../../../integrations/inovafarma/src/postgres-baixas-congeladas-store.js";
import { PostgresCorrecaoBaixaStore } from "../../../integrations/inovafarma/src/postgres-correcoes-baixa-store.js";
import { CorrecaoDuplicadaError } from "../../../integrations/inovafarma/src/correcoes-baixa-store.js";
import { PostgresTipoAvaliacaoStore } from "../../../integrations/inovafarma/src/postgres-tipos-avaliacao-store.js";
import { PostgresAvaliacaoStore } from "../../../integrations/inovafarma/src/postgres-avaliacao-store.js";
import { PostgresFeriasStore } from "../../../integrations/inovafarma/src/postgres-ferias-store.js";
import { PostgresPontualidadeStore } from "../../../integrations/inovafarma/src/postgres-pontualidade-store.js";
import { PostgresTipoMetaStore } from "../../../integrations/inovafarma/src/postgres-tipos-meta-store.js";
import { PostgresMetaStore } from "../../../integrations/inovafarma/src/postgres-meta-store.js";
import { PostgresFuroEstoqueStore } from "../../../integrations/inovafarma/src/postgres-furo-estoque-store.js";
import { PostgresLimitesStore } from "../../../integrations/inovafarma/src/postgres-pedidos-limites-store.js";
import { RegraComValoresError, RegraInexistenteError } from "../../../integrations/inovafarma/src/pedidos-limites-store.js";
import { PostgresFalteiroStore } from "../../../integrations/inovafarma/src/postgres-pedidos-falteiro-store.js";
import { FaltaDuplicadaError } from "../../../integrations/inovafarma/src/pedidos-falteiro-store.js";
import { PostgresPedidosVisoesStore } from "../../../integrations/inovafarma/src/postgres-pedidos-visoes-store.js";
import { PostgresClosingPeriodStore } from "../src/closing-period/postgres-closing-period-store.js";
import { PeriodOverlapError } from "../src/closing-period/closing-period-store.js";
import { createTestPool, dbTestsEnabled } from "./helpers/test-db.js";
import { defined } from "./helpers/defined.js";

const plan = migrationPlan(createPlatform().modules);

describe.skipIf(!dbTestsEnabled)("stores contra Postgres real", () => {
  // Criados no beforeAll: o corpo do describe roda mesmo quando a suíte é ignorada.
  let pool: Pool;
  let db: NodePgDatabase;
  let firstRun: MigrationResult[];

  beforeAll(async () => {
    pool = createTestPool();
    db = drizzle({ client: pool });
    firstRun = await runModuleMigrations(db, plan);
    await assertMigrationsUpToDate(db, plan);
  });
  afterAll(async () => {
    await pool?.end();
  });

  describe("migrations por Module, Roles iniciais e primeiro Administrator", () => {
    it("aplica todas pelo plano, cria um schema por Module e rodar de novo não faz nada", async () => {
      expect(plan.map((m) => ({ moduleId: m.moduleId, schema: m.schema }))).toEqual([
        { moduleId: "iam", schema: "iam" },
        { moduleId: "audit", schema: "audit" },
        { moduleId: "closing_period", schema: "closing_period" },
        { moduleId: "erp", schema: "erp" },
        { moduleId: "inovafarma", schema: "inovafarma" },
      ]);
      // `audit` pode já ter sido aplicado por `audit-postgres.test.ts` quando vitest roda os arquivos em paralelo.
      for (const item of firstRun.filter((m) => m.moduleId !== "audit")) {
        // Cada migration é uma pasta; o esperado é a contagem delas, para o teste não quebrar a cada migration nova.
        const esperado = readdirSync(defined(plan.find((m) => m.moduleId === item.moduleId)).folder, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
        expect(item.applied).toHaveLength(esperado);
        expect(item.applied[0]).toMatch(/^\d{14}_create_/);
      }

      const secondRun = await runModuleMigrations(db, plan);
      expect(secondRun).toEqual(plan.map((m) => ({ moduleId: m.moduleId, applied: [] })));

      const tables = await db.execute<{ schema: string; name: string }>(sql`
        SELECT table_schema AS schema, table_name AS name
        FROM information_schema.tables
        WHERE table_schema IN ('iam', 'audit', 'closing_period', 'erp', 'inovafarma')
        ORDER BY table_schema, table_name
      `);
      expect(tables.rows).toEqual([
        { schema: "audit", name: "audit_log_entries" },
        { schema: "closing_period", name: "periods" },
        { schema: "erp", name: "erps" },
        { schema: "iam", name: "roles" },
        { schema: "iam", name: "sessions" },
        { schema: "iam", name: "user_preferences" },
        { schema: "iam", name: "users" },
        { schema: "inovafarma", name: "apuracoes_metas" },
        { schema: "inovafarma", name: "avaliacoes" },
        { schema: "inovafarma", name: "colunas_desempenho" },
        { schema: "inovafarma", name: "ferias" },
        { schema: "inovafarma", name: "justificativas_ajuste" },
        { schema: "inovafarma", name: "limites_regras" },
        { schema: "inovafarma", name: "limites_valores" },
        { schema: "inovafarma", name: "metas" },
        { schema: "inovafarma", name: "metas_participantes" },
        { schema: "inovafarma", name: "motivos_ajuste" },
        { schema: "inovafarma", name: "pedidos" },
        { schema: "inovafarma", name: "pedidos_cotacoes" },
        { schema: "inovafarma", name: "pedidos_falteiro" },
        { schema: "inovafarma", name: "pedidos_minimos" },
        { schema: "inovafarma", name: "pedidos_visoes" },
        { schema: "inovafarma", name: "pontualidade" },
        { schema: "inovafarma", name: "pre_vencidos_baixas_congeladas" },
        { schema: "inovafarma", name: "pre_vencidos_correcoes_baixa" },
        { schema: "inovafarma", name: "pre_vencidos_itens" },
        { schema: "inovafarma", name: "tipos_avaliacao" },
        { schema: "inovafarma", name: "tipos_meta" },
        { schema: "inovafarma", name: "vinculos_colaborador" },
      ]);
    });

    it("semeia os Roles iniciais gestor e operador e cria o primeiro Administrator na Role gestor", async () => {
      const store = new PostgresUserStore(db);
      const roles = await store.listRoles();
      // A ordem das chaves não importa: migrations posteriores acrescentam permissões ao fim da lista.
      const sortKeys = (list: readonly { permissions: string[] }[]) => list.map((r) => ({ ...r, permissions: [...r.permissions].sort() }));
      expect(sortKeys(roles)).toEqual(sortKeys([...INITIAL_ROLES].sort((a, b) => a.name.localeCompare(b.name))));
      expect(roles.find((r) => r.id === "role_admin")).toBeUndefined();
      expect(INITIAL_ROLES.flatMap((r) => r.permissions)).not.toContain("system:roles:delete");
      expect(roles.flatMap((r) => r.permissions)).not.toContain("system:roles:delete");

      const created = await upsertAdminUser(store, {
        username: "primeiro.admin",
        fullname: "Primeiro Admin",
        email: "admin@celestia.local",
        password: "Abcdef1!",
      });
      expect(created.created).toBe(true);
      const admin = await store.findById(created.id);
      expect(admin).toMatchObject({
        username: "primeiro.admin",
        roleId: DEFAULT_ADMIN_ROLE_ID,
        isAdmin: true,
        status: "active",
      });

      await expect(
        upsertAdminUser(store, {
          username: "primeiro.admin",
          fullname: "Outro Nome",
          password: "Abcdef1!",
        }),
      ).rejects.toThrow(/--force/);

      const updated = await upsertAdminUser(store, {
        username: "primeiro.admin",
        fullname: "Primeiro Admin Atualizado",
        password: "Abcdef2!",
        force: true,
      });
      expect(updated).toEqual({ id: created.id, username: "primeiro.admin", created: false });
      expect((await store.findById(created.id))?.fullname).toBe("Primeiro Admin Atualizado");
    });
  });

  describe("operações das stores (com banco limpo a cada teste)", () => {
    beforeEach(async () => {
      await db.execute(sql`TRUNCATE iam.users, iam.roles, erp.erps, closing_period.periods, inovafarma.pre_vencidos_itens, inovafarma.pre_vencidos_baixas_congeladas, inovafarma.pre_vencidos_correcoes_baixa, inovafarma.avaliacoes, inovafarma.justificativas_ajuste, inovafarma.limites_regras, inovafarma.pedidos_falteiro, inovafarma.pedidos_visoes CASCADE`);
    });

    describe("Visões salvas de Pedidos", () => {
      it("cria, atualiza e lista preservando falteiro e incluirSemVenda", async () => {
        const store = new PostgresPedidosVisoesStore(db);
        const criada = await store.criar("u1", {
          nome: "Em falta sem venda",
          lojas: [1],
          entradas: [],
          apenasComMinimo: true,
          falteiro: "somente",
          incluirSemVenda: true,
          padrao: true,
        });
        expect(criada).toMatchObject({ falteiro: "somente", incluirSemVenda: true, padrao: true, version: 1 });
        expect(await store.listar("u1")).toEqual([criada]);

        const atualizada = await store.atualizar(
          "u1",
          criada.id,
          { ...criada, falteiro: "excluir", incluirSemVenda: false },
          1,
        );
        expect(atualizada).toMatchObject({ falteiro: "excluir", incluirSemVenda: false, version: 2 });
      });
    });

    describe("Falteiro de Pedidos", () => {
      it("cria, garante unicidade por (produtoId, codigoLoja) incluindo null, edita e remove com version", async () => {
        const store = new PostgresFalteiroStore(db);
        const autor = { id: "u1", nome: "Ana" };
        const loja1 = await store.criar({ produtoId: "p-1", codigoLoja: 1, quantidade: 3, observacao: "Faltou" }, autor);
        const global = await store.criar({ produtoId: "p-1", codigoLoja: null, quantidade: null, observacao: null }, autor);
        expect(await store.listar()).toEqual([global, loja1]);

        await expect(store.criar({ produtoId: "p-1", codigoLoja: 1, quantidade: 5, observacao: null }, autor)).rejects.toThrow(FaltaDuplicadaError);
        await expect(store.criar({ produtoId: "p-1", codigoLoja: null, quantidade: 2, observacao: null }, autor)).rejects.toThrow(FaltaDuplicadaError);

        expect(await store.atualizar(loja1.id, { codigoLoja: 1, quantidade: 8, observacao: "Urgente" }, 99)).toBeNull();
        const editada = await store.atualizar(loja1.id, { codigoLoja: 1, quantidade: 8, observacao: "Urgente" }, 1);
        expect(editada).toMatchObject({ quantidade: 8, observacao: "Urgente", version: 2 });

        await expect(store.atualizar(loja1.id, { codigoLoja: null, quantidade: 8, observacao: null }, 2)).rejects.toThrow(FaltaDuplicadaError);

        expect(await store.remover(loja1.id, 1)).toBe(false);
        expect(await store.remover(loja1.id, 2)).toBe(true);
        expect(await store.get(loja1.id)).toBeNull();
      });
    });

    describe("Limite de Compras", () => {
      it("grava Regra e Valor e traduz as recusas do banco", async () => {
        const store = new PostgresLimitesStore(db);
        const dados = { nome: "Genéricos", entradas: [{ tipo: "grupo" as const, id: "3", nome: "Genéricos" }], fornecedores: [7] };
        const regra = await store.criarRegra(dados);
        expect(await store.regras()).toEqual([regra]);
        const valor = { regraId: regra.id, inicio: "2026-11-01", fim: "2026-11-30", distribuicao: { tipo: "porLoja" as const, lojas: [{ codigoLoja: 1, valorCentavos: 500 }] } };
        await expect(store.criarValor({ ...valor, regraId: "nope" })).rejects.toThrow(RegraInexistenteError);
        const lancado = await store.criarValor(valor);
        expect(await store.valores()).toEqual([lancado]);
        await expect(store.removerRegra(regra.id, 1)).rejects.toThrow(RegraComValoresError);
        expect(await store.removerValor(lancado.id, 1)).toBe(true);
        expect(await store.removerRegra(regra.id, 1)).toBe(true);
      });
    });

    describe("Users e Roles", () => {
      it("cria role e usuário, sem expor passwordHash na listagem", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Operador", permissions: ["system:users:read"] });
        const user = await store.createUser({ fullname: "Ana", username: "Ana", password: "Abcdef1!", roleId: "r1" });
        expect((await store.findByUsername("ANA"))?.id).toBe(user.id);
        const [listed] = await store.listUsers();
        expect(listed).not.toHaveProperty("passwordHash");
      });
      it("recusa username duplicado, role inexistente e exclusão de role em uso", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Operador", permissions: [] });
        await store.createUser({ fullname: "Ana", username: "ana", password: "Abcdef1!", roleId: "r1" });
        await expect(
          store.createUser({ fullname: "Outra", username: "ana", password: "Abcdef1!", roleId: "r1" }),
        ).rejects.toThrow(/já existe/);
        await expect(
          store.createUser({ fullname: "B", username: "b", password: "Abcdef1!", roleId: "nope" }),
        ).rejects.toThrow(/não encontrada/);
        await expect(store.deleteRole("r1")).rejects.toThrow(/usuários vinculados/);
      });
      it("a opção de acesso sem certificado nasce desligada, persiste e encerra as sessões ao mudar", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Op", permissions: [] });
        const comum = await store.createUser({ fullname: "Ana", username: "ana", password: "Abcdef1!", roleId: "r1" });
        const isento = await store.createUser({ fullname: "Bia", username: "bia", password: "Abcdef1!", roleId: "r1", allowWithoutCertificate: true });
        expect(comum.allowWithoutCertificate).toBe(false);
        expect(isento.allowWithoutCertificate).toBe(true);

        const before = (await store.findById(isento.id))?.sessionVersion;
        await store.updateUser(isento.id, { allowWithoutCertificate: false });
        const after = await store.findById(isento.id);
        expect(after?.allowWithoutCertificate).toBe(false);
        expect(after?.sessionVersion).toBe((before ?? 0) + 1);

        await store.updateUser(isento.id, { allowWithoutCertificate: false });
        expect((await store.findById(isento.id))?.sessionVersion).toBe((before ?? 0) + 1);
      });
      it("o índice único em lower(username) decide a corrida entre cadastros simultâneos e o 23505 vira erro de domínio", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Op", permissions: [] });
        const attempts = await Promise.allSettled(
          ["ana", "ANA", "Ana"].map((username) => store.createUser({ fullname: "Ana", username, password: "Abcdef1!", roleId: "r1" })),
        );
        expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
        for (const attempt of attempts.filter((a) => a.status === "rejected")) expect(attempt.reason).toBeInstanceOf(UsernameTakenError);
        await expect(store.createRole({ id: "r1", name: "Outra", permissions: [] })).rejects.toBeInstanceOf(RoleIdTakenError);
      });
      it("e-mail e nome podem ser alterados e o e-mail limpo; ganhar admin e perder permissões do grupo revogam as sessões", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Op", permissions: ["system:users:read", "system:roles:read"] });
        const user = await store.createUser({ fullname: "Ana", username: "ana", password: "Abcdef1!", roleId: "r1", email: "ana@exemplo.com" });
        expect((await store.updateUser(user.id, { email: "" })).email).toBeUndefined();
        expect((await store.updateUser(user.id, { fullname: "Ana Lima" })).fullname).toBe("Ana Lima");

        const version = async () => (await store.findById(user.id))?.sessionVersion ?? 0;
        const start = await version();
        await store.updateUser(user.id, { isAdmin: true });
        expect(await version()).toBe(start + 1);
        await store.updateRole("r1", { permissions: ["system:users:read", "system:roles:read", "system:erps:manage"] });
        expect(await version()).toBe(start + 1);
        await store.updateRole("r1", { permissions: ["system:users:read"] });
        expect(await version()).toBe(start + 2);
      });
      it("setAdmin e syncOrphanPermissions persistem", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Op", permissions: ["system:users:read", "legacy:gone", "*"] });
        const user = await store.createUser({ fullname: "A", username: "a", password: "Abcdef1!", roleId: "r1" });
        await store.setAdmin(user.id, true);
        expect((await store.findById(user.id))?.isAdmin).toBe(true);
        expect(await store.syncOrphanPermissions(new Set(["system:users:read"]))).toBe(1);
        expect((await store.getRole("r1"))?.permissions).toEqual(["system:users:read", "*"]);
      });
    });

    describe("ERPs", () => {
      it("salva (upsert), lê, lista e remove", async () => {
        const store = new PostgresErpStore(db);
        const input = { id: "c1", name: "ERP", driver: "mssql", config: { host: "h" }, secretsEncrypted: "x" };
        const first = await store.save(input);
        const second = await store.save({ ...input, name: "ERP 2" });
        expect(second.createdAt).toBe(first.createdAt);
        expect((await store.get("c1"))?.name).toBe("ERP 2");
        expect(await store.list()).toHaveLength(1);
        await store.delete("c1");
        expect(await store.get("c1")).toBeNull();
      });
    });

    describe("sessões e Administrator atômico", () => {
      async function seed(store: PostgresUserStore, admins: number) {
        await store.createRole({ id: "r1", name: "Op", permissions: [] });
        const ids: string[] = [];
        for (let i = 0; i < admins; i++) {
          const u = await store.createUser({ fullname: `Admin ${i}`, username: `admin${i}`, password: "Abcdef1!", roleId: "r1" });
          await store.setAdmin(u.id, true);
          ids.push(u.id);
        }
        return ids;
      }

      it("rebaixamentos concorrentes: exatamente um passa, sempre sobra um admin ativo", async () => {
        const store = new PostgresUserStore(db);
        const [a, b] = await seed(store, 2);
        const results = await Promise.allSettled([store.updateUser(defined(a, "seeded admin a"), { isAdmin: false }), store.updateUser(defined(b, "seeded admin b"), { isAdmin: false })]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(LastAdminError);
        const admins = (await store.listUsers()).filter((u) => u.isAdmin && u.status === "active");
        expect(admins).toHaveLength(1);
      });

      it("rebaixar e inativar/excluir concorrentes também não zeram os admins", async () => {
        const store = new PostgresUserStore(db);
        const [a, b, c] = await seed(store, 3);
        await Promise.allSettled([
          store.updateUser(defined(a, "seeded admin a"), { isAdmin: false }),
          store.updateUser(defined(b, "seeded admin b"), { status: "inactive" }),
          store.deleteUser(defined(c, "seeded admin c")),
        ]);
        const admins = (await store.listUsers()).filter((u) => u.isAdmin && u.status === "active");
        expect(admins).toHaveLength(1);
      });

      it("promoção concorrente com rebaixamento do único admin não se perde", async () => {
        const store = new PostgresUserStore(db);
        const [a] = await seed(store, 1);
        const p = await store.createUser({ fullname: "Promovido", username: "promovido", password: "Abcdef1!", roleId: "r1" });
        const results = await Promise.allSettled([store.updateUser(p.id, { isAdmin: true }), store.updateUser(defined(a, "seeded admin a"), { isAdmin: false })]);
        const admins = (await store.listUsers()).filter((u) => u.isAdmin && u.status === "active");
        expect(admins.length).toBeGreaterThanOrEqual(1);
        expect(results.some((r) => r.status === "fulfilled")).toBe(true);
      });

      it("bump de sessionVersion em reset, logout, troca de role e inativação; não em edição simples", async () => {
        const store = new PostgresUserStore(db);
        await store.createRole({ id: "r1", name: "Op", permissions: [] });
        await store.createRole({ id: "r2", name: "Op2", permissions: [] });
        const u = await store.createUser({ fullname: "Ana", username: "ana", password: "Abcdef1!", roleId: "r1" });
        const version = async () => (await store.findById(u.id))?.sessionVersion;
        expect(await version()).toBe(0);
        await store.updateUser(u.id, { fullname: "Ana B" });
        expect(await version()).toBe(0);
        await store.updateUser(u.id, { roleId: "r2" });
        expect(await version()).toBe(1);
        await store.updateUser(u.id, { status: "inactive" });
        expect(await version()).toBe(2);
        await store.resetPassword(u.id, PasswordService.hash("Abcdef1!"));
        expect(await version()).toBe(3);
        await store.revokeSessions(u.id);
        expect(await version()).toBe(4);
      });
    });

    describe("Estoque de Pré-vencidos", () => {
      const novo = {
        codigoLoja: 1,
        produtoId: "guid-1",
        codigoProduto: 987654,
        nomeProduto: "DIPIRONA 500MG",
        codigoBarra: "7891234567895",
        validade: "2027-06",
        quantidade: 3,
        abrangenciaEm: "2027-04-10T13:00:00.000Z",
      };

      it("cria, lista pela Filial na ordem de inclusão, edita e exclui com a version", async () => {
        const store = new PostgresEstoquePreVencidoStore(db);
        const depois = await store.criar({ ...novo, abrangenciaEm: "2027-04-11T09:00:00.000Z" });
        const criado = await store.criar(novo);
        await store.criar({ ...novo, codigoLoja: 2 });
        expect(criado).toMatchObject({ version: 1, quantidade: 3, codigoProduto: 987654, abrangenciaEm: "2027-04-10T13:00:00.000Z" });
        expect((await store.listar(1)).map((i) => i.id)).toEqual([criado.id, depois.id]);
        expect(await store.lojas()).toEqual([1, 2]);

        expect(await store.atualizar(criado.id, { quantidade: 9, validade: "2027-08" }, 99)).toBeNull();
        expect(await store.atualizar(criado.id, { quantidade: 9, validade: "2027-08" }, 1)).toMatchObject({ quantidade: 9, validade: "2027-08", version: 2 });
        expect(await store.excluir(criado.id, 1)).toBe(false);
        expect(await store.excluir(criado.id, 2)).toBe(true);
        expect(await store.get(criado.id)).toBeNull();
      });

      it("grava as Baixas congeladas do Período por Filial, substitui ao gravar de novo e descarta na reabertura", async () => {
        const store = new PostgresBaixasCongeladasStore(db);
        const venda = { vendaId: 1, data: "2027-04-12 10:00:00", cancelada: false, codigoColaborador: 7, nomeColaborador: "ANA", produtoId: "guid-1", quantidade: 2 };
        const congelada = (periodoId: string, codigoLoja: number, ate: string) => ({
          periodoId,
          codigoLoja,
          ate,
          baixas: [{ codigoLoja, venda, quantidade: 2, nomeProduto: "DIPIRONA", codigoBarra: null }],
          itens: { i1: { quantidade: 3, restante: 1 } },
          congeladoEm: "2027-05-01T12:00:00.000Z",
        });
        await store.gravar("maio", [congelada("maio", 1, "2027-05-31 23:59:59")]);
        await store.gravar("abril", [congelada("abril", 1, "2027-04-30 23:59:59"), congelada("abril", 2, "2027-04-30 23:59:59")]);
        expect(await store.doPeriodo("abril")).toHaveLength(2);
        expect((await store.daLoja(1)).map((c) => c.periodoId)).toEqual(["abril", "maio"]);
        expect((await store.daLoja(1))[0]).toEqual(congelada("abril", 1, "2027-04-30 23:59:59"));
        await store.gravar("abril", [congelada("abril", 2, "2027-04-30 23:59:59")]);
        expect((await store.doPeriodo("abril")).map((c) => c.codigoLoja)).toEqual([2]);
        await store.descartar("abril");
        expect(await store.doPeriodo("abril")).toEqual([]);
      });

      it("cria uma Correção de Baixa por linha de venda, lista pela Filial, edita e exclui com a version", async () => {
        const store = new PostgresCorrecaoBaixaStore(db);
        const nova = { periodoId: "p1", codigoLoja: 1, vendaId: 10, produtoId: "guid-1", quantidade: 1, motivo: "Sem desconto", autorId: "gil", autorNome: "Gil" };
        const criada = await store.criar(nova);
        await store.criar({ ...nova, codigoLoja: 2 });
        await expect(store.criar({ ...nova, quantidade: 0 })).rejects.toBeInstanceOf(CorrecaoDuplicadaError);
        expect(criada).toMatchObject({ ...nova, version: 1 });
        expect((await store.daLoja(1)).map((c) => c.id)).toEqual([criada.id]);
        expect(await store.atualizar(criada.id, { quantidade: 0, motivo: "Outro", autorId: "lia", autorNome: "Lia" }, 9)).toBeNull();
        expect(await store.atualizar(criada.id, { quantidade: 0, motivo: "Outro", autorId: "lia", autorNome: "Lia" }, 1)).toMatchObject({ quantidade: 0, motivo: "Outro", autorNome: "Lia", version: 2 });
        expect(await store.excluir(criada.id, 1)).toBe(false);
        expect(await store.excluir(criada.id, 2)).toBe(true);
        expect(await store.get(criada.id)).toBeNull();
      });
    });

    describe("Avaliações do Colaborador", () => {
      const nova = { periodoId: "p1", codigoColaborador: 7, nomeColaborador: "ANA", codigoLoja: 1, tipoAvaliacaoId: "tav_padrao", descricao: "Atraso", valorCentavos: 1250, criadoPor: "gil" };

      it("cria, lista pelo período e pelas Filiais, edita e exclui com a version", async () => {
        const store = new PostgresAvaliacaoStore(db);
        const criada = await store.criar(nova);
        await store.criar({ ...nova, codigoLoja: 2, valorCentavos: 0 });
        expect(criada).toMatchObject({ version: 1, valorCentavos: 1250 });
        expect(await store.listar({ periodoId: "p1", lojas: [1] })).toHaveLength(1);
        expect(await store.listar({ periodoId: "p1", lojas: [] })).toHaveLength(0);
        expect(await store.listar({ periodoId: "p1" })).toHaveLength(2);
        expect(await store.listar({ periodoId: "p1", codigoColaborador: 8 })).toHaveLength(0);

        expect(await store.atualizar(criada.id, { tipoAvaliacaoId: "tav_padrao", descricao: "Falta", valorCentavos: 0 }, 99)).toBeNull();
        expect(await store.atualizar(criada.id, { tipoAvaliacaoId: "tav_padrao", descricao: "Falta", valorCentavos: 0 }, 1)).toMatchObject({ descricao: "Falta", valorCentavos: 0, version: 2 });
        expect(await store.excluir(criada.id, 1)).toBe(false);
        expect(await store.excluir(criada.id, 2)).toBe(true);
        expect(await store.get(criada.id)).toBeNull();
      });
    });

    describe("Tipos de Avaliação", () => {
      it("a migration cria o Padrão; cadastra, renomeia e arquiva com a version, liberando o nome", async () => {
        const store = new PostgresTipoAvaliacaoStore(db);
        expect((await store.listar()).find((t) => t.id === "tav_padrao")).toMatchObject({ nome: "Padrão", excluido: false });
        const tipo = await store.criar("Atendimento");
        await expect(store.criar("ATENDIMENTO")).rejects.toThrow();
        expect(await store.renomear(tipo.id, "Balcão", 99)).toBeNull();
        expect(await store.renomear(tipo.id, "Balcão", 1)).toMatchObject({ nome: "Balcão", version: 2 });
        expect(await store.arquivar(tipo.id, 2)).toBe(true);
        expect((await store.criar("balcão")).excluido).toBe(false);
      });
    });

    describe("Férias e Pontualidade", () => {
      it("persiste, lista por Filial/Colaborador, edita e exclui com version", async () => {
        const ferias = new PostgresFeriasStore(db);
        const f = await ferias.criar({
          codigoColaborador: 7,
          nomeColaborador: "ANA",
          codigoLoja: 1,
          dataInicio: "2027-04-20",
          dataFim: "2027-05-05",
          observacao: "Férias",
          criadoPor: "gil",
        });
        expect(await ferias.listar({ lojas: [1] })).toHaveLength(1);
        expect(await ferias.atualizar(f.id, { dataInicio: "2027-04-21", dataFim: "2027-05-05", observacao: null }, 1)).toMatchObject({ version: 2 });
        expect(await ferias.excluir(f.id, 2)).toBe(true);

        const pontualidade = new PostgresPontualidadeStore(db);
        const p = await pontualidade.criar({
          periodoId: "p1",
          codigoColaborador: 7,
          nomeColaborador: "ANA",
          codigoLoja: 1,
          tipo: "atraso",
          data: "2027-04-10",
          minutos: 15,
          observacao: null,
          criadoPor: "gil",
        });
        expect(await pontualidade.listar({ periodoId: "p1", lojas: [1] })).toHaveLength(1);
        expect(await pontualidade.atualizar(p.id, { tipo: "falta", data: "2027-04-10", minutos: null, observacao: "Falta" }, 1)).toMatchObject({ tipo: "falta", version: 2 });
        expect(await pontualidade.excluir(p.id, 2)).toBe(true);
      });
    });

    describe("Tipos de Meta", () => {
      it("grava o ajuste de Férias e só remove com a version certa e sem Metas", async () => {
        const tipos = new PostgresTipoMetaStore(db);
        const metas = new PostgresMetaStore(db);
        const tipo = await tipos.criar({
          nome: "Pontualidade",
          indicador: "pontualidade",
          exibicao: "atingida",
          mostrarPremio: true,
          semAlvo: false,
          regra: { tipo: "faixas", por: "valor", faixas: [{ atingimento: 0, valorCentavos: 10000 }] },
          alvoPadrao: null,
          lista: null,
          emFerias: "premio",
          ativo: true,
        });
        expect(await tipos.tipo(tipo.id)).toMatchObject({ emFerias: "premio", regra: { por: "valor" } });
        const meta = defined(await metas.criar({ periodoId: "p", tipoId: tipo.id, participantes: [], excluidos: [] }), "meta");
        expect(await tipos.excluir(tipo.id, tipo.version)).toBe(false);
        await metas.excluir(meta.id, meta.version);
        expect(await tipos.excluir(tipo.id, tipo.version + 1)).toBe(false);
        expect(await tipos.excluir(tipo.id, tipo.version)).toBe(true);
        expect(await tipos.tipo(tipo.id)).toBeNull();
      });

      it("arquivado, sai do cadastro, fica inativo e libera o nome", async () => {
        const tipos = new PostgresTipoMetaStore(db);
        const dados = { nome: "CMV", indicador: "cmv", exibicao: "atingida", mostrarPremio: true, semAlvo: false, regra: { tipo: "fixo", valorCentavos: 100 }, alvoPadrao: 30, lista: null, ativo: true } as const;
        const tipo = await tipos.criar(dados);
        await expect(tipos.criar({ ...dados, nome: "cmv" })).rejects.toThrow();
        expect(await tipos.arquivar(tipo.id, tipo.version)).toBe(true);
        expect(await tipos.tipo(tipo.id)).toMatchObject({ ativo: false, excluido: true, version: 2 });
        expect((await tipos.criar({ ...dados, nome: "cmv" })).excluido).toBe(false);
      });
    });

    describe("Furo de Estoque", () => {
      it("semeia os Motivos, aceita uma Justificativa por Ajuste e edita e exclui com a version", async () => {
        const store = new PostgresFuroEstoqueStore(db);
        const motivos = await store.listarMotivos();
        expect(motivos.map((m) => m.nome)).toContain("Vencido");
        await expect(store.criarMotivo("vencido")).rejects.toThrow();

        const nova = { periodoId: "p1", codigoMovimento: 100, codigoLoja: 1, motivoId: "mot_vencido", observacao: null, criadoPor: "gil" };
        const criada = await store.justificar(nova);
        expect(criada).toMatchObject({ version: 1, codigoMovimento: 100 });
        expect(await store.justificar(nova)).toBeNull();
        expect(await store.listarJustificativas("p1")).toHaveLength(1);

        expect(await store.atualizarJustificativa(defined(criada, "the created justification").id, { motivoId: "mot_troca", observacao: "x" }, 99)).toBeNull();
        expect(await store.atualizarJustificativa(defined(criada, "the created justification").id, { motivoId: "mot_troca", observacao: "x" }, 1)).toMatchObject({ motivoId: "mot_troca", version: 2 });
        expect(await store.excluirJustificativa(defined(criada, "the created justification").id, 1)).toBe(false);
        expect(await store.excluirJustificativa(defined(criada, "the created justification").id, 2)).toBe(true);
      });
    });

    describe("Closing Periods", () => {
      it("salva (upsert), lista e lê", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const ws = {
          id: "w1",
          name: "Out/2026",
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          status: "open" as const,
          version: 1,
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-10-01T00:00:00.000Z",
        };
        await store.save(ws);
        await store.save({ ...ws, status: "closed" });
        expect(await store.list()).toEqual([{ ...ws, status: "closed" }]);
        expect(await store.get("w1")).toEqual({ ...ws, status: "closed" });
        expect(await store.get("nada")).toBeNull();
      });

      it("remove a linha e libera o id", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const now = "2026-10-01T00:00:00.000Z";
        await store.save({ id: "w2", name: "x", startDate: "2026-11-01", endDate: "2026-11-30", status: "open", createdAt: now, updatedAt: now });
        await store.delete("w2");
        expect(await store.get("w2")).toBeNull();
      });

      it("updateIfCurrent só grava com a versão esperada e período aberto", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const base = {
          id: "w2", name: "Ago", startDate: "2026-08-01", endDate: "2026-08-30", status: "open" as const, version: 1,
          createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z",
        };
        await store.save(base);
        const next = { ...base, endDate: "2026-08-31", version: 2 };
        expect(await store.updateIfCurrent(next, 1)).toBe(true);
        expect(await store.updateIfCurrent({ ...base, endDate: "2026-08-15", version: 2 }, 1)).toBe(false);
        expect((await store.get("w2"))?.endDate).toBe("2026-08-31");
        await store.save({ ...next, status: "closed" });
        expect(await store.updateIfCurrent({ ...next, version: 3 }, 2)).toBe(false);
      });

      it("deleteIfCurrent só remove com a versão e a situação esperadas", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const base = {
          id: "w4", name: "Nov", startDate: "2026-11-01", endDate: "2026-11-30", status: "open" as const, version: 1,
          createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
        };
        await store.save(base);
        expect(await store.deleteIfCurrent("w4", 2, "open")).toBe(false);
        expect(await store.deleteIfCurrent("w4", 1, "closed")).toBe(false);
        expect(await store.get("w4")).not.toBeNull();
        expect(await store.deleteIfCurrent("w4", 1, "open")).toBe(true);
        expect(await store.get("w4")).toBeNull();
        expect(await store.deleteIfCurrent("w4", 1, "open")).toBe(false);
      });

      it("a restrição de exclusão recusa faixas que coincidem, mesmo em gravações concorrentes", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const at = "2026-12-01T00:00:00.000Z";
        const make = (id: string, startDate: string, endDate: string) => ({
          id, name: id, startDate, endDate, status: "open" as const, version: 1, createdAt: at, updatedAt: at,
        });
        await store.save(make("a", "2026-12-01", "2026-12-15"));
        await expect(store.save(make("b", "2026-12-15", "2026-12-20"))).rejects.toBeInstanceOf(PeriodOverlapError);
        await store.save(make("c", "2026-12-16", "2026-12-20")); // faixas adjacentes não coincidem
        await expect(store.updateIfCurrent({ ...make("c", "2026-12-10", "2026-12-20"), version: 2 }, 1)).rejects.toBeInstanceOf(PeriodOverlapError);
        // O upsert do próprio período não conflita consigo mesmo.
        await store.save({ ...make("a", "2026-12-01", "2026-12-15"), name: "renomeado" });

        const results = await Promise.allSettled([
          store.save(make("d", "2027-01-01", "2027-01-31")),
          store.save(make("e", "2027-01-15", "2027-02-15")),
        ]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: expect.any(PeriodOverlapError) });
      });

      it("transitionIfCurrent só grava com a versão e a situação esperadas", async () => {
        const store = new PostgresClosingPeriodStore(db);
        const base = {
          id: "w3", name: "Set", startDate: "2026-09-01", endDate: "2026-09-30", status: "open" as const, version: 1,
          createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z",
        };
        await store.save(base);
        expect(await store.transitionIfCurrent({ ...base, status: "closed", version: 2 }, 5, "open")).toBe(false);
        expect(await store.transitionIfCurrent({ ...base, status: "closed", version: 2 }, 1, "closed")).toBe(false);
        expect(await store.transitionIfCurrent({ ...base, status: "closed", version: 2 }, 1, "open")).toBe(true);
        expect((await store.get("w3"))?.status).toBe("closed");
      });
    });
  });
});
