import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { colaboradoresElegiveis, formatarColaboradoresElegiveis, gerenciaLoja, lojasGerenciadasDoUsuario } from "./colaboradores-elegiveis.js";
import type { UsersService } from "./colaboradores-routes.js";
import { FERIAS_ACTIONS, FERIAS_PLUGIN, FERIAS_TARGET, type AtributosFerias } from "./ferias-audit.js";
import type { Ferias, FeriasStore } from "./ferias-store.js";
import { ator, Codigo, CodigoEmTexto, ERP_INDISPONIVEL, recusaDeValidacao, Version, versaoDaQuery, versaoDesatualizada, vinculoDoUsuario, type AuthContext, type ErpQuery } from "./metas-comum.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { lojasDoErp } from "./pre-vencidos-comum.js";
import type { AuditService } from "./vinculo-audit.js";
import type { VinculoStore } from "./vinculo-store.js";

export interface FeriasRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: Pick<ModuleContext["permissions"], "has">;
  auth: MiddlewareHandler;
  erpClient: () => ErpQuery | undefined;
  store: FeriasStore;
  vinculos: VinculoStore;
  users: UsersService;
  audit: AuditService;
}

const VERSAO_DESATUALIZADA = versaoDesatualizada("As Férias foram alteradas por outra pessoa. A lista foi recarregada.");
const NAO_ENCONTRADA = "Registro de Férias não encontrado.";
const LOJA_FORA = "A Filial informada não está entre as Filiais que você gerencia.";

const DataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.");
const Observacao = z.string().trim().max(500, "A observação deve ter no máximo 500 caracteres.").nullable().optional().transform((v) => (v && v.length > 0 ? v : null));

const DatasSchema = z.object({ dataInicio: DataIso, dataFim: DataIso });
const validarIntervalo = (d: { dataInicio: string; dataFim: string }, ctx: z.RefinementCtx) => {
  if (d.dataFim < d.dataInicio) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dataFim"], message: "A data de fim deve ser igual ou posterior à data de início." });
  }
};

const Nova = DatasSchema.extend({ codigoColaborador: Codigo, codigoLoja: Codigo, observacao: Observacao }).superRefine(validarIntervalo);
const Edicao = DatasSchema.extend({ observacao: Observacao, version: Version }).superRefine(validarIntervalo);
const Filtro = z.object({ codigoLoja: CodigoEmTexto.optional(), codigoColaborador: CodigoEmTexto.optional() });

const publico = ({ criadoPor: _criadoPor, ...resto }: Ferias) => resto;

export function registerFeriasRoutes({ routes, permissions, auth, erpClient, store, vinculos, users, audit }: FeriasRoutesDeps): void {
  const individual = INOVAFARMA_PERMISSIONS.ref("ferias-individual:view");
  const porLoja = INOVAFARMA_PERMISSIONS.ref("ferias-loja:manage");
  const geral = INOVAFARMA_PERMISSIONS.ref("ferias-geral:manage");
  const pode = (c: AuthContext, ref: { key: string }) => permissions.has(c.get("user")?.permissions, ref.key);
  const podeGerenciar = (c: AuthContext) => pode(c, geral) || pode(c, porLoja);
  const lojasGerenciadas = (c: AuthContext) => lojasGerenciadasDoUsuario(c, vinculos, pode(c, geral));

  const vinculoDe = async (c: AuthContext) => {
    const sub = c.get("user")?.sub;
    return sub ? vinculoDoUsuario(vinculos, sub) : null;
  };

  const registrar = (c: AuthContext, action: string, alvo: Ferias, anterior: AtributosFerias["anterior"] = null) =>
    audit.record({
      plugin: FERIAS_PLUGIN,
      action,
      actor: ator(c),
      target: { type: FERIAS_TARGET, id: alvo.id },
      attributes: {
        codigoColaborador: alvo.codigoColaborador,
        nomeColaborador: alvo.nomeColaborador,
        codigoLoja: alvo.codigoLoja,
        dataInicio: alvo.dataInicio,
        dataFim: alvo.dataFim,
        observacao: alvo.observacao,
        anterior,
      } satisfies AtributosFerias,
    });

  routes.get("/ferias/contexto", auth, async (c: AuthContext) => {
    const podeVer = pode(c, individual);
    const gerenciar = podeGerenciar(c);
    if (!podeVer && !gerenciar) return c.json({ error: individual.deniedMessage }, 403);
    const vinculo = await vinculoDe(c);
    const lojasErp = await lojasDoErp(erpClient());
    const lojas = gerenciar ? await lojasGerenciadas(c) : [];
    return c.json({
      podeVer,
      podeGerenciar: gerenciar,
      todasAsLojas: pode(c, geral),
      vinculado: vinculo?.usuarioId != null,
      lojas: lojasErp,
      lojasGerenciadas: lojas === undefined ? lojasErp : lojas.map((codigo) => ({ codigo, nome: lojasErp.find((l) => l.codigo === codigo)?.nome ?? "" })),
    });
  });

  routes.get("/ferias/minhas", auth, async (c: AuthContext) => {
    if (!pode(c, individual)) return c.json({ error: individual.deniedMessage }, 403);
    const vinculo = await vinculoDe(c);
    if (!vinculo?.usuarioId) return c.json([]);
    return c.json((await store.listar({ codigoColaborador: vinculo.codigoColaborador })).map(publico));
  });

  routes.get("/ferias/colaboradores", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const lojas = await lojasGerenciadas(c);
    const lista = await colaboradoresElegiveis(c, { erpClient, vinculos }, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    return c.json(await formatarColaboradoresElegiveis(lista, lojas, { users, vinculos }));
  });

  routes.get("/ferias", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const consulta = Filtro.safeParse({ codigoLoja: c.req.query("codigoLoja") || undefined, codigoColaborador: c.req.query("codigoColaborador") || undefined });
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const { codigoLoja, codigoColaborador } = consulta.data;
    const lojas = await lojasGerenciadas(c);
    const filtro = codigoLoja === undefined ? lojas : gerenciaLoja(lojas, codigoLoja) ? [codigoLoja] : [];
    const nomes = new Map((await users.list()).map((u) => [u.id, u.fullname]));
    return c.json((await store.listar({ lojas: filtro, codigoColaborador })).map((f) => ({ ...publico(f), lancadoPor: nomes.get(f.criadoPor) ?? "" })));
  });

  routes.post("/ferias", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const parsed = Nova.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { codigoColaborador, codigoLoja, dataInicio, dataFim, observacao } = parsed.data;

    const lojas = await lojasGerenciadas(c);
    if (!gerenciaLoja(lojas, codigoLoja)) return c.json({ error: LOJA_FORA }, 403);
    if ((await vinculoDe(c))?.codigoColaborador === codigoColaborador) return c.json({ error: "Você não pode lançar Férias para si mesmo." }, 403);
    const lista = await colaboradoresElegiveis(c, { erpClient, vinculos }, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    const colaborador = lista.find((v) => v.codigoColaborador === codigoColaborador);
    if (!colaborador || (colaborador.lojas.length > 0 && !colaborador.lojas.includes(codigoLoja))) return c.json({ error: "O Colaborador não é da Filial informada." }, 403);

    const criada = await store.criar({
      codigoColaborador,
      nomeColaborador: colaborador.nome || `Colaborador cód. ${codigoColaborador}`,
      codigoLoja,
      dataInicio,
      dataFim,
      observacao,
      criadoPor: c.get("user")?.sub ?? "",
    });
    await registrar(c, FERIAS_ACTIONS.criar, criada);
    return c.json(publico(criada), 201);
  });

  const gerenciavel = async (c: AuthContext) => {
    if (!podeGerenciar(c)) return { recusa: c.json({ error: porLoja.deniedMessage }, 403) } as const;
    const registro = await store.get(c.req.param("id") ?? "");
    if (!registro || !gerenciaLoja(await lojasGerenciadas(c), registro.codigoLoja)) return { recusa: c.json({ error: NAO_ENCONTRADA }, 404) } as const;
    if ((await vinculoDe(c))?.codigoColaborador === registro.codigoColaborador) return { recusa: c.json({ error: "Você não pode alterar as próprias Férias." }, 403) } as const;
    return { registro } as const;
  };

  routes.put("/ferias/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavel(c);
    if ("recusa" in alvo) return alvo.recusa;
    const parsed = Edicao.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { version, dataInicio, dataFim, observacao } = parsed.data;
    const atualizada = await store.atualizar(alvo.registro.id, { dataInicio, dataFim, observacao }, version);
    if (!atualizada) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, FERIAS_ACTIONS.editar, atualizada, {
      dataInicio: alvo.registro.dataInicio,
      dataFim: alvo.registro.dataFim,
      observacao: alvo.registro.observacao,
    });
    return c.json(publico(atualizada));
  });

  routes.delete("/ferias/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavel(c);
    if ("recusa" in alvo) return alvo.recusa;
    const lida = versaoDaQuery(c);
    if ("recusa" in lida) return lida.recusa;
    if (!(await store.excluir(alvo.registro.id, lida.version))) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, FERIAS_ACTIONS.excluir, alvo.registro);
    return c.json({ success: true });
  });
}
