import { atingimento as calcularAtingimento, comUnidade, formatarValor, reais, type Indicador, type IndicadorId } from "./indicadores.js";
import type { ComissoesPorColaborador } from "./apuracao-store.js";
import type { ParticipanteMeta } from "./metas-store.js";
import { alvoComFerias } from "./ferias.js";
import { faixasPorValor, indicadorDoTipo, reduzAlvoEmFerias, reduzPremioEmFerias, type DadosTipoMeta, type RegraPremio } from "./tipos-meta.js";

/** O que o Período tem de um Colaborador, somado em todas as Filiais. */
export interface DadosColaborador {
  /** Realizado de cada Indicador de vendas, na unidade do Indicador (R$ em centavos); a Lista de Produtos é a do Tipo de Meta apurado. */
  indicadores: Partial<Record<IndicadorId, number>>;
  /** Descontos das Avaliações do Período, de qualquer Filial, do Tipo de Avaliação da Meta. */
  descontosCentavos: number;
}

export interface ResultadoParticipante {
  codigoColaborador: number;
  nome: string;
  /** Alvo na unidade do Indicador (o valor inicial nas Avaliações); null sem Alvo ou pendente. */
  alvo: number | null;
  /** Na unidade do Indicador (o Saldo nas Avaliações). */
  realizado: number;
  /** % Atingido; null sem Alvo ou com o Alvo pendente. */
  atingimento: number | null;
  /** null no Tipo sem Alvo, que nunca é Atingida nem Não atingida. */
  atingida: boolean | null;
  premioCentavos: number;
  /** Descrição do Prêmio não monetário quando ganho (regra descritivo e Meta atingida). */
  premioDescricao?: string;
  /** Resultado na unidade do Indicador e em palavras, como o gestor vê. */
  resultado: string;
}

type TipoApurado = Pick<DadosTipoMeta, "indicador" | "semAlvo" | "regra" | "emFerias"> & { lista?: DadosTipoMeta["lista"] };

const nomeCurto = (indicador: Indicador) => indicador.nome.replace(/ %$/, "");
/** Dias de Férias do Colaborador dentro do Período e o total de dias do Período. */
export interface FeriasNoPeriodo {
  dias: number;
  diasPeriodo: number;
}

/** Diferença entre dois valores do Indicador: em pontos percentuais quando o Indicador é %. */
export const diferenca = (indicador: Indicador, valor: number) =>
  indicador.unidade === "percentual" ? `${formatarValor({ ...indicador, unidade: "quantidade" }, valor)} p.p.` : formatarValor(indicador, valor);

function premio(regra: RegraPremio, atingimento: number | null, atingida: boolean | null, realizado: number, dados: DadosColaborador): number {
  const pct = atingimento ?? 0;
  switch (regra.tipo) {
    case "fixo":
      return atingida ? regra.valorCentavos : 0;
    case "proporcional":
      if (regra.gatilho !== null && pct < regra.gatilho) return 0;
      return Math.round((regra.valorCentavos * Math.min(pct, regra.teto ?? Infinity)) / 100);
    case "faixas":
      return regra.faixas.filter((f) => pct >= f.atingimento).reduce((maior, f) => (f.atingimento > maior.atingimento ? f : maior), { atingimento: -1, valorCentavos: 0 }).valorCentavos;
    case "faixasPercentuais": {
      const faixa = regra.faixas.filter((f) => pct >= f.atingimento).reduce<{ atingimento: number; percentual: number } | null>((maior, f) => (!maior || f.atingimento > maior.atingimento ? f : maior), null);
      return faixa ? Math.round((regra.valorCentavos * faixa.percentual) / 100) : 0;
    }
    case "percentual":
      if (regra.soSeAtingir && !atingida) return 0;
      return Math.round(((dados.indicadores[regra.indicadorBase] ?? 0) * regra.percentual) / 100);
    case "descritivo":
      return 0;
    case "saldo":
      return Math.round(realizado);
  }
}

/** O Prêmio próprio do Participante vale enquanto for do mesmo tipo de regra (e "Faixa por") do Tipo de Meta; null se vale o do Tipo. */
export const premioProprio = (regra: RegraPremio, { premio }: Pick<ParticipanteMeta, "premio">): RegraPremio | null =>
  premio && premio.tipo === regra.tipo && faixasPorValor(premio) === faixasPorValor(regra) ? premio : null;
export const regraDoParticipante = (regra: RegraPremio, participante: Pick<ParticipanteMeta, "premio">): RegraPremio => premioProprio(regra, participante) ?? regra;

/** A regra com os pontos das Faixas pelo valor do Indicador reduzidos pelas Férias; as demais não mudam. */
function regraComFerias(regra: RegraPremio, indicador: Indicador, { dias, diasPeriodo }: FeriasNoPeriodo): RegraPremio {
  if (!faixasPorValor(regra)) return regra;
  const ponto = <F extends { atingimento: number }>(f: F): F => ({ ...f, atingimento: alvoComFerias(f.atingimento, indicador, dias, diasPeriodo) });
  if (regra.tipo === "faixas") return { ...regra, faixas: regra.faixas.map(ponto) };
  return regra.tipo === "faixasPercentuais" ? { ...regra, faixas: regra.faixas.map(ponto) } : regra;
}

/** O Alvo das Faixas pelo valor do Indicador: a Faixa mais fácil, a primeira que paga. */
function alvoDasFaixas(regra: RegraPremio, indicador: Indicador): number | null {
  if (regra.tipo !== "faixas" && regra.tipo !== "faixasPercentuais") return null;
  const pontos = regra.faixas.map((f) => f.atingimento);
  return indicador.direcao === "menor" ? Math.max(...pontos) : Math.min(...pontos);
}

/** Prêmio das Faixas pelo valor do Indicador: só a melhor Faixa alcançada paga. */
function premioDasFaixas(regra: RegraPremio, indicador: Indicador, realizado: number): number {
  if (regra.tipo !== "faixas" && regra.tipo !== "faixasPercentuais") return 0;
  const menor = indicador.direcao === "menor";
  const pagas =
    regra.tipo === "faixas"
      ? regra.faixas.map((f) => ({ ponto: f.atingimento, paga: f.valorCentavos }))
      : regra.faixas.map((f) => ({ ponto: f.atingimento, paga: Math.round((regra.valorCentavos * f.percentual) / 100) }));
  const alcancadas = pagas.filter((f) => (menor ? realizado <= f.ponto : realizado >= f.ponto)).sort((a, b) => (menor ? a.ponto - b.ponto : b.ponto - a.ponto));
  return alcancadas[0]?.paga ?? 0;
}

/** Realizado, % Atingido e Prêmio de um Participante numa Meta, já com o ajuste das Férias, e o resultado em palavras. */
export function apurarParticipante(tipo: TipoApurado, participante: ParticipanteMeta, dados: DadosColaborador, ferias?: FeriasNoPeriodo): ResultadoParticipante {
  const indicador = indicadorDoTipo(tipo);
  const { codigoColaborador, nome } = participante;
  const deFerias = ferias && ferias.dias > 0 && ferias.diasPeriodo > 0 ? ferias : undefined;
  // Na Meta de Avaliações o Prêmio é o Saldo: reduzir o Prêmio é começar com um valor inicial menor.
  const reduzAlvo = reduzAlvoEmFerias(tipo.emFerias) || (reduzPremioEmFerias(tipo.emFerias) && tipo.indicador === "avaliacoes");
  const regraPropria = regraDoParticipante(tipo.regra, participante);
  const regraEfetiva = deFerias && reduzAlvo ? regraComFerias(regraPropria, indicador, deFerias) : regraPropria;
  const porValor = faixasPorValor(regraEfetiva);
  const alvoCheio = tipo.semAlvo || porValor ? null : participante.alvo;
  const alvo = porValor ? alvoDasFaixas(regraEfetiva, indicador) : alvoCheio !== null && deFerias && reduzAlvo ? alvoComFerias(alvoCheio, indicador, deFerias.dias, deFerias.diasPeriodo) : alvoCheio;
  let realizado: number;
  let resultado: string;
  let atingimento: number | null = null;

  if (tipo.indicador === "avaliacoes") {
    const inicial = alvo ?? 0;
    realizado = Math.max(0, inicial - dados.descontosCentavos);
    atingimento = alvo === null ? null : inicial > 0 ? (realizado / inicial) * 100 : 0;
    resultado = alvo === null ? "Valor inicial pendente" : `Saldo ${reais(realizado)} de ${reais(inicial)} · descontos ${reais(dados.descontosCentavos)}`;
  } else {
    const doErp = dados.indicadores[tipo.indicador];
    realizado = doErp ?? 0;
    const atual = `${nomeCurto(indicador)} ${comUnidade(indicador, realizado)}`;
    if (tipo.semAlvo) resultado = `${nomeCurto(indicador)} ${formatarValor(indicador, realizado)}`;
    else if (alvo === null) resultado = `${atual} · Alvo pendente`;
    else if (indicador.direcao === "menor" && ((doErp === undefined && indicador.id !== "pontualidade") || (realizado <= 0 && !indicador.zeroEhResultado))) {
      // Sem vendas não há CMV nem Desconto: não é o melhor resultado possível, a Meta não é Atingida.
      atingimento = 0;
      resultado = `${nomeCurto(indicador)} sem vendas · Meta: até ${formatarValor(indicador, alvo)}`;
    } else {
      atingimento = calcularAtingimento(indicador, realizado, alvo);
      const folga = Math.abs(realizado - alvo);
      resultado =
        indicador.direcao === "menor"
          ? `${nomeCurto(indicador)} ${formatarValor(indicador, realizado)} · Meta: até ${formatarValor(indicador, alvo)} · ${realizado <= alvo ? `✓ ${diferenca(indicador, folga)} abaixo` : `✗ ${diferenca(indicador, folga)} acima`}`
          : `${nomeCurto(indicador)} ${formatarValor(indicador, realizado)} de ${comUnidade(indicador, alvo)} · ${realizado >= alvo ? (folga > 0 ? `✓ ${diferenca(indicador, folga)} acima` : "✓ atingida") : `faltam ${diferenca(indicador, folga)}`}`;
    }
  }

  const atingida = tipo.semAlvo ? null : tipo.indicador === "avaliacoes" ? realizado > 0 : atingimento !== null && atingimento >= 100;
  // Nas Faixas pelo valor do Indicador, sem alcançar a primeira (ou sem vendas) não há Prêmio.
  const cheio = porValor ? (atingida ? premioDasFaixas(regraEfetiva, indicador, realizado) : 0) : premio(regraEfetiva, atingimento, atingida, realizado, dados);
  const reduzPremio = deFerias && reduzPremioEmFerias(tipo.emFerias) && tipo.indicador !== "avaliacoes";
  const premioCentavos = reduzPremio ? Math.round((cheio * Math.max(0, deFerias.diasPeriodo - deFerias.dias)) / deFerias.diasPeriodo) : cheio;
  const premioDescricao = regraEfetiva.tipo === "descritivo" && atingida === true ? regraEfetiva.descricao : undefined;
  return {
    codigoColaborador,
    nome,
    alvo,
    realizado,
    atingimento,
    atingida,
    premioCentavos,
    ...(premioDescricao ? { premioDescricao } : {}),
    resultado,
  };
}

export interface TotalPorColaborador {
  codigoColaborador: number;
  nome: string;
  /** Prêmios das Metas, mais a Comissão e o Incentivo de vendas. */
  premioCentavos: number;
  /** Prêmios descritivos ganhos pelo Colaborador no Período (omitido se não houver). */
  premiosDescritivos?: string[];
  /** Comissão de vendas do ERP no Período. */
  comissaoCentavos: number;
  /** Incentivo de vendas do ERP no Período. */
  incentivoCentavos: number;
}

/**
 * Total de Prêmios de cada Colaborador no Período: os Prêmios das Metas mais a Comissão e o Incentivo de vendas do ERP.
 * Quem tem Comissão ou Incentivo sem Meta entra também. Na ordem em que aparece pela primeira vez (Metas, depois
 * Comissões).
 */
export function totaisPorColaborador(
  linhas: Pick<ResultadoParticipante, "codigoColaborador" | "nome" | "premioCentavos" | "premioDescricao">[],
  comissoes: ComissoesPorColaborador = {},
): TotalPorColaborador[] {
  const totais = new Map<number, TotalPorColaborador>();
  const de = (codigo: number, nome: string) => {
    const t = totais.get(codigo) ?? { codigoColaborador: codigo, nome, premioCentavos: 0, comissaoCentavos: 0, incentivoCentavos: 0 };
    totais.set(codigo, t);
    return t;
  };
  for (const l of linhas) {
    const t = de(l.codigoColaborador, l.nome);
    t.premioCentavos += l.premioCentavos;
    if (l.premioDescricao) {
      t.premiosDescritivos ??= [];
      t.premiosDescritivos.push(l.premioDescricao);
    }
  }
  for (const [codigo, c] of Object.entries(comissoes)) {
    if (c.comissaoCentavos === 0 && c.incentivoCentavos === 0) continue;
    const t = de(Number(codigo), c.nome);
    t.comissaoCentavos += c.comissaoCentavos;
    t.incentivoCentavos += c.incentivoCentavos;
    t.premioCentavos += c.comissaoCentavos + c.incentivoCentavos;
  }
  return [...totais.values()];
}
