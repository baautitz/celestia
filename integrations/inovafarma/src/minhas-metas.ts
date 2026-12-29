import { diferenca, type ResultadoParticipante } from "./apuracao.js";
import type { TipoApuracao } from "./apuracao-store.js";
import type { BaixaPublica } from "./baixas-do-periodo.js";
import { formatarValor } from "./indicadores.js";
import { projetar, type PeriodoDaProjecao } from "./projecao.js";
import { descreverEntrada, indicadorDoTipo, ordenarEntradas, type Exibicao } from "./tipos-meta.js";

/** Uma Meta como o Participante a vê em Minhas Metas: só o que a Exibição e o Tipo de Meta liberam. */
export interface MinhaMeta {
  metaId: string;
  nome: string;
  exibicao: Exibicao;
  /** null no Tipo sem Alvo, que nunca é Atingida nem Não atingida. */
  atingida: boolean | null;
  /** Progresso: Realizado, Alvo (se definido) e quanto falta (se falta), na unidade do Indicador. */
  realizado?: string;
  alvo?: string;
  falta?: string;
  /** Progresso, com o Período aberto: onde o Colaborador termina no ritmo atual, se atinge o Alvo e a dica. */
  projecao?: { valor: string; atinge: boolean | null; dica: string };
  /** Na Lista de Produtos: o que conta, por tipo e depois por nome (ex.: "Grupo Vitaminas", "Laboratório EMS"). */
  lista?: string[];
  /** Só se o Tipo mostra o Prêmio; na Exibição Atingida / Não atingida, só com a Meta atingida. */
  premioCentavos?: number;
  /** Descrição do Prêmio não monetário quando ganho e visível ao Colaborador. */
  premioDescricao?: string;
  /** Indicador do Tipo de Meta: na Meta de Avaliações, a tela oferece o atalho para ler as Avaliações. */
  indicador?: string;
  /** Na Meta de Avaliações, o Tipo de Avaliação que ela desconta: o atalho mostra só essas. */
  tipoAvaliacaoId?: string;
  /** Nome do Tipo de Avaliação. */
  tipoAvaliacao?: string;
  /** A mesma Meta (Tipo de Meta) no Período anterior, cortada pela mesma Exibição. */
  anterior?: Pick<MinhaMeta, "alvo" | "realizado" | "atingida">;
}

/** Uma Baixa de Pré-vencido do Colaborador em Minhas Metas. Nunca o código do produto no ERP. */
export type MinhaBaixa = Omit<BaixaPublica, "correcao"> & {
  /** Correção de Baixa feita pelo gestor nesta venda, com o motivo. */
  correcao?: Pick<NonNullable<BaixaPublica["correcao"]>, "quantidade" | "motivo">;
};

/** Corta do resultado do Participante o que o gestor não liberou: o servidor nunca envia o resto. */
export function minhaMeta(metaId: string, tipo: TipoApuracao, r: ResultadoParticipante, aberto?: { periodo: PeriodoDaProjecao; hoje: string }): MinhaMeta {
  const meta: MinhaMeta = { metaId, nome: tipo.nome, exibicao: tipo.exibicao, atingida: r.atingida };
  const indicador = indicadorDoTipo(tipo);
  // Na Meta de Avaliações o Saldo e o valor inicial são o próprio Prêmio: só aparecem se o Tipo mostra o Prêmio.
  const escondePremio = tipo.indicador === "avaliacoes" && !tipo.mostrarPremio;
  if (tipo.exibicao === "progresso" && !escondePremio) {
    meta.realizado = formatarValor(indicador, r.realizado);
    if (r.alvo !== null) {
      meta.alvo = formatarValor(indicador, r.alvo);
      // Na Meta de Avaliações o Saldo só desce: não há "quanto falta".
      const falta = indicador.direcao === "menor" ? r.realizado - r.alvo : r.alvo - r.realizado;
      if (falta > 0 && tipo.indicador !== "avaliacoes") meta.falta = diferenca(indicador, falta);
    }
    const p = aberto && projetar(indicador, r.realizado, r.alvo, aberto.periodo, aberto.hoje);
    if (p) meta.projecao = { valor: formatarValor(indicador, p.valor), atinge: p.atinge, dica: p.dica };
  }
  if (tipo.lista) meta.lista = ordenarEntradas(tipo.lista.entradas).map(descreverEntrada);
  if (tipo.mostrarPremio && (tipo.exibicao !== "atingida" || r.atingida === true)) {
    if (r.premioDescricao) meta.premioDescricao = r.premioDescricao;
    else if (!tipo.descritivo) meta.premioCentavos = r.premioCentavos;
  }
  return meta;
}
