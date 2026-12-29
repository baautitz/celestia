import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { colaboradoresElegiveis, formatarColaboradoresElegiveis, gerenciaLoja, lojasGerenciadasDoUsuario } from "./colaboradores-elegiveis.js";
import type { UsersService } from "./colaboradores-routes.js";
import { ator, Codigo, CodigoEmTexto, ERP_INDISPONIVEL, PERIODO_NAO_ENCONTRADO, periodoAindaAberto, recusaDeValidacao, Version, versaoDaQuery, versaoDesatualizada, vinculoDoUsuario, type AuthContext, type ErpQuery } from "./metas-comum.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { PONTUALIDADE_ACTIONS, PONTUALIDADE_PLUGIN, PONTUALIDADE_TARGET, type AtributosPontualidade } from "./pontualidade-audit.js";
import { TIPOS_PONTUALIDADE, type Pontualidade, type PontualidadeStore } from "./pontualidade-store.js";
import { lojasDoErp } from "./pre-vencidos-comum.js";
import type { PeriodoResumo, PeriodsService } from "./pre-vencidos-routes.js";
import type { AuditService } from "./vinculo-audit.js";
import type { VinculoStore } from "./vinculo-store.js";

export interface PontualidadeRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: Pick<ModuleContext["permissions"], "has">;
  auth: MiddlewareHandler;
  erpClient: () => ErpQuery | undefined;
  store: PontualidadeStore;
  vinculos: VinculoStore;
  users: UsersService;
  periods: PeriodsService;
  audit: AuditService;
}

const VERSAO_DESATUALIZADA = versaoDesatualizada("A ocorrência de Pontualidade foi alterada por outra pessoa. A lista foi recarregada.");
const PERIODO_FECHADO = "O Período de Fechamento está fechado: não é possível lançar, alterar nem excluir.";
const NAO_ENCONTRADA = "Ocorrência de Pontualidade não encontrada.";
const LOJA_FORA = "A Filial informada não está entre as Filiais que você gerencia.";

const DataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.");
const Minutos = z.number().int("Os minutos devem ser um número inteiro.").min(1, "Informe ao menos 1 minuto.").max(1440, "Minutos inválidos.").nullable().optional().default(null);
const Observacao = z.string().trim().max(500, "A observação deve ter no máximo 500 caracteres.").nullable().optional().transform((v) => (v && v.length > 0 ? v : null));
const Campos = z.object({ tipo: z.enum(TIPOS_PONTUALIDADE), data: DataIso, minutos: Minutos, observacao: Observacao });
const Nova = Campos.extend({ periodoId: z.string().min(1), codigoColaborador: Codigo, codigoLoja: Codigo });
const Edicao = Campos.extend({ version: Version });
const PeriodoId = z.string({ error: "Parâmetro 'periodoId' é obrigatório." }).min(1, "Parâmetro 'periodoId' é obrigatório.");
const Filtro = z.object({ periodoId: PeriodoId, codigoLoja: CodigoEmTexto.optional(), codigoColaborador: CodigoEmTexto.optional() });

const publico = ({ criadoPor: _criadoPor, ...resto }: Pontualidade) => resto;
const dataNoPeriodo = (data: string, periodo: PeriodoResumo) => data >= periodo.startDate && data <= periodo.endDate;

export function registerPontualidadeRoutes({ routes, permissions, auth, erpClient, store, vinculos, users, periods, audit }: PontualidadeRoutesDeps): void {
  const individual = INOVAFARMA_PERMISSIONS.ref("pontualidade-individual:view");
  const porLoja = INOVAFARMA_PERMISSIONS.ref("pontualidade-loja:manage");
  const geral = INOVAFARMA_PERMISSIONS.ref("pontualidade-geral:manage");
  const pode = (c: AuthContext, ref: { key: string }) => permissions.has(c.get("user")?.permissions, ref.key);
  const podeGerenciar = (c: AuthContext) => pode(c, geral) || pode(c, porLoja);
  const lojasGerenciadas = (c: AuthContext) => lojasGerenciadasDoUsuario(c, vinculos, pode(c, geral));

  const vinculoDe = async (c: AuthContext) => {
    const sub = c.get("user")?.sub;
    return sub ? vinculoDoUsuario(vinculos, sub) : null;
  };

  const periodosOrdenados = async () => (await periods.list()).sort((a, b) => b.startDate.localeCompare(a.startDate));

  const registrar = (c: AuthContext, action: string, alvo: Pontualidade, periodo: PeriodoResumo, anterior: AtributosPontualidade["anterior"] = null) =>
    audit.record({
      plugin: PONTUALIDADE_PLUGIN,
      action,
      actor: ator(c),
      target: { type: PONTUALIDADE_TARGET, id: alvo.id },
      attributes: {
        periodo: periodo.name,
        codigoColaborador: alvo.codigoColaborador,
        nomeColaborador: alvo.nomeColaborador,
        codigoLoja: alvo.codigoLoja,
        tipo: alvo.tipo,
        data: alvo.data,
        minutos: alvo.minutos,
        observacao: alvo.observacao,
        anterior,
      } satisfies AtributosPontualidade,
    });

  routes.get("/pontualidade/contexto", auth, async (c: AuthContext) => {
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
      periodos: await periodosOrdenados(),
      lojas: lojasErp,
      lojasGerenciadas: lojas === undefined ? lojasErp : lojas.map((codigo) => ({ codigo, nome: lojasErp.find((l) => l.codigo === codigo)?.nome ?? "" })),
    });
  });

  routes.get("/pontualidade/minhas", auth, async (c: AuthContext) => {
    if (!pode(c, individual)) return c.json({ error: individual.deniedMessage }, 403);
    const periodoId = PeriodoId.safeParse(c.req.query("periodoId"));
    if (!periodoId.success) return recusaDeValidacao(c, periodoId.error);
    const vinculo = await vinculoDe(c);
    if (!vinculo?.usuarioId) return c.json([]);
    return c.json((await store.listar({ periodoId: periodoId.data, codigoColaborador: vinculo.codigoColaborador })).map(publico));
  });

  routes.get("/pontualidade/colaboradores", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const lojas = await lojasGerenciadas(c);
    const lista = await colaboradoresElegiveis(c, { erpClient, vinculos }, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    return c.json(await formatarColaboradoresElegiveis(lista, lojas, { users, vinculos }));
  });

  routes.get("/pontualidade", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const consulta = Filtro.safeParse({ periodoId: c.req.query("periodoId"), codigoLoja: c.req.query("codigoLoja") || undefined, codigoColaborador: c.req.query("codigoColaborador") || undefined });
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const { periodoId, codigoLoja, codigoColaborador } = consulta.data;
    const lojas = await lojasGerenciadas(c);
    const filtro = codigoLoja === undefined ? lojas : gerenciaLoja(lojas, codigoLoja) ? [codigoLoja] : [];
    const nomes = new Map((await users.list()).map((u) => [u.id, u.fullname]));
    return c.json((await store.listar({ periodoId, lojas: filtro, codigoColaborador })).map((p) => ({ ...publico(p), lancadoPor: nomes.get(p.criadoPor) ?? "" })));
  });

  routes.post("/pontualidade", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const parsed = Nova.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { periodoId, codigoColaborador, codigoLoja, tipo, data, minutos, observacao } = parsed.data;

    const lojas = await lojasGerenciadas(c);
    if (!gerenciaLoja(lojas, codigoLoja)) return c.json({ error: LOJA_FORA }, 403);
    if ((await vinculoDe(c))?.codigoColaborador === codigoColaborador) return c.json({ error: "Você não pode lançar Pontualidade para si mesmo." }, 403);
    const lista = await colaboradoresElegiveis(c, { erpClient, vinculos }, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    const colaborador = lista.find((v) => v.codigoColaborador === codigoColaborador);
    if (!colaborador || (colaborador.lojas.length > 0 && !colaborador.lojas.includes(codigoLoja))) return c.json({ error: "O Colaborador não é da Filial informada." }, 403);

    const periodo = (await periods.list()).find((p) => p.id === periodoId);
    if (!periodo) return c.json({ error: PERIODO_NAO_ENCONTRADO }, 404);
    if (periodo.status !== "open") return c.json({ error: PERIODO_FECHADO }, 409);
    if (!dataNoPeriodo(data, periodo)) return c.json({ error: "A data da ocorrência deve estar dentro do Período selecionado." }, 400);
    if (!(await periodoAindaAberto(periods, periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);

    const criada = await store.criar({
      periodoId,
      codigoColaborador,
      nomeColaborador: colaborador.nome || `Colaborador cód. ${codigoColaborador}`,
      codigoLoja,
      tipo,
      data,
      minutos: tipo === "atraso" ? minutos : null,
      observacao,
      criadoPor: c.get("user")?.sub ?? "",
    });
    await registrar(c, PONTUALIDADE_ACTIONS.criar, criada, periodo);
    return c.json(publico(criada), 201);
  });

  const gerenciavelEmPeriodoAberto = async (c: AuthContext) => {
    if (!podeGerenciar(c)) return { recusa: c.json({ error: porLoja.deniedMessage }, 403) } as const;
    const registro = await store.get(c.req.param("id") ?? "");
    if (!registro || !gerenciaLoja(await lojasGerenciadas(c), registro.codigoLoja)) return { recusa: c.json({ error: NAO_ENCONTRADA }, 404) } as const;
    if ((await vinculoDe(c))?.codigoColaborador === registro.codigoColaborador) return { recusa: c.json({ error: "Você não pode alterar a própria Pontualidade." }, 403) } as const;
    const periodo = (await periods.list()).find((p) => p.id === registro.periodoId);
    if (!periodo) return { recusa: c.json({ error: PERIODO_NAO_ENCONTRADO }, 404) } as const;
    if (periodo.status !== "open") return { recusa: c.json({ error: PERIODO_FECHADO }, 409) } as const;
    return { registro, periodo } as const;
  };

  routes.put("/pontualidade/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavelEmPeriodoAberto(c);
    if ("recusa" in alvo) return alvo.recusa;
    const parsed = Edicao.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { version, tipo, data, minutos, observacao } = parsed.data;
    if (!dataNoPeriodo(data, alvo.periodo)) return c.json({ error: "A data da ocorrência deve estar dentro do Período selecionado." }, 400);
    if (!(await periodoAindaAberto(periods, alvo.registro.periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);
    const atualizada = await store.atualizar(alvo.registro.id, { tipo, data, minutos: tipo === "atraso" ? minutos : null, observacao }, version);
    if (!atualizada) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, PONTUALIDADE_ACTIONS.editar, atualizada, alvo.periodo, {
      tipo: alvo.registro.tipo,
      data: alvo.registro.data,
      minutos: alvo.registro.minutos,
      observacao: alvo.registro.observacao,
    });
    return c.json(publico(atualizada));
  });

  routes.delete("/pontualidade/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavelEmPeriodoAberto(c);
    if ("recusa" in alvo) return alvo.recusa;
    const lida = versaoDaQuery(c);
    if ("recusa" in lida) return lida.recusa;
    if (!(await periodoAindaAberto(periods, alvo.registro.periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);
    if (!(await store.excluir(alvo.registro.id, lida.version))) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, PONTUALIDADE_ACTIONS.excluir, alvo.registro, alvo.periodo);
    return c.json({ success: true });
  });
}
