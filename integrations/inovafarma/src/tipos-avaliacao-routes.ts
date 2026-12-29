import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { NomeDuplicadoError } from "./erros-de-store.js";
import { ator, recusaDeValidacao, Version, versaoDaQuery, versaoDesatualizada, type AuthContext } from "./metas-comum.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { TIPO_AVALIACAO_ACTIONS, TIPO_AVALIACAO_PLUGIN, TIPO_AVALIACAO_TARGET } from "./tipos-avaliacao-audit.js";
import type { TipoAvaliacao, TipoAvaliacaoStore } from "./tipos-avaliacao-store.js";
import type { TipoMetaStore } from "./tipos-meta-store.js";
import type { AuditService } from "./vinculo-audit.js";

export interface TiposAvaliacaoRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: Pick<ModuleContext["permissions"], "has">;
  auth: MiddlewareHandler;
  store: TipoAvaliacaoStore;
  tiposMeta: TipoMetaStore;
  audit: AuditService;
}

const NAO_ENCONTRADO = "Tipo de Avaliação não encontrado.";
const NOME_DUPLICADO = "Já existe um Tipo de Avaliação com este nome.";
const ULTIMO = "Este é o único Tipo de Avaliação: cadastre outro antes de excluir.";
const VERSAO_DESATUALIZADA = versaoDesatualizada("O Tipo de Avaliação foi alterado por outra pessoa. A lista foi recarregada.");

const Novo = z.object({ nome: z.string().trim().min(1, "Informe o nome do Tipo de Avaliação.").max(80, "O nome deve ter no máximo 80 caracteres.") });
const Edicao = Novo.extend({ version: Version });

export function registerTiposAvaliacaoRoutes({ routes, permissions, auth, store, tiposMeta, audit }: TiposAvaliacaoRoutesDeps): void {
  const geral = INOVAFARMA_PERMISSIONS.ref("avaliacoes-geral:manage");
  const metas = INOVAFARMA_PERMISSIONS.ref("tipos-meta:manage");
  const pode = (c: AuthContext, ref: { key: string }) => permissions.has(c.get("user")?.permissions, ref.key);

  const registrar = (c: AuthContext, action: string, tipo: TipoAvaliacao, anterior: string | null = null) =>
    audit.record({ plugin: TIPO_AVALIACAO_PLUGIN, action, actor: ator(c), target: { type: TIPO_AVALIACAO_TARGET, id: tipo.id }, attributes: { nome: tipo.nome, anterior } });

  const publico = ({ id, nome, excluido, version }: TipoAvaliacao, usadoEm: string[] = []) => ({ id, nome, excluido, version, tiposMeta: usadoEm });

  /** O Tipo do cadastro; undefined se não existe ou foi excluído. */
  const doCadastro = async (c: AuthContext) => (await store.listar()).find((t) => t.id === c.req.param("id") && !t.excluido);

  // Também serve ao cadastro de Tipos de Meta, que escolhe o Tipo de Avaliação; os excluídos vêm marcados, para quem ainda usa um.
  routes.get("/avaliacoes/tipos", auth, async (c: AuthContext) => {
    if (!pode(c, geral) && !pode(c, metas)) return c.json({ error: geral.deniedMessage }, 403);
    const usos = (await tiposMeta.listar()).filter((t) => !t.excluido);
    return c.json((await store.listar()).map((t) => publico(t, usos.filter((m) => m.tipoAvaliacaoId === t.id).map((m) => m.nome))));
  });

  routes.post("/avaliacoes/tipos", auth, async (c: AuthContext) => {
    if (!pode(c, geral)) return c.json({ error: geral.deniedMessage }, 403);
    const parsed = Novo.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    try {
      const criado = await store.criar(parsed.data.nome);
      await registrar(c, TIPO_AVALIACAO_ACTIONS.criar, criado);
      return c.json(publico(criado), 201);
    } catch (err: unknown) {
      if (err instanceof NomeDuplicadoError) return c.json({ error: NOME_DUPLICADO }, 409);
      throw err;
    }
  });

  routes.put("/avaliacoes/tipos/:id", auth, async (c: AuthContext) => {
    if (!pode(c, geral)) return c.json({ error: geral.deniedMessage }, 403);
    const anterior = await doCadastro(c);
    if (!anterior) return c.json({ error: NAO_ENCONTRADO }, 404);
    const parsed = Edicao.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    try {
      const renomeado = await store.renomear(anterior.id, parsed.data.nome, parsed.data.version);
      if (!renomeado) return c.json(VERSAO_DESATUALIZADA, 409);
      await registrar(c, TIPO_AVALIACAO_ACTIONS.editar, renomeado, anterior.nome);
      return c.json(publico(renomeado));
    } catch (err: unknown) {
      if (err instanceof NomeDuplicadoError) return c.json({ error: NOME_DUPLICADO }, 409);
      throw err;
    }
  });

  // Sai do cadastro, mas fica guardado: as Avaliações dele continuam descontando nas Metas.
  routes.delete("/avaliacoes/tipos/:id", auth, async (c: AuthContext) => {
    if (!pode(c, geral)) return c.json({ error: geral.deniedMessage }, 403);
    const tipo = await doCadastro(c);
    if (!tipo) return c.json({ error: NAO_ENCONTRADO }, 404);
    const lida = versaoDaQuery(c);
    if ("recusa" in lida) return lida.recusa;
    if ((await store.listar()).filter((t) => !t.excluido).length === 1) return c.json({ error: ULTIMO }, 409);
    if (!(await store.arquivar(tipo.id, lida.version))) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, TIPO_AVALIACAO_ACTIONS.excluir, tipo);
    return c.body(null, 204);
  });
}
