import { and, desc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { pontualidade } from "./schema.js";
import { novoIdPontualidade, type EdicaoPontualidade, type FiltroPontualidade, type NovaPontualidade, type Pontualidade, type PontualidadeStore } from "./pontualidade-store.js";
import { returned } from "./returned.js";

type Row = typeof pontualidade.$inferSelect;

const toRecord = (row: Row): Pontualidade => ({ ...row, criadoEm: row.criadoEm.toISOString(), atualizadoEm: row.atualizadoEm.toISOString() });

export class PostgresPontualidadeStore implements PontualidadeStore {
  constructor(private readonly db: NodePgDatabase) {}

  async criar(nova: NovaPontualidade): Promise<Pontualidade> {
    const [row] = await this.db.insert(pontualidade).values({ ...nova, id: novoIdPontualidade() }).returning();
    return toRecord(returned(row));
  }

  async listar({ periodoId, codigoColaborador, lojas }: FiltroPontualidade): Promise<Pontualidade[]> {
    if (lojas?.length === 0) return [];
    const t = pontualidade;
    const filtros = [eq(t.periodoId, periodoId)];
    if (codigoColaborador !== undefined) filtros.push(eq(t.codigoColaborador, codigoColaborador));
    if (lojas !== undefined) filtros.push(inArray(t.codigoLoja, lojas));
    return (await this.db.select().from(t).where(and(...filtros)).orderBy(desc(t.data), desc(t.criadoEm))).map(toRecord);
  }

  async get(id: string): Promise<Pontualidade | null> {
    const [row] = await this.db.select().from(pontualidade).where(eq(pontualidade.id, id));
    return row ? toRecord(row) : null;
  }

  async atualizar(id: string, valores: EdicaoPontualidade, expectedVersion: number): Promise<Pontualidade | null> {
    const t = pontualidade;
    const [row] = await this.db
      .update(t)
      .set({ ...valores, version: expectedVersion + 1, atualizadoEm: new Date() })
      .where(and(eq(t.id, id), eq(t.version, expectedVersion)))
      .returning();
    return row ? toRecord(row) : null;
  }

  async excluir(id: string, expectedVersion: number): Promise<boolean> {
    const t = pontualidade;
    const rows = await this.db.delete(t).where(and(eq(t.id, id), eq(t.version, expectedVersion))).returning({ id: t.id });
    return rows.length > 0;
  }
}
