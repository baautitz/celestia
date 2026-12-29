import { randomUUID } from "node:crypto";
import { mesmoNome, NomeDuplicadoError } from "./erros-de-store.js";
import type { DadosTipoMeta, TipoMeta } from "./tipos-meta.js";

export interface TipoMetaStore {
  /** Todos, inclusive os removidos que têm Metas em Período fechado (`excluido`). */
  listar(): Promise<TipoMeta[]>;
  tipo(id: string): Promise<TipoMeta | null>;
  /** Lança `NomeDuplicadoError` se já há um Tipo de Meta com o nome (sem diferenciar maiúsculas). */
  criar(dados: DadosTipoMeta): Promise<TipoMeta>;
  /** Compare-and-set pela `version`; null se o Tipo de Meta mudou ou sumiu. Lança `NomeDuplicadoError` como `criar`. */
  atualizar(id: string, dados: DadosTipoMeta, expectedVersion: number): Promise<TipoMeta | null>;
  /** Compare-and-set pela `version`; false se o Tipo de Meta mudou, sumiu ou ainda tem Metas. */
  excluir(id: string, expectedVersion: number): Promise<boolean>;
  /** Tira do cadastro sem apagar: marca como `excluido` e inativo. Compare-and-set pela `version`; false se mudou ou sumiu. */
  arquivar(id: string, expectedVersion: number): Promise<boolean>;
}

export const novoIdTipoMeta = (): string => `tme_${randomUUID()}`;

export class MemoryTipoMetaStore implements TipoMetaStore {
  private readonly tipos = new Map<string, TipoMeta>();

  async listar(): Promise<TipoMeta[]> {
    return [...this.tipos.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  async tipo(id: string): Promise<TipoMeta | null> {
    return this.tipos.get(id) ?? null;
  }

  async criar(dados: DadosTipoMeta): Promise<TipoMeta> {
    this.garantirNomeUnico(dados.nome);
    const agora = new Date().toISOString();
    const tipo = { ...dados, emFerias: dados.emFerias ?? "nenhum", id: novoIdTipoMeta(), version: 1, criadoEm: agora, atualizadoEm: agora };
    this.tipos.set(tipo.id, tipo);
    return tipo;
  }

  async atualizar(id: string, dados: DadosTipoMeta, expectedVersion: number): Promise<TipoMeta | null> {
    const atual = this.tipos.get(id);
    if (!atual || atual.version !== expectedVersion) return null;
    this.garantirNomeUnico(dados.nome, id);
    const atualizado = { ...atual, ...dados, emFerias: dados.emFerias ?? "nenhum", version: atual.version + 1, atualizadoEm: new Date().toISOString() };
    this.tipos.set(id, atualizado);
    return atualizado;
  }

  async excluir(id: string, expectedVersion: number): Promise<boolean> {
    return this.tipos.get(id)?.version === expectedVersion && this.tipos.delete(id);
  }

  async arquivar(id: string, expectedVersion: number): Promise<boolean> {
    const atual = this.tipos.get(id);
    if (!atual || atual.version !== expectedVersion) return false;
    this.tipos.set(id, { ...atual, ativo: false, excluido: true, version: atual.version + 1, atualizadoEm: new Date().toISOString() });
    return true;
  }

  private garantirNomeUnico(nome: string, id?: string): void {
    if ([...this.tipos.values()].some((t) => !t.excluido && t.id !== id && mesmoNome(t.nome, nome))) throw new NomeDuplicadoError();
  }
}
