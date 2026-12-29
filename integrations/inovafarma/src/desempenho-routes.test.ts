import { describe, expect, it } from "vitest";
import { Hono, type MiddlewareHandler } from "hono";
import { MemoryColunaDesempenhoStore } from "./colunas-desempenho-store";
import { registerDesempenhoRoutes } from "./desempenho-routes";
import { MemoryVinculoStore } from "./vinculo-store";
import { VISUALIZACAO_PERMISSION } from "./visualizacoes";

async function boot() {
  const app = new Hono();
  const vinculos = new MemoryVinculoStore();
  // Ana e Bruno trabalham na Filial 2 (Bruno também na 3); Carla, na 3; o gerente "gil" tem a Filial 2.
  await vinculos.gravar({ codigoColaborador: 10, usuarioId: null, lojas: [2], atualizadoPor: "t" }, 0);
  await vinculos.gravar({ codigoColaborador: 11, usuarioId: null, lojas: [2, 3], atualizadoPor: "t" }, 0);
  await vinculos.gravar({ codigoColaborador: 12, usuarioId: "gil", lojas: [3], atualizadoPor: "t" }, 0);
  const consultas: { sql: string; params?: Record<string, unknown> }[] = [];
  const erp = {
    query: async <T,>(sql: string, params?: Record<string, unknown>) => {
      consultas.push({ sql, params });
      return [] as T[];
    },
  };
  const auth: MiddlewareHandler = async (c, next) => {
    const sub = c.req.header("x-user") ?? "";
    const permissions = sub === "gil" ? [VISUALIZACAO_PERMISSION.loja] : [VISUALIZACAO_PERMISSION.geral];
    c.set("user" as never, { sub, fullname: sub, permissions } as never);
    await next();
  };
  registerDesempenhoRoutes({
    routes: app,
    permissions: { has: (p, k) => Boolean(p?.includes(k)) },
    auth,
    erpClient: () => erp,
    vinculos,
    periods: { list: async () => [] },
    colunas: new MemoryColunaDesempenhoStore(),
  });
  const get = (query: string, who = "ana") => app.request(`/relatorios/vendas-colaborador?dataInicio=2026-11-01&dataFim=2026-11-30&${query}`, { headers: { "x-user": who } });
  const ultimoFiltro = () => consultas.at(-1);
  return { get, ultimoFiltro };
}

describe("Desempenho de Vendas filtrado pelos Colaboradores da Filial", () => {
  it("lista os Colaboradores vinculados à Filial, com as vendas deles em todas as Filiais", async () => {
    const { get, ultimoFiltro } = await boot();
    expect((await get("visualizacao=geral&codigoEmpresa=2&filtrarPor=colaboradores")).status).toBe(200);
    const { sql, params } = ultimoFiltro() ?? {};
    expect(sql).toContain("vp.CodigoFuncionario IN (@colaborador0, @colaborador1)");
    expect(sql).not.toContain("v.CodigoEmpresa");
    expect(params).toMatchObject({ colaborador0: 10, colaborador1: 11 });
  });

  it("sem filtrarPor, continua filtrando as vendas feitas na Filial", async () => {
    const { get, ultimoFiltro } = await boot();
    expect((await get("visualizacao=geral&codigoEmpresa=2")).status).toBe(200);
    expect(ultimoFiltro()?.sql).toContain("v.CodigoEmpresa = @codigoEmpresa");
  });

  it("Filial sem Colaborador vinculado não traz ninguém", async () => {
    const { get, ultimoFiltro } = await boot();
    expect((await get("visualizacao=geral&codigoEmpresa=9&filtrarPor=colaboradores")).status).toBe(200);
    expect(ultimoFiltro()?.sql).toContain("AND 1 = 0");
  });

  it("exige a Filial e, na Visualização Filial, que ela esteja no vínculo", async () => {
    const { get } = await boot();
    expect((await get("visualizacao=geral&filtrarPor=colaboradores")).status).toBe(400);
    expect((await get("visualizacao=geral&codigoEmpresa=2&filtrarPor=todos")).status).toBe(400);
    expect((await get("visualizacao=loja&codigoEmpresa=2&filtrarPor=colaboradores", "gil")).status).toBe(403);
    expect((await get("visualizacao=loja&codigoEmpresa=3&filtrarPor=colaboradores", "gil")).status).toBe(200);
  });
});
