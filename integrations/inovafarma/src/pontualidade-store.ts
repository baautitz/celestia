import { randomUUID } from "node:crypto";

export const TIPOS_PONTUALIDADE = ["atraso", "falta"] as const;
export type TipoOcorrenciaPontualidade = (typeof TIPOS_PONTUALIDADE)[number];

/** Ocorrência de Pontualidade (atraso ou falta) do Colaborador num Closing Period e numa Filial. */
export interface Pontualidade {
  id: string;
  periodoId: string;
  codigoColaborador: number;
  nomeColaborador: string;
  codigoLoja: number;
  tipo: TipoOcorrenciaPontualidade;
  data: string;
  minutos: number | null;
  observacao: string | null;
  criadoPor: string;
  version: number;
  criadoEm: string;
  atualizadoEm: string;
}

export type NovaPontualidade = Omit<Pontualidade, "id" | "version" | "criadoEm" | "atualizadoEm">;
export type EdicaoPontualidade = Pick<Pontualidade, "tipo" | "data" | "minutos" | "observacao">;

export interface FiltroPontualidade {
  periodoId: string;
  codigoColaborador?: number;
  /** Só as ocorrências destas Filiais; ausente, todas. */
  lojas?: number[];
}

export interface PontualidadeStore {
  criar(nova: NovaPontualidade): Promise<Pontualidade>;
  listar(filtro: FiltroPontualidade): Promise<Pontualidade[]>;
  get(id: string): Promise<Pontualidade | null>;
  /** Compare-and-set pela `version`; devolve null se a ocorrência mudou ou sumiu. */
  atualizar(id: string, valores: EdicaoPontualidade, expectedVersion: number): Promise<Pontualidade | null>;
  /** Compare-and-set pela `version`; false se a ocorrência mudou ou sumiu. */
  excluir(id: string, expectedVersion: number): Promise<boolean>;
}

export const novoIdPontualidade = (): string => `pnt_${randomUUID()}`;

export class MemoryPontualidadeStore implements PontualidadeStore {
  private readonly registros = new Map<string, Pontualidade>();

  async criar(nova: NovaPontualidade): Promise<Pontualidade> {
    const agora = new Date().toISOString();
    const registro: Pontualidade = { ...nova, id: novoIdPontualidade(), version: 1, criadoEm: agora, atualizadoEm: agora };
    this.registros.set(registro.id, registro);
    return registro;
  }

  async listar({ periodoId, codigoColaborador, lojas }: FiltroPontualidade): Promise<Pontualidade[]> {
    return [...this.registros.values()]
      .filter((p) => p.periodoId === periodoId && (codigoColaborador === undefined || p.codigoColaborador === codigoColaborador) && (lojas === undefined || lojas.includes(p.codigoLoja)))
      .sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm.localeCompare(a.criadoEm));
  }

  async get(id: string): Promise<Pontualidade | null> {
    return this.registros.get(id) ?? null;
  }

  async atualizar(id: string, valores: EdicaoPontualidade, expectedVersion: number): Promise<Pontualidade | null> {
    const atual = this.registros.get(id);
    if (!atual || atual.version !== expectedVersion) return null;
    const atualizado: Pontualidade = { ...atual, ...valores, version: atual.version + 1, atualizadoEm: new Date().toISOString() };
    this.registros.set(id, atualizado);
    return atualizado;
  }

  async excluir(id: string, expectedVersion: number): Promise<boolean> {
    const atual = this.registros.get(id);
    if (!atual || atual.version !== expectedVersion) return false;
    return this.registros.delete(id);
  }
}
