import { and, desc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ferias } from "./schema.js";
import { novoIdFerias, type EdicaoFerias, type Ferias, type FeriasStore, type FiltroFerias, type NovaFerias } from "./ferias-store.js";
import { returned } from "./returned.js";

type Row = typeof ferias.$inferSelect;

const toRecord = (row: Row): Ferias => ({ ...row, criadoEm: row.criadoEm.toISOString(), atualizadoEm: row.atualizadoEm.toISOString() });

export class PostgresFeriasStore implements FeriasStore {
  constructor(private readonly db: NodePgDatabase) {}

  async criar(nova: NovaFerias): Promise<Ferias> {
    const [row] = await this.db.insert(ferias).values({ ...nova, id: novoIdFerias() }).returning();
    return toRecord(returned(row));
  }

  async listar({ codigoColaborador, lojas }: FiltroFerias = {}): Promise<Ferias[]> {
    if (lojas?.length === 0) return [];
    const t = ferias;
    const filtros = [];
    if (codigoColaborador !== undefined) filtros.push(eq(t.codigoColaborador, codigoColaborador));
    if (lojas !== undefined) filtros.push(inArray(t.codigoLoja, lojas));
    const query = this.db.select().from(t);
    const rows = await (filtros.length > 0 ? query.where(and(...filtros)) : query).orderBy(desc(t.dataInicio), desc(t.criadoEm));
    return rows.map(toRecord);
  }

  async get(id: string): Promise<Ferias | null> {
    const [row] = await this.db.select().from(ferias).where(eq(ferias.id, id));
    return row ? toRecord(row) : null;
  }

  async atualizar(id: string, valores: EdicaoFerias, expectedVersion: number): Promise<Ferias | null> {
    const t = ferias;
    const [row] = await this.db
      .update(t)
      .set({ ...valores, version: expectedVersion + 1, atualizadoEm: new Date() })
      .where(and(eq(t.id, id), eq(t.version, expectedVersion)))
      .returning();
    return row ? toRecord(row) : null;
  }

  async excluir(id: string, expectedVersion: number): Promise<boolean> {
    const t = ferias;
    const rows = await this.db.delete(t).where(and(eq(t.id, id), eq(t.version, expectedVersion))).returning({ id: t.id });
    return rows.length > 0;
  }
}
