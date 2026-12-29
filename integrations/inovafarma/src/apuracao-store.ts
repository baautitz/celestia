import type { ResultadoParticipante } from "./apuracao.js";
import type { TipoMeta } from "./tipos-meta.js";

/**
 * O Tipo de Meta como estava na Apuração: alterá-lo depois não muda um Período fechado (ADR 0007). A Lista de Produtos
 * vai junto (unidade e entradas); ausente nas Apurações gravadas antes de a Lista ir para o Tipo de Meta.
 */
export type TipoApuracao = Pick<TipoMeta, "id" | "nome" | "indicador" | "exibicao" | "mostrarPremio" | "semAlvo"> & {
  premio: string;
  descritivo?: boolean;
  lista?: TipoMeta["lista"];
  /** Tipo de Avaliação descontado; ausente fora da Meta de Avaliações e nas Apurações gravadas antes dos Tipos, que descontaram todas. */
  tipoAvaliacaoId?: string;
};

export interface MetaApurada {
  metaId: string;
  tipo: TipoApuracao;
  participantes: ResultadoParticipante[];
}

/** Comissão e Incentivo de vendas de um Colaborador no Período, em centavos, como no relatório Comissão de Vendedores do ERP. */
export interface ComissaoColaborador {
  nome: string;
  comissaoCentavos: number;
  incentivoCentavos: number;
}

/** Por `codigoColaborador` (em texto, por ser chave de JSON). */
export type ComissoesPorColaborador = Record<string, ComissaoColaborador>;

/** Apuração das Metas de um Closing Period: ao vivo com ele aberto, gravada no fechamento. */
export interface ApuracaoPeriodo {
  periodoId: string;
  metas: MetaApurada[];
  /**
   * Comissão e Incentivo de vendas do ERP de cada Colaborador no Período, somados em todas as Filiais, por
   * `codigoColaborador`. Ausente nas Apurações gravadas antes de a Comissão entrar no Acompanhamento.
   */
  comissoes?: ComissoesPorColaborador;
  apuradoEm: string;
}

/** Apurações gravadas no fechamento dos Closing Periods. */
export interface ApuracaoStore {
  apuracao(periodoId: string): Promise<ApuracaoPeriodo | null>;
  /** Grava (ou substitui) a Apuração do Período. */
  gravar(apuracao: ApuracaoPeriodo): Promise<void>;
  /** Descarta a Apuração gravada: o Período reaberto volta a apurar ao vivo. */
  descartar(periodoId: string): Promise<void>;
}

export class MemoryApuracaoStore implements ApuracaoStore {
  private readonly apuracoes = new Map<string, ApuracaoPeriodo>();

  async apuracao(periodoId: string): Promise<ApuracaoPeriodo | null> {
    return this.apuracoes.get(periodoId) ?? null;
  }

  async gravar(apuracao: ApuracaoPeriodo): Promise<void> {
    this.apuracoes.set(apuracao.periodoId, structuredClone(apuracao));
  }

  async descartar(periodoId: string): Promise<void> {
    this.apuracoes.delete(periodoId);
  }
}
