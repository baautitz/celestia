import { randomUUID } from "node:crypto";
import { mesmoNome, NomeDuplicadoError } from "./erros-de-store.js";

/** Grupo de Avaliações do Colaborador: cada Meta de Avaliações desconta só as do seu Tipo. */
export interface TipoAvaliacao {
  id: string;
  nome: string;
  /** Fora do cadastro, mas guardado: as Avaliações dele continuam valendo. */
  excluido: boolean;
  version: number;
  criadoEm: string;
  atualizadoEm: string;
}

/** O Tipo "Padrão", que a migration cria e que recebe as Avaliações anteriores aos Tipos. */
export const TIPO_AVALIACAO_PADRAO = "tav_padrao";

export interface TipoAvaliacaoStore {
  /** Todos, inclusive os excluídos, por nome. */
  listar(): Promise<TipoAvaliacao[]>;
  /** Lança `NomeDuplicadoError` se já há um Tipo com o nome (sem diferenciar maiúsculas). */
  criar(nome: string): Promise<TipoAvaliacao>;
  /** Compare-and-set pela `version`; null se mudou ou sumiu. Lança `NomeDuplicadoError` como `criar`. */
  renomear(id: string, nome: string, expectedVersion: number): Promise<TipoAvaliacao | null>;
  /** Tira do cadastro sem apagar. Compare-and-set pela `version`; false se mudou ou sumiu. */
  arquivar(id: string, expectedVersion: number): Promise<boolean>;
}

export const novoIdTipoAvaliacao = (): string => `tav_${randomUUID()}`;

export class MemoryTipoAvaliacaoStore implements TipoAvaliacaoStore {
  private readonly tipos = new Map<string, TipoAvaliacao>();

  constructor() {
    this.gravar(TIPO_AVALIACAO_PADRAO, "Padrão");
  }

  async listar(): Promise<TipoAvaliacao[]> {
    return [...this.tipos.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  async criar(nome: string): Promise<TipoAvaliacao> {
    this.garantirNomeUnico(nome);
    return this.gravar(novoIdTipoAvaliacao(), nome);
  }

  async renomear(id: string, nome: string, expectedVersion: number): Promise<TipoAvaliacao | null> {
    const atual = this.tipos.get(id);
    if (!atual || atual.version !== expectedVersion) return null;
    this.garantirNomeUnico(nome, id);
    return this.mudar(atual, { nome });
  }

  async arquivar(id: string, expectedVersion: number): Promise<boolean> {
    const atual = this.tipos.get(id);
    if (!atual || atual.version !== expectedVersion) return false;
    this.mudar(atual, { excluido: true });
    return true;
  }

  private gravar(id: string, nome: string): TipoAvaliacao {
    const agora = new Date().toISOString();
    const tipo = { id, nome, excluido: false, version: 1, criadoEm: agora, atualizadoEm: agora };
    this.tipos.set(id, tipo);
    return tipo;
  }

  private mudar(atual: TipoAvaliacao, valores: Partial<Pick<TipoAvaliacao, "nome" | "excluido">>): TipoAvaliacao {
    const mudado = { ...atual, ...valores, version: atual.version + 1, atualizadoEm: new Date().toISOString() };
    this.tipos.set(atual.id, mudado);
    return mudado;
  }

  private garantirNomeUnico(nome: string, id?: string): void {
    if ([...this.tipos.values()].some((t) => !t.excluido && t.id !== id && mesmoNome(t.nome, nome))) throw new NomeDuplicadoError();
  }
}
