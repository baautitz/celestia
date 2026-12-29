import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { APURACAO_ACTIONS, APURACAO_PLUGIN, APURACAO_TARGET, type AtributosCongelamento } from "./apuracao-audit.js";
import { apurarParticipante, totaisPorColaborador, type DadosColaborador } from "./apuracao.js";
import type { ApuracaoPeriodo, ApuracaoStore, ComissoesPorColaborador, MetaApurada } from "./apuracao-store.js";
import type { AvaliacaoStore } from "./avaliacoes-store.js";
import { diasFeriasNoPeriodo, diasInclusivos } from "./ferias.js";
import type { Ferias, FeriasStore } from "./ferias-store.js";
import type { PontualidadeStore } from "./pontualidade-store.js";
import { comissoesSql, desempenhoSql } from "./desempenho-vendas.js";
import { horaDoErp } from "./baixas-da-loja.js";
import type { IndicadorId } from "./indicadores.js";
import { listaSql, type LinhaLista } from "./lista-produtos.js";
import { ator, CodigoEmTexto, ERP_INDISPONIVEL, erroDoErp, PERIODO_NAO_ENCONTRADO, recusaDeValidacao, SEM_CONEXAO, vinculoDoUsuario, type AuthContext, type ErpQuery } from "./metas-comum.js";
import type { MetaStore } from "./metas-store.js";
import { ordenarMetas } from "./metas-store.js";
import { metasDoPeriodo, metasVisiveis } from "./metas-do-periodo.js";
import type { UsersService } from "./colaboradores-routes.js";
import { minhaMeta, type MinhaBaixa } from "./minhas-metas.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import type { PeriodoResumo, PeriodsService } from "./pre-vencidos-routes.js";
import { baixaPublica, baixasDoPeriodo, type BaixasDoPeriodoDeps } from "./baixas-do-periodo.js";
import type { EstoquePreVencidoStore } from "./estoque-pre-vencidos-store.js";
import type { BaixasCongeladasStore } from "./baixas-congeladas-store.js";
import type { CorrecaoBaixaStore } from "./correcoes-baixa-store.js";
import { descreverPremio, temLista, type TipoMeta } from "./tipos-meta.js";
import type { TipoAvaliacaoStore } from "./tipos-avaliacao-store.js";
import type { TipoMetaStore } from "./tipos-meta-store.js";
import { atorDoEvento, pendentesDoFechamento, periodoDoPayload } from "./pendentes-do-fechamento.js";
import { vinculoDesfeito, type VinculoStore } from "./vinculo-store.js";
import type { AuditService } from "./vinculo-audit.js";

export interface AcompanhamentoRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: Pick<ModuleContext["permissions"], "has">;
  auth: MiddlewareHandler;
  events: Pick<ModuleContext["events"], "before" | "after">;
  erpClient: () => ErpQuery | undefined;
  tipos: TipoMetaStore;
  metas: MetaStore;
  vinculos: VinculoStore;
  avaliacoes: AvaliacaoStore;
  tiposAvaliacao: TipoAvaliacaoStore;
  ferias?: FeriasStore;
  pontualidade?: PontualidadeStore;
  /** Estoque de Pré-vencidos: as Baixas dão o Indicador "Pré-vencidos vendidos". */
  estoque: EstoquePreVencidoStore;
  /** Baixas gravadas no fechamento: num Período fechado, o Indicador soma as gravadas. */
  congeladas: BaixasCongeladasStore;
  /** Correções de Baixa: fixam quanto uma venda baixa. */
  correcoes: CorrecaoBaixaStore;
  apuracoes: ApuracaoStore;
  periods: PeriodsService;
  audit: AuditService;
  users: UsersService;
}

/** Visualizações do Acompanhamento: o Geral e o por Filial (não há Individual: ele é a aba Minhas Metas). */
const VISUALIZACOES_METAS = ["geral", "loja"] as const;
const ConsultaAcompanhamento = z.object({
  visualizacao: z.enum(VISUALIZACOES_METAS, { error: "Parâmetro 'visualizacao' deve ser geral ou loja." }).optional(),
  codigoEmpresa: CodigoEmTexto.optional(),
});

const LOJA_FORA = "A Filial informada não está entre as Filiais do seu Colaborador.";
const FECHAMENTO_SEM_APURACAO = "Não foi possível apurar as Metas do Período no ERP InovaFarma: o Período não pode ser fechado agora. Tente novamente em instantes.";
/** A Apuração ao fechar consulta o ERP inteiro do Período: mais que os 2 s padrão de um handler. */
const TEMPO_APURACAO_MS = 120_000;

/**
 * Visualizações do Acompanhamento que o Usuário tem: Geral pela Permission; Filial pela Permission e pelas
 * Filiais confirmadas no Vínculo dele (sem Filial, não há Visualização Filial).
 */
export async function visualizacoesDasMetas(
  user: { sub?: string; permissions?: string[] } | undefined,
  has: (permissions: readonly string[] | undefined, key: string) => boolean,
  vinculos: VinculoStore,
): Promise<{ geral: boolean; lojas: number[] | null }> {
  const geral = has(user?.permissions, INOVAFARMA_PERMISSIONS.keys["metas-geral:view"]);
  if (!has(user?.permissions, INOVAFARMA_PERMISSIONS.keys["metas-loja:view"]) || !user?.sub) return { geral, lojas: null };
  const vinculo = await vinculoDoUsuario(vinculos, user.sub);
  return { geral, lojas: vinculo?.lojas.length ? vinculo.lojas : null };
}

/**
 * Colaborador de Minhas Metas: o vinculado ao Usuário, se ele tem a Permission. Sem Vínculo, null (fail-closed,
 * como a Visualização Individual de vendas).
 */
export async function colaboradorDasMinhasMetas(
  user: { sub?: string; permissions?: string[] } | undefined,
  has: (permissions: readonly string[] | undefined, key: string) => boolean,
  vinculos: VinculoStore,
): Promise<number | null> {
  if (!has(user?.permissions, INOVAFARMA_PERMISSIONS.keys["metas-individual:view"]) || !user?.sub) return null;
  return (await vinculoDoUsuario(vinculos, user.sub))?.codigoColaborador ?? null;
}

type LinhaComissao = { codigoColaborador: number; nomeColaborador: string; comissao: number | null; incentivo: number | null };

/** Valor do ERP em R$ para centavos. */
const centavos = (v: number | null | undefined) => Math.round((Number(v) || 0) * 100);

type LinhaDesempenho = { codigoColaborador: number; quantidadeVendas: number | null; totalLiquido: number | null; totalCmv: number | null; vendasComCadastro: number | null; totalBruto: number | null; totalDesconto: number | null };

const INDICADORES_DE_VENDAS: Partial<Record<IndicadorId, (r: LinhaDesempenho) => number>> = (() => {
  const n = (v: number | null | undefined) => Number(v) || 0;
  const porVenda = (r: LinhaDesempenho, valor: number) => (n(r.quantidadeVendas) > 0 ? valor / n(r.quantidadeVendas) : 0);
  return {
    "venda-liquida": (r) => Math.round(n(r.totalLiquido) * 100),
    "desconto-valor": (r) => Math.round(n(r.totalDesconto) * 100),
    "desconto-percent": (r) => (n(r.totalBruto) > 0 ? (n(r.totalDesconto) / n(r.totalBruto)) * 100 : 0),
    cmv: (r) => (n(r.totalLiquido) > 0 ? (n(r.totalCmv) / n(r.totalLiquido)) * 100 : 0),
    "ticket-medio": (r) => Math.round(porVenda(r, n(r.totalLiquido) * 100)),
    "vendas-cadastro-qtd": (r) => n(r.vendasComCadastro),
    "vendas-cadastro-percent": (r) => porVenda(r, n(r.vendasComCadastro) * 100),
  };
})();

export function registerAcompanhamentoRoutes(deps: AcompanhamentoRoutesDeps): void {
  const { routes, permissions, auth, events, erpClient, tipos, metas, vinculos, avaliacoes, tiposAvaliacao, ferias, pontualidade, estoque, congeladas, correcoes, apuracoes, periods, audit, users } = deps;
  const montagem = metasDoPeriodo({ erpClient, tipos, metas, audit });
  const baixasDeps: BaixasDoPeriodoDeps = { erpClient, store: estoque, congeladas, correcoes };
  const geralRef = INOVAFARMA_PERMISSIONS.ref("metas-geral:view");
  const lojaRef = INOVAFARMA_PERMISSIONS.ref("metas-loja:view");
  const individualRef = INOVAFARMA_PERMISSIONS.ref("metas-individual:view");
  const manageRef = INOVAFARMA_PERMISSIONS.ref("metas:manage");

  /**
   * O que o ERP e o Plugin têm de cada Colaborador no Período, somado em todas as Filiais, e o vendido da Lista de cada
   * Tipo de Meta de Lista (por Tipo, por Colaborador). Lança se o ERP falhar.
   */
  async function dadosDoPeriodo(
    periodo: PeriodoResumo,
    indicadores: Set<IndicadorId>,
    tiposLista: TipoMeta[],
  ): Promise<{ dados: Map<number, DadosColaborador>; listas: Map<string, Map<number, number>>; descontos: Map<string, Map<number, number>> }> {
    /** Descontos em centavos, por Tipo de Avaliação e por Colaborador. */
    const descontos = new Map<string, Map<number, number>>();
    const dados = new Map<number, DadosColaborador>();
    const listas = new Map<string, Map<number, number>>();
    const de = (codigo: number) => {
      const d = dados.get(codigo) ?? { indicadores: {}, descontosCentavos: 0 };
      dados.set(codigo, d);
      return d;
    };
    const datas = { dataInicio: `${periodo.startDate} 00:00:00`, dataFim: `${periodo.endDate} 23:59:59` };
    const deVendas = [...indicadores].filter((i) => INDICADORES_DE_VENDAS[i]);
    const precisaErp = deVendas.length > 0 || tiposLista.length > 0;
    const conectado = erpClient();
    if (precisaErp && !conectado) throw new Error(SEM_CONEXAO);
    const client = {
      query: <T,>(sql: string, params: Record<string, unknown>) => {
        if (!conectado) throw new Error(SEM_CONEXAO);
        return conectado.query<T>(sql, params);
      },
    };

    if (deVendas.length > 0) {
      for (const r of await client.query<LinhaDesempenho>(desempenhoSql("").sql, datas)) {
        const d = de(Number(r.codigoColaborador));
        for (const i of deVendas) d.indicadores[i] = INDICADORES_DE_VENDAS[i]?.(r);
      }
    }
    for (const tipo of tiposLista) {
      if (!tipo.lista) continue;
      const { sql, params } = listaSql(tipo.lista);
      const porColaborador = new Map<number, number>();
      // Em unidades, a quantidade vendida; em R$, o valor líquido em centavos, como os demais Indicadores em R$.
      const realizado = (r: LinhaLista) => (tipo.lista?.unidade === "reais" ? Math.round((Number(r.valor) || 0) * 100) : Number(r.quantidade) || 0);
      for (const r of await client.query<LinhaLista>(sql, { ...datas, ...params })) porColaborador.set(Number(r.codigoColaborador), realizado(r));
      listas.set(tipo.id, porColaborador);
    }
    if (indicadores.has("pre-vencidos")) {
      // O vendido de Pré-vencido é o que as Baixas do Período creditam ao Colaborador, em todas as Filiais.
      for (const b of await baixasDoPeriodo(baixasDeps, periodo)) {
        const d = de(b.venda.codigoColaborador);
        d.indicadores["pre-vencidos"] = (d.indicadores["pre-vencidos"] ?? 0) + b.quantidade;
      }
    }
    if (indicadores.has("avaliacoes")) {
      for (const a of await avaliacoes.listar({ periodoId: periodo.id })) {
        const doTipo = descontos.get(a.tipoAvaliacaoId) ?? new Map<number, number>();
        descontos.set(a.tipoAvaliacaoId, doTipo.set(a.codigoColaborador, (doTipo.get(a.codigoColaborador) ?? 0) + a.valorCentavos));
      }
    }
    if (indicadores.has("pontualidade") && pontualidade) {
      for (const p of await pontualidade.listar({ periodoId: periodo.id })) {
        const d = de(p.codigoColaborador);
        d.indicadores.pontualidade = (d.indicadores.pontualidade ?? 0) + 1;
      }
    }
    return { dados, listas, descontos };
  }

  /**
   * Comissão e Incentivo de vendas de cada Colaborador no Período, no ERP de agora, somados em todas as Filiais. Sem ERP
   * configurado, nenhum; lança se o ERP falhar.
   */
  async function comissoesDoPeriodo(periodo: PeriodoResumo): Promise<ComissoesPorColaborador> {
    const client = erpClient();
    if (!client) return {};
    const datas = { dataInicio: `${periodo.startDate} 00:00:00`, dataFim: `${periodo.endDate} 23:59:59` };
    const comissoes: ComissoesPorColaborador = {};
    for (const r of await client.query<LinhaComissao>(comissoesSql(), datas)) {
      const codigo = Number(r.codigoColaborador);
      if (!Number.isInteger(codigo)) continue;
      comissoes[String(codigo)] = { nome: String(r.nomeColaborador ?? "").trim(), comissaoCentavos: centavos(r.comissao), incentivoCentavos: centavos(r.incentivo) };
    }
    return comissoes;
  }

  /** Apuração ao vivo das Metas do Período, com os Tipos de Meta de agora. Lança se o ERP falhar. */
  async function apurar(periodo: PeriodoResumo): Promise<ApuracaoPeriodo> {
    // Na Apuração do fechamento o Período ainda está aberto: só os Tipos ativos contam.
    const doPeriodo = metasVisiveis(await metas.listar([periodo.id]), await tipos.listar(), { status: "open" });
    const indicadores = new Set<IndicadorId>(doPeriodo.flatMap(({ tipo }) => (tipo.regra.tipo === "percentual" ? [tipo.indicador, tipo.regra.indicadorBase] : [tipo.indicador])));
    const tiposLista = doPeriodo.flatMap(({ tipo }) => (temLista(tipo.indicador) ? [tipo] : []));
    const { dados, listas, descontos } = await dadosDoPeriodo(periodo, indicadores, tiposLista);
    const usaFerias = Boolean(ferias && doPeriodo.some(({ tipo }) => (tipo.emFerias ?? "nenhum") !== "nenhum" && !tipo.semAlvo));
    const feriasPorColaborador = new Map<number, Ferias[]>();
    if (usaFerias && ferias) {
      for (const f of await ferias.listar()) {
        const lista = feriasPorColaborador.get(f.codigoColaborador) ?? [];
        lista.push(f);
        feriasPorColaborador.set(f.codigoColaborador, lista);
      }
    }
    const diasPeriodo = diasInclusivos(periodo.startDate, periodo.endDate);
    // Quem ficou inativo no ERP sai da Apuração (e do fechamento); sem ERP configurado, não há como saber, então fica.
    const ativos = await montagem.ativosDoErp();
    const ativo = ativos ? new Set(ativos.map((a) => a.codigoColaborador)) : null;
    const vazio: DadosColaborador = { indicadores: {}, descontosCentavos: 0 };
    /** Cada Meta de Avaliações desconta só as do seu Tipo de Avaliação. O vendido da Lista entra como o Realizado comum do Indicador Lista de Produtos daquele Tipo de Meta. */
    const dadosDe = (tipo: TipoMeta, codigo: number): DadosColaborador => {
      const d = dados.get(codigo) ?? vazio;
      if (tipo.tipoAvaliacaoId) return { ...d, descontosCentavos: descontos.get(tipo.tipoAvaliacaoId)?.get(codigo) ?? 0 };
      return temLista(tipo.indicador) ? { ...d, indicadores: { ...d.indicadores, "lista-produtos": listas.get(tipo.id)?.get(codigo) ?? 0 } } : d;
    };
    const feriasDe = (codigo: number) => ({ dias: diasFeriasNoPeriodo(feriasPorColaborador.get(codigo) ?? [], periodo.startDate, periodo.endDate), diasPeriodo });
    const apuradas: MetaApurada[] = ordenarMetas(
      doPeriodo.map(({ meta, tipo }) => ({ ...meta, tipo })),
    ).map((m) => ({
      metaId: m.id,
      tipo: {
        id: m.tipo.id,
        nome: m.tipo.nome,
        indicador: m.tipo.indicador,
        exibicao: m.tipo.exibicao,
        mostrarPremio: m.tipo.mostrarPremio,
        semAlvo: m.tipo.semAlvo,
        lista: m.tipo.lista,
        premio: descreverPremio(m.tipo),
        ...(m.tipo.tipoAvaliacaoId ? { tipoAvaliacaoId: m.tipo.tipoAvaliacaoId } : {}),
        ...(m.tipo.regra.tipo === "descritivo" ? { descritivo: true } : {}),
      },
      participantes: m.participantes
        .filter((p) => !ativo || ativo.has(p.codigoColaborador))
        .map((p) => apurarParticipante(m.tipo, p, dadosDe(m.tipo, p.codigoColaborador), feriasDe(p.codigoColaborador))),
    }));
    // A Comissão de quem ficou inativo no ERP também sai, como as Metas dele.
    const comissoes = Object.fromEntries(Object.entries(await comissoesDoPeriodo(periodo)).filter(([codigo]) => !ativo || ativo.has(Number(codigo))));
    return { periodoId: periodo.id, metas: apuradas, comissoes, apuradoEm: new Date().toISOString() };
  }

  const periodoDoEvento = async (payload: object) => (await periods.list()).find((p) => p.id === periodoDoPayload(payload));

  /** Grava a Apuração de um Período fechado e registra no Audit Log: é o que fica valendo para os Prêmios. */
  async function congelar(apuracao: ApuracaoPeriodo, periodo: PeriodoResumo, origem: AtributosCongelamento["origem"], actor: { id: string; name: string }) {
    await apuracoes.gravar(apuracao);
    const participacoes = apuracao.metas.flatMap((m) => m.participantes);
    const attributes: AtributosCongelamento = {
      periodo: periodo.name,
      origem,
      metas: apuracao.metas.length,
      participantes: participacoes.length,
      premioCentavos: participacoes.reduce((acc, p) => acc + p.premioCentavos, 0),
    };
    await audit.record({ plugin: APURACAO_PLUGIN, action: APURACAO_ACTIONS.congelar, actor, target: { type: APURACAO_TARGET, id: periodo.id }, attributes });
  }

  /**
   * ADR 0007: a Apuração é feita no `before` do fechamento, que só lê (ERP e stores) e recusa o fechamento se o ERP
   * falhar (fail-closed: um Período fechado nunca fica sem Apuração por falha do ERP). O `after` só grava o que o
   * `before` apurou. Limitada: um fechamento recusado depois do `before` (ex.: conflito de versão) deixa a entrada,
   * que o próximo fechamento do mesmo Período substitui.
   */
  const apuradasNoFechamento = pendentesDoFechamento<ApuracaoPeriodo>();
  events.before(
    "closing_period.close",
    async (ctx) => {
      const periodo = await periodoDoEvento(ctx.payload);
      if (!periodo) return;
      try {
        const apuracao = await apurar({ ...periodo, status: "closed" });
        apuradasNoFechamento.guardar(periodo.id, apuracao);
      } catch {
        ctx.cancel(FECHAMENTO_SEM_APURACAO);
      }
    },
    { timeoutMs: TEMPO_APURACAO_MS, module: "inovafarma" },
  );
  events.after(
    "closing_period.close",
    async (payload) => {
      const periodo = await periodoDoEvento(payload);
      const apuracao = periodo && apuradasNoFechamento.retirar(periodo.id);
      if (!periodo || !apuracao) return;
      await congelar(apuracao, periodo, "fechamento", await atorDoEvento(users, payload));
    },
    { module: "inovafarma" },
  );
  events.after(
    "closing_period.reopen",
    async (payload) => {
      const periodo = await periodoDoEvento(payload);
      if (!periodo || !(await apuracoes.apuracao(periodo.id))) return;
      await apuracoes.descartar(periodo.id);
      await audit.record({
        plugin: APURACAO_PLUGIN,
        action: APURACAO_ACTIONS.descartar,
        actor: await atorDoEvento(users, payload),
        target: { type: APURACAO_TARGET, id: periodo.id },
        attributes: { periodo: periodo.name },
      });
    },
    { module: "inovafarma" },
  );

  /**
   * Apuração do Período: a gravada se ele está fechado, senão ao vivo. Um Período fechado sem Apuração gravada (fechado
   * antes das Metas existirem, ou a gravação no `after` falhou) é apurado com o ERP de agora e gravado na primeira
   * consulta, com entrada no Audit Log em nome de quem consultou: assim a diferença para o fechamento fica visível.
   */
  async function apuracaoDe(periodo: PeriodoResumo, ator: { id: string; name: string }): Promise<{ apuracao: ApuracaoPeriodo; congelada: boolean }> {
    if (periodo.status === "open") {
      // Igual ao Montar Metas: a cópia automática no primeiro acesso ao Período.
      if (!(await montagem.preparar(ator, periodo, await periods.list()))) throw new Error(erpClient() ? ERP_INDISPONIVEL : SEM_CONEXAO);
      return { apuracao: await apurar(periodo), congelada: false };
    }
    const gravada = await apuracoes.apuracao(periodo.id);
    if (gravada) return { apuracao: gravada, congelada: true };
    const apuracao = await apurar(periodo);
    await congelar(apuracao, periodo, "consulta", ator);
    return { apuracao, congelada: true };
  }

  /** Nome atual do Tipo de Avaliação de uma Meta de Avaliações, para o atalho que as mostra. */
  const nomesDosTiposDeAvaliacao = async () => {
    const nomes = new Map((await tiposAvaliacao.listar()).map((t) => [t.id, t.nome]));
    return ({ tipoAvaliacaoId }: { tipoAvaliacaoId?: string }) => {
      const nome = tipoAvaliacaoId && nomes.get(tipoAvaliacaoId);
      return nome ? { tipoAvaliacao: nome } : {};
    };
  };

  /** O Período imediatamente anterior pela data: o que termina por último antes do início deste. */
  const periodoAnterior = async (periodo: PeriodoResumo) =>
    (await periods.list())
      .filter((p) => p.endDate < periodo.startDate)
      .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];

  /** Apuração do Período anterior, por Tipo de Meta; sem Período anterior ou com o ERP fora, vazia. */
  async function apuracaoAnterior(periodo: PeriodoResumo, quem: { id: string; name: string }) {
    const anterior = await periodoAnterior(periodo);
    if (!anterior) return { periodo: null, metas: [] as MetaApurada[] };
    try {
      return { periodo: { id: anterior.id, name: anterior.name }, metas: (await apuracaoDe(anterior, quem)).apuracao.metas };
    } catch {
      return { periodo: { id: anterior.id, name: anterior.name }, metas: [] as MetaApurada[] };
    }
  }

  // Montar Metas (Tabela): o Alvo e o Realizado de cada Participante no Período anterior, na mesma Meta (Tipo de Meta).
  routes.get("/metas/anterior", auth, async (c: AuthContext) => {
    if (!permissions.has(c.get("user")?.permissions, manageRef.key)) return c.json({ error: manageRef.deniedMessage }, 403);
    const periodo = (await periods.list()).find((p) => p.id === c.req.query("periodoId"));
    if (!periodo) return c.json({ error: PERIODO_NAO_ENCONTRADO }, 404);
    const anterior = await apuracaoAnterior(periodo, ator(c));
    return c.json({
      periodo: anterior.periodo,
      metas: anterior.metas.map(({ tipo, participantes }) => ({
        tipoId: tipo.id,
        participantes: participantes.map(({ codigoColaborador, alvo, realizado, atingimento, atingida, resultado }) => ({
          codigoColaborador,
          alvo,
          realizado,
          atingimento: atingimento !== null && Number.isFinite(atingimento) ? atingimento : null,
          atingida,
          resultado,
        })),
      })),
    });
  });

  routes.get("/metas/acompanhamento", auth, async (c: AuthContext) => {
    const consulta = ConsultaAcompanhamento.safeParse({ visualizacao: c.req.query("visualizacao"), codigoEmpresa: c.req.query("codigoEmpresa") || undefined });
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const acesso = await visualizacoesDasMetas(c.get("user"), permissions.has, vinculos);
    if (!acesso.geral && !acesso.lojas) return c.json({ error: geralRef.deniedMessage }, 403);
    const visualizacao = consulta.data.visualizacao ?? (acesso.geral ? "geral" : "loja");
    if (visualizacao === "geral" && !acesso.geral) return c.json({ error: geralRef.deniedMessage }, 403);
    const loja = consulta.data.codigoEmpresa ?? null;
    // Geral sem Filial: todos. Filial sem Filial escolhida: as Filiais do Vínculo do Usuário.
    let lojasDoVinculo: number[] | null = null;
    if (visualizacao === "loja") {
      if (!acesso.lojas) return c.json({ error: lojaRef.deniedMessage }, 403);
      if (loja !== null && !acesso.lojas.includes(loja)) return c.json({ error: LOJA_FORA }, 403);
      lojasDoVinculo = acesso.lojas;
    }
    const filtro = loja !== null ? [loja] : lojasDoVinculo;

    const periodo = (await periods.list()).find((p) => p.id === c.req.query("periodoId"));
    if (!periodo) return c.json({ error: PERIODO_NAO_ENCONTRADO }, 404);

    let resultado: Awaited<ReturnType<typeof apuracaoDe>>;
    try {
      resultado = await apuracaoDe(periodo, ator(c));
    } catch (err: unknown) {
      return c.json(erroDoErp(err), 503);
    }
    // A Filial só escolhe quem aparece: as confirmadas no Vínculo de cada Colaborador.
    const lojas = new Map((await vinculos.list()).filter((v) => !vinculoDesfeito(v)).map((v) => [v.codigoColaborador, v.lojas]));
    // O mesmo Participante na mesma Meta (Tipo de Meta) do Período anterior, para comparar na Tabela.
    const anterior = await apuracaoAnterior(periodo, ator(c));
    const antes = new Map(anterior.metas.map((m) => [m.tipo.id, new Map(m.participantes.map((p) => [p.codigoColaborador, p]))]));
    const resumoAnterior = (tipoId: string, codigo: number) => {
      const p = antes.get(tipoId)?.get(codigo);
      return p
        ? {
            alvo: p.alvo,
            realizado: p.realizado,
            atingimento: p.atingimento !== null && Number.isFinite(p.atingimento) ? p.atingimento : null,
            atingida: p.atingida,
            premioCentavos: p.premioCentavos,
            ...(p.premioDescricao ? { premioDescricao: p.premioDescricao } : {}),
          }
        : undefined;
    };
    const tipoAvaliacaoDe = await nomesDosTiposDeAvaliacao();
    const linhas = resultado.apuracao.metas
      .flatMap(({ metaId, tipo, participantes }) =>
        participantes.map((p) => {
          const a = resumoAnterior(tipo.id, p.codigoColaborador);
          return { metaId, tipo: { ...tipo, ...tipoAvaliacaoDe(tipo) }, ...p, lojas: lojas.get(p.codigoColaborador) ?? [], ...(a ? { anterior: a } : {}) };
        }),
      )
      .filter((l) => filtro === null || l.lojas.some((codigo) => filtro.includes(codigo)));
    const daLoja = (comissoes: ComissoesPorColaborador) =>
      Object.fromEntries(Object.entries(comissoes).filter(([codigo]) => filtro === null || (lojas.get(Number(codigo)) ?? []).some((l) => filtro.includes(l))));
    // Período fechado: a Comissão gravada vale; a de agora no ERP vai junto, para comparar. Com o ERP fora, só a gravada.
    let atuais: ComissoesPorColaborador | null = null;
    if (resultado.congelada) {
      try {
        atuais = await comissoesDoPeriodo(periodo);
      } catch {
        atuais = null;
      }
    }
    const totais = totaisPorColaborador(linhas, daLoja(resultado.apuracao.comissoes ?? {})).map((t) => {
      const agora = atuais ? (atuais[String(t.codigoColaborador)] ?? { comissaoCentavos: 0, incentivoCentavos: 0 }) : null;
      return agora ? { ...t, atual: { comissaoCentavos: agora.comissaoCentavos, incentivoCentavos: agora.incentivoCentavos } } : t;
    });
    return c.json({ periodo, congelada: resultado.congelada, apuradoEm: resultado.apuracao.apuradoEm, periodoAnterior: anterior.periodo, linhas, totais });
  })
  // Minhas Metas: só as Participações do Colaborador vinculado, cortadas pela Exibição no servidor.
  routes.get("/metas/minhas", auth, async (c: AuthContext) => {
    const codigo = await colaboradorDasMinhasMetas(c.get("user"), permissions.has, vinculos);
    if (codigo === null) return c.json({ error: individualRef.deniedMessage }, 403);
    const periodo = (await periods.list()).find((p) => p.id === c.req.query("periodoId"));
    if (!periodo) return c.json({ error: PERIODO_NAO_ENCONTRADO }, 404);
    let resultado: Awaited<ReturnType<typeof apuracaoDe>>;
    try {
      resultado = await apuracaoDe(periodo, ator(c));
    } catch (err: unknown) {
      return c.json(erroDoErp(err), 503);
    }
    // O Período anterior, na mesma Meta (Tipo de Meta), cortado pela mesma Exibição.
    const anterior = await apuracaoAnterior(periodo, ator(c));
    const aberto = resultado.congelada ? undefined : { periodo, hoje: horaDoErp(new Date().toISOString()).slice(0, 10) };
    const tipoAvaliacaoDe = await nomesDosTiposDeAvaliacao();
    const minhas = resultado.apuracao.metas.flatMap(({ metaId, tipo, participantes }) => {
      const meu = participantes.find((p) => p.codigoColaborador === codigo);
      if (!meu) return [];
      const antes = anterior.metas.find((m) => m.tipo.id === tipo.id);
      const meuAntes = antes?.participantes.find((p) => p.codigoColaborador === codigo);
      const cortado = meuAntes && antes ? minhaMeta(antes.metaId, tipo, meuAntes) : undefined;
      const minha = { ...minhaMeta(metaId, tipo, meu, aberto), indicador: tipo.indicador, ...(tipo.tipoAvaliacaoId ? { tipoAvaliacaoId: tipo.tipoAvaliacaoId, ...tipoAvaliacaoDe(tipo) } : {}), ...(cortado ? { anterior: { alvo: cortado.alvo, realizado: cortado.realizado, atingida: cortado.atingida } } : {}) };
      return [{ minha, indicador: tipo.indicador }];
    });
    // Quem tem Meta de Pré-vencidos vê as Baixas que formam o Realizado: venda, produto e quantidade.
    let baixas: MinhaBaixa[] = [];
    if (minhas.some((m) => m.indicador === "pre-vencidos")) {
      try {
        baixas = (await baixasDoPeriodo(baixasDeps, periodo))
          .filter((b) => b.venda.codigoColaborador === codigo)
          .sort((a, b) => a.venda.data.localeCompare(b.venda.data) || a.venda.vendaId - b.venda.vendaId)
          .map((b) => {
            const { correcao, ...baixa } = baixaPublica(b);
            return { ...baixa, ...(correcao ? { correcao: { quantidade: correcao.quantidade, motivo: correcao.motivo } } : {}) };
          });
      } catch (err: unknown) {
        return c.json(erroDoErp(err), 503);
      }
    }
    return c.json({ periodo, congelada: resultado.congelada, periodoAnterior: anterior.periodo, metas: minhas.map((m) => m.minha), baixas });
  });
}
