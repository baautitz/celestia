import { describe, expect, it } from "vitest";
import { Hono, type MiddlewareHandler } from "hono";
import { registerPontualidadeRoutes } from "./pontualidade-routes";
import { MemoryPontualidadeStore } from "./pontualidade-store";
import type { PeriodoResumo } from "./pre-vencidos-routes";
import { MemoryVinculoStore } from "./vinculo-store";

const GERAL = "inovafarma:pontualidade-geral:manage";
const LOJA = "inovafarma:pontualidade-loja:manage";
const INDIVIDUAL = "inovafarma:pontualidade-individual:view";

const aberto: PeriodoResumo = { id: "abril", name: "Abril", startDate: "2027-04-01", endDate: "2027-04-30", status: "open" };

async function boot(periodos: PeriodoResumo[] = [aberto]) {
  const app = new Hono();
  const usuarios: Record<string, string[]> = {
    gil: [GERAL],
    lia: [LOJA, INDIVIDUAL],
    ana: [INDIVIDUAL],
  };
  const auth: MiddlewareHandler = async (c, next) => {
    const sub = c.req.header("x-user") ?? "gil";
    c.set("user" as never, { sub, fullname: sub, permissions: usuarios[sub] ?? [] } as never);
    await next();
  };
  const store = new MemoryPontualidadeStore();
  const vinculos = new MemoryVinculoStore();
  await vinculos.gravar({ codigoColaborador: 7, usuarioId: "ana", lojas: [1], atualizadoPor: "gil" }, 0);
  await vinculos.gravar({ codigoColaborador: 8, usuarioId: "lia", lojas: [1], atualizadoPor: "gil" }, 0);
  const registros: unknown[] = [];

  registerPontualidadeRoutes({
    routes: app,
    permissions: { has: (p, k) => Boolean(p?.includes(k)) },
    auth,
    erpClient: () => ({
      query: async <T,>() =>
        [
          { codigoColaborador: 7, nome: "ANA", ativo: true, codigoEmpresa: 1 },
          { codigoColaborador: 8, nome: "LIA", ativo: true, codigoEmpresa: 1 },
        ] as T[],
    }),
    store,
    vinculos,
    users: { list: async () => [{ id: "gil", fullname: "Gil", username: "gil", status: "active" }] },
    periods: { list: async () => periodos },
    audit: { declareAction: () => undefined, record: async (r) => void registros.push(r) },
  });

  const request = (method: string, path: string, body?: unknown, user = "gil") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", "x-user": user },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  return { request, store, registros };
}

describe("Pontualidade: rotas", () => {
  it("lança atraso e falta, edita e exclui em Período aberto, e lista em minhas", async () => {
    const { request, registros } = await boot();

    const atraso = await request("POST", "/pontualidade", {
      periodoId: "abril",
      codigoColaborador: 7,
      codigoLoja: 1,
      tipo: "atraso",
      data: "2027-04-10",
      minutos: 25,
      observacao: "Trânsito",
    });
    expect(atraso.status).toBe(201);
    const criado = (await atraso.json()) as { id: string; minutos: number | null; version: number };
    expect(criado.minutos).toBe(25);

    const minhas = await request("GET", "/pontualidade/minhas?periodoId=abril", undefined, "ana");
    expect(minhas.status).toBe(200);
    expect(await minhas.json()).toHaveLength(1);

    const paraFalta = await request("PUT", `/pontualidade/${criado.id}`, {
      tipo: "falta",
      data: "2027-04-10",
      minutos: 25,
      observacao: "Faltou o dia todo",
      version: 1,
    });
    expect(paraFalta.status).toBe(200);
    expect(((await paraFalta.json()) as { minutos: number | null }).minutos).toBeNull();

    const excluir = await request("DELETE", `/pontualidade/${criado.id}?version=2`);
    expect(excluir.status).toBe(200);
    expect(registros).toHaveLength(3);
  });

  it("recusa data fora do Período e trava quando o Período está fechado", async () => {
    const periodos: PeriodoResumo[] = [aberto];
    const { request, store } = await boot(periodos);

    const fora = await request("POST", "/pontualidade", {
      periodoId: "abril",
      codigoColaborador: 7,
      codigoLoja: 1,
      tipo: "atraso",
      data: "2027-05-02",
    });
    expect(fora.status).toBe(400);

    const item = await store.criar({
      periodoId: "abril",
      codigoColaborador: 7,
      nomeColaborador: "ANA",
      codigoLoja: 1,
      tipo: "falta",
      data: "2027-04-12",
      minutos: null,
      observacao: null,
      criadoPor: "gil",
    });

    periodos[0] = { ...aberto, status: "closed" };
    const criarFechado = await request("POST", "/pontualidade", {
      periodoId: "abril",
      codigoColaborador: 7,
      codigoLoja: 1,
      tipo: "atraso",
      data: "2027-04-15",
    });
    expect(criarFechado.status).toBe(409);

    const editarFechado = await request("PUT", `/pontualidade/${item.id}`, { tipo: "falta", data: "2027-04-12", version: 1 });
    expect(editarFechado.status).toBe(409);

    const excluirFechado = await request("DELETE", `/pontualidade/${item.id}?version=1`);
    expect(excluirFechado.status).toBe(409);
  });
});
