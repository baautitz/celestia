import { describe, expect, it } from "vitest";
import { Hono, type MiddlewareHandler } from "hono";
import { registerFeriasRoutes } from "./ferias-routes";
import { MemoryFeriasStore } from "./ferias-store";
import { MemoryVinculoStore } from "./vinculo-store";

const GERAL = "inovafarma:ferias-geral:manage";
const LOJA = "inovafarma:ferias-loja:manage";
const INDIVIDUAL = "inovafarma:ferias-individual:view";

async function boot() {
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
  const store = new MemoryFeriasStore();
  const vinculos = new MemoryVinculoStore();
  await vinculos.gravar({ codigoColaborador: 7, usuarioId: "ana", lojas: [1], atualizadoPor: "gil" }, 0);
  await vinculos.gravar({ codigoColaborador: 8, usuarioId: "lia", lojas: [1], atualizadoPor: "gil" }, 0);
  await vinculos.gravar({ codigoColaborador: 9, usuarioId: "bia", lojas: [2], atualizadoPor: "gil" }, 0);
  const registros: unknown[] = [];

  registerFeriasRoutes({
    routes: app,
    permissions: { has: (p, k) => Boolean(p?.includes(k)) },
    auth,
    erpClient: () => ({
      query: async <T,>() =>
        [
          { codigoColaborador: 7, nome: "ANA", ativo: true, codigoEmpresa: 1 },
          { codigoColaborador: 8, nome: "LIA", ativo: true, codigoEmpresa: 1 },
          { codigoColaborador: 9, nome: "BIA", ativo: true, codigoEmpresa: 2 },
        ] as T[],
    }),
    store,
    vinculos,
    users: { list: async () => [{ id: "gil", fullname: "Gil", username: "gil", status: "active" }] },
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

describe("Férias: rotas", () => {
  it("lança, edita com concorrência otimista, lista minhas férias e exclui", async () => {
    const { request, registros } = await boot();

    const criar = await request("POST", "/ferias", {
      codigoColaborador: 7,
      codigoLoja: 1,
      dataInicio: "2027-04-20",
      dataFim: "2027-05-05",
      observacao: "Férias anuais",
    });
    expect(criar.status).toBe(201);
    const criada = (await criar.json()) as { id: string; version: number; dataInicio: string };
    expect(criada.version).toBe(1);

    const minhas = await request("GET", "/ferias/minhas", undefined, "ana");
    expect(minhas.status).toBe(200);
    expect(await minhas.json()).toHaveLength(1);

    const conflito = await request("PUT", `/ferias/${criada.id}`, {
      dataInicio: "2027-04-21",
      dataFim: "2027-05-05",
      observacao: null,
      version: 99,
    });
    expect(conflito.status).toBe(409);

    const editar = await request("PUT", `/ferias/${criada.id}`, {
      dataInicio: "2027-04-21",
      dataFim: "2027-05-06",
      observacao: "Ajustado",
      version: 1,
    });
    expect(editar.status).toBe(200);
    expect(((await editar.json()) as { version: number }).version).toBe(2);

    const excluir = await request("DELETE", `/ferias/${criada.id}?version=2`);
    expect(excluir.status).toBe(200);
    expect(registros).toHaveLength(3);
  });

  it("valida intervalo de datas, escopo de Filial e impede lançar para si mesmo", async () => {
    const { request } = await boot();

    const invertida = await request("POST", "/ferias", {
      codigoColaborador: 7,
      codigoLoja: 1,
      dataInicio: "2027-05-10",
      dataFim: "2027-05-01",
    });
    expect(invertida.status).toBe(400);

    const siMesmo = await request("POST", "/ferias", { codigoColaborador: 8, codigoLoja: 1, dataInicio: "2027-05-01", dataFim: "2027-05-10" }, "lia");
    expect(siMesmo.status).toBe(403);

    const outraLoja = await request("POST", "/ferias", { codigoColaborador: 9, codigoLoja: 2, dataInicio: "2027-05-01", dataFim: "2027-05-10" }, "lia");
    expect(outraLoja.status).toBe(403);
  });
});
