import { and, asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { NomeDuplicadoError, violouRestricao } from "./erros-de-store.js";
import { returned } from "./returned.js";
import { tiposAvaliacao } from "./schema.js";
import { novoIdTipoAvaliacao, type TipoAvaliacao, type TipoAvaliacaoStore } from "./tipos-avaliacao-store.js";

const NOME_UNICO = "tipos_avaliacao_nome_unique";

const registro = (row: typeof tiposAvaliacao.$inferSelect): TipoAvaliacao => ({ ...row, criadoEm: row.criadoEm.toISOString(), atualizadoEm: row.atualizadoEm.toISOString() });

/** Traduz a violação do índice único do nome. */
async function comNomeUnico<T>(gravar: () => Promise<T>): Promise<T> {
  try {
    return await gravar();
  } catch (err: unknown) {
    if (violouRestricao(err, NOME_UNICO)) throw new NomeDuplicadoError();
    throw err;
  }
}

export class PostgresTipoAvaliacaoStore implements TipoAvaliacaoStore {
  constructor(private readonly db: NodePgDatabase) {}

  async listar(): Promise<TipoAvaliacao[]> {
    return (await this.db.select().from(tiposAvaliacao).orderBy(asc(tiposAvaliacao.nome))).map(registro);
  }

  criar(nome: string): Promise<TipoAvaliacao> {
    return comNomeUnico(async () => {
      const [row] = await this.db.insert(tiposAvaliacao).values({ id: novoIdTipoAvaliacao(), nome }).returning();
      return registro(returned(row));
    });
  }

  renomear(id: string, nome: string, expectedVersion: number): Promise<TipoAvaliacao | null> {
    return comNomeUnico(() => this.mudar(id, { nome }, expectedVersion));
  }

  async arquivar(id: string, expectedVersion: number): Promise<boolean> {
    return (await this.mudar(id, { excluido: true }, expectedVersion)) !== null;
  }

  private async mudar(id: string, valores: { nome?: string; excluido?: boolean }, expectedVersion: number): Promise<TipoAvaliacao | null> {
    const t = tiposAvaliacao;
    const [row] = await this.db
      .update(t)
      .set({ ...valores, version: expectedVersion + 1, atualizadoEm: new Date() })
      .where(and(eq(t.id, id), eq(t.version, expectedVersion)))
      .returning();
    return row ? registro(row) : null;
  }
}
