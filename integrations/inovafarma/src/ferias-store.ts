import { randomUUID } from "node:crypto";

/** Lançamento de Férias do Colaborador (por intervalo de datas `YYYY-MM-DD`, podendo atravessar Períodos). */
export interface Ferias {
  id: string;
  codigoColaborador: number;
  nomeColaborador: string;
  codigoLoja: number;
  dataInicio: string;
  dataFim: string;
  observacao: string | null;
  criadoPor: string;
  version: number;
  criadoEm: string;
  atualizadoEm: string;
}

export type NovaFerias = Omit<Ferias, "id" | "version" | "criadoEm" | "atualizadoEm">;
export type EdicaoFerias = Pick<Ferias, "dataInicio" | "dataFim" | "observacao">;

export interface FiltroFerias {
  codigoColaborador?: number;
  /** Só as Férias destas Filiais; ausente, todas. */
  lojas?: number[];
}

export interface FeriasStore {
  criar(nova: NovaFerias): Promise<Ferias>;
  listar(filtro?: FiltroFerias): Promise<Ferias[]>;
  get(id: string): Promise<Ferias | null>;
  /** Compare-and-set pela `version`; devolve null se as Férias mudaram ou sumiram. */
  atualizar(id: string, valores: EdicaoFerias, expectedVersion: number): Promise<Ferias | null>;
  /** Compare-and-set pela `version`; false se as Férias mudaram ou sumiram. */
  excluir(id: string, expectedVersion: number): Promise<boolean>;
}

export const novoIdFerias = (): string => `fer_${randomUUID()}`;

export class MemoryFeriasStore implements FeriasStore {
  private readonly registros = new Map<string, Ferias>();

  async criar(nova: NovaFerias): Promise<Ferias> {
    const agora = new Date().toISOString();
    const ferias: Ferias = { ...nova, id: novoIdFerias(), version: 1, criadoEm: agora, atualizadoEm: agora };
    this.registros.set(ferias.id, ferias);
    return ferias;
  }

  async listar({ codigoColaborador, lojas }: FiltroFerias = {}): Promise<Ferias[]> {
    return [...this.registros.values()]
      .filter((f) => (codigoColaborador === undefined || f.codigoColaborador === codigoColaborador) && (lojas === undefined || lojas.includes(f.codigoLoja)))
      .sort((a, b) => b.dataInicio.localeCompare(a.dataInicio) || b.criadoEm.localeCompare(a.criadoEm));
  }

  async get(id: string): Promise<Ferias | null> {
    return this.registros.get(id) ?? null;
  }

  async atualizar(id: string, valores: EdicaoFerias, expectedVersion: number): Promise<Ferias | null> {
    const atual = this.registros.get(id);
    if (!atual || atual.version !== expectedVersion) return null;
    const atualizada: Ferias = { ...atual, ...valores, version: atual.version + 1, atualizadoEm: new Date().toISOString() };
    this.registros.set(id, atualizada);
    return atualizada;
  }

  async excluir(id: string, expectedVersion: number): Promise<boolean> {
    const atual = this.registros.get(id);
    if (!atual || atual.version !== expectedVersion) return false;
    return this.registros.delete(id);
  }
}
