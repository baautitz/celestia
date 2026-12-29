import { describe, expect, it } from "vitest";
import { Hono, type MiddlewareHandler } from "hono";
import { registerPedidosLancamentoRoutes } from "./pedidos-lancamento-routes";
import { MemoryFalteiroStore } from "./pedidos-falteiro-store";
import { MemoryPedidoStore } from "./pedidos-store";
import { MemoryMinimoMaximoStore } from "./pedidos-minimos-store";
import { declarePedidosMinimosAudit } from "./pedidos-minimos-audit";
import type { AuditService } from "./vinculo-audit";

const PERMISSAO = "inovafarma:pedidos-lancamento:ver";
const EDITAR = "inovafarma:pedidos-minimos:editar";
const FALTEIRO = "inovafarma:pedidos-falteiro:gerir";

function boot({
  permissions = [PERMISSAO, EDITAR],
  falha = false,
  estoquesExtras = [],
}: {
  permissions?: string[];
  falha?: boolean;
  estoquesExtras?: { produtoId: string; codigoLoja: number; estoque: number | null }[];
} = {}) {
  const app = new Hono();
  const auth: MiddlewareHandler = async (c, next) => {
    c.set("user" as never, { sub: "ana", fullname: "Ana", permissions } as never);
    await next();
  };
  const pedidos = new MemoryPedidoStore();
  const falteiro = new MemoryFalteiroStore();
  const store = new MemoryMinimoMaximoStore();
  const resumos = new Map<string, (a: never) => string>();
  const log: string[] = [];
  const audit: AuditService = {
    declareAction: (def) => void resumos.set(def.action, def.summary as (a: never) => string),
    record: async (input) => void log.push(resumos.get(input.action)?.(input.attributes as never) ?? "?"),
  };
  declarePedidosMinimosAudit(audit);
  const consultas: { sql: string; params?: Record<string, unknown> }[] = [];
  registerPedidosLancamentoRoutes({
    routes: app,
    permissions: { has: (p, k) => Boolean(p?.includes(k)) },
    auth,
    pedidos,
    falteiro,
    minimos: store,
    limites: { regras: async () => [{ id: "r-1", nome: "Genéricos", version: 1, fornecedores: [], entradas: [{ tipo: "grupo", id: "3", nome: "Genéricos" }] }] },
    audit,
    erpClient: () => ({
      query: async <T,>(sql: string, params?: Record<string, unknown>) => {
        consultas.push({ sql, params });
        if (falha) throw new Error("boom");
        if (sql.includes("FROM Config")) return [{ codigoEmpresa: 1, nome: "Centro" }, { codigoEmpresa: 2, nome: "Norte" }] as T[];
        if (sql.includes("c.DataNota") && sql.includes("recebida")) return [{ produtoId: "p-1", codigoLoja: 1, recebida: 6, dia: "2999-01-01" }] as T[];
        if (sql.includes("AS preco")) return [{ codigoLoja: 1, preco: 9.12 }] as T[];
        if (sql.includes("AS codigoFornecedor")) return [{ produtoId: "p-1", codigoLoja: 1, codigoFornecedor: 7 }] as T[];
        if (sql.includes("Produto_Fabricante") && !sql.includes("AS estoque")) return [{ id: 7, nome: "EMS" }] as T[];
        if (sql.includes("Produto_Grupo") && !sql.includes("AS estoque")) return [{ id: 3, nome: "MEDICAMENTOS" }] as T[];
        if (sql.includes("Produto_Sessao") && !sql.includes("AS estoque")) return [{ id: 9, nome: "GENERICOS" }] as T[];
        if (sql.includes("@faltante0"))
          return [
            { produtoId: "p-3", nome: "PARACETAMOL", codigoBarra: "7893", codigoLoja: 1, vendida: 0, estoque: 0 },
          ] as T[];
        if (sql.includes("pe.Ativo = 1"))
          return [
            { produtoId: "p-4", nome: "IBUPROFENO", codigoBarra: "7894", codigoLoja: 1, vendida: 0, estoque: 15 },
          ] as T[];
        if (sql.includes("@dist0")) {
          const ids = Object.entries(params ?? {})
            .filter(([k]) => k.startsWith("dist"))
            .map(([, v]) => String(v));
          return [{ produtoId: "p-1", ultimoDistribuidor: "SANTA CRUZ" }].filter((d) => ids.includes(d.produtoId)) as T[];
        }
        if (sql.includes("@est0")) {
          const ids = Object.entries(params ?? {})
            .filter(([k]) => k.startsWith("est"))
            .map(([, v]) => String(v));
          const lojasFiltro = Object.entries(params ?? {})
            .filter(([k]) => k.startsWith("loja"))
            .map(([, v]) => Number(v));
          const base = [
            { produtoId: "p-1", codigoLoja: 1, estoque: 10 },
            { produtoId: "p-1", codigoLoja: 2, estoque: null },
            { produtoId: "p-2", codigoLoja: 1, estoque: 4 },
            ...estoquesExtras,
          ];
          return base.filter(
            (e) =>
              (ids.length === 0 || ids.includes(e.produtoId)) &&
              (lojasFiltro.length === 0 || lojasFiltro.includes(e.codigoLoja)),
          ) as T[];
        }
        if (sql.includes("estoque"))
          return [
            { produtoId: "p-1", nome: "DIPIRONA", codigoBarra: "789", codigoLoja: 1, vendida: 5, estoque: 10 },
            { produtoId: "p-1", nome: "DIPIRONA", codigoBarra: "789", codigoLoja: 2, vendida: 3, estoque: null },
            { produtoId: "p-2", nome: "AAS", codigoBarra: null, codigoLoja: 1, vendida: 1, estoque: 4 },
          ] as T[];
        return [
          { mes: "2027-03", vendida: 12, comprada: null },
          { mes: "2027-04", vendida: null, comprada: 30 },
        ] as T[];
      },
    }),
  });
  const get = (path: string) => app.request(path);
  const put = (corpo: unknown) => app.request("/pedidos/lancamento/minimos", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return { get, put, consultas, log, pedidos, falteiro };
}

describe("Lançamento de Pedidos: contexto", () => {
  it("devolve as Filiais, mais ontem e hoje", async () => {
    const res = await boot().get("/pedidos/lancamento/contexto");
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.lojas).toEqual([{ codigo: 1, nome: "Centro" }, { codigo: 2, nome: "Norte" }]);
    expect(corpo).not.toHaveProperty("listas");
    expect(corpo).not.toHaveProperty("laboratorios");
    expect(corpo).not.toHaveProperty("grupos");
    expect(corpo).not.toHaveProperty("secoes");
    expect(corpo.podeEditarMinimos).toBe(true);
    expect(corpo.ontem).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(corpo.hoje >= corpo.ontem).toBe(true);
  });

  it("recusa quem não tem a Permission", async () => {
    const res = await boot({ permissions: [] }).get("/pedidos/lancamento/contexto");
    expect(res.status).toBe(403);
  });
});

describe("Lançamento de Pedidos: produtos", () => {
  it("agrupa por produto, com as linhas por Filial e o total vendido", async () => {
    const { get, consultas } = boot();
    const res = await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&lojas=1,2");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { produtoId: "p-1", codigoProduto: null, nome: "DIPIRONA", codigoBarra: "789", fabricante: "", formula: "", grupo: "", secao: "", ultimoDistribuidor: "SANTA CRUZ", vendida: 8, estoque: 10, minimo: 0, sugestao: 3, aChegar: 0, lojas: [{ codigoLoja: 1, vendida: 5, estoque: 10, minimo: null, maximo: null, sugestao: 0, aChegar: 0, version: 0 }, { codigoLoja: 2, vendida: 3, estoque: 0, minimo: null, maximo: null, sugestao: 3, aChegar: 0, version: 0 }] },
      { produtoId: "p-2", codigoProduto: null, nome: "AAS", codigoBarra: null, fabricante: "", formula: "", grupo: "", secao: "", ultimoDistribuidor: "", vendida: 1, estoque: 4, minimo: 0, sugestao: 0, aChegar: 0, lojas: [{ codigoLoja: 1, vendida: 1, estoque: 4, minimo: null, maximo: null, sugestao: 0, aChegar: 0, version: 0 }] },
    ]);
    const { params } = consultas[0] ?? {};
    expect(params).toMatchObject({ dataInicio: "2027-04-01 00:00:00", dataFim: "2027-04-02 23:59:59", loja0: 1, loja1: 2 });
  });

  it("filtra pelo Filtro de produtos: entradas unidas por OR, com os ids por parâmetro", async () => {
    const { get, consultas } = boot();
    const entradas = [{ tipo: "grupo", id: "44", nome: "VITAMINAS" }, { tipo: "laboratorio", id: "7", nome: "EMS" }, { tipo: "produto", id: "0a1b2c3d-0000-4000-8000-000000000001", nome: "DIPIRONA" }];
    const res = await get(`/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01&entradas=${encodeURIComponent(JSON.stringify(entradas))}`);
    expect(res.status).toBe(200);
    const { sql, params } = consultas[0] ?? { sql: "" };
    expect(sql).toContain("(CONVERT(varchar(36), p.rowguid) IN (@entproduto0) OR p.CodigoGrupo IN (@entgrupo0) OR p.CodigoFabricante IN (@entlaboratorio0))");
    expect(params).toMatchObject({ entgrupo0: 44, entlaboratorio0: 7, entproduto0: "0a1b2c3d-0000-4000-8000-000000000001" });
    expect(sql).not.toContain("44");
  });

  it("traz o valor da última compra do produto em cada Filial", async () => {
    const { get, consultas } = boot();
    const res = await get("/pedidos/lancamento/ultimas-compras?produtoId=p-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ codigoLoja: 1, preco: 9.12 }]);
    expect(consultas[0]?.params).toEqual({ produtoId: "p-1" });
    expect((await get("/pedidos/lancamento/ultimas-compras")).status).toBe(400);
  });

  it("traz as distribuidoras que já deram entrada nos produtos, por Filial", async () => {
    const { get, consultas } = boot();
    const res = await get("/pedidos/lancamento/entradas?produtoIds=p-1,p-2");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ produtoId: "p-1", codigoLoja: 1, codigoFornecedor: 7 }]);
    expect(consultas[0]?.params).toMatchObject({ p0: "p-1", p1: "p-2" });
    expect((await get("/pedidos/lancamento/entradas")).status).toBe(400);
  });

  it("recusa entradas em JSON inválido ou com id fora do formato, sem consultar o ERP", async () => {
    const { get, consultas } = boot();
    const q = (v: string) => get(`/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01&entradas=${encodeURIComponent(v)}`);
    expect((await q("não é json")).status).toBe(400);
    expect((await q(JSON.stringify([{ tipo: "grupo", id: "1; DROP", nome: "X" }]))).status).toBe(400);
    expect(consultas.length).toBe(0);
  });

  it("no modo a partir de, vai até hoje", async () => {
    const { get, consultas } = boot();
    await get("/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01");
    expect(String(consultas[0]?.params?.dataFim)).toMatch(/^\d{4}-\d{2}-\d{2} 23:59:59$/);
  });

  it("recusa datas inválidas, período invertido e Filiais fora do formato", async () => {
    const { get } = boot();
    expect((await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-13-01&ate=2027-04-02")).status).toBe(400);
    expect((await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-05&ate=2027-04-02")).status).toBe(400);
    expect((await get("/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01&lojas=1;DROP")).status).toBe(400);
  });

  it("responde 503 quando o ERP falha", async () => {
    const res = await boot({ falha: true }).get("/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01");
    expect(res.status).toBe(503);
  });

  it("inclui estoque de Filiais sem venda no período e respeita o filtro de Filiais", async () => {
    const { get, put } = boot({
      estoquesExtras: [
        { produtoId: "p-2", codigoLoja: 2, estoque: 7 },
        { produtoId: "p-2", codigoLoja: 3, estoque: 12 },
      ],
    });
    await put({ produtoId: "p-2", codigoLoja: 2, minimo: 10, maximo: null, version: 0 });

    const semFiltro = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02")).json()) as {
      produtoId: string;
      estoque: number;
      minimo: number;
      sugestao: number;
      lojas: { codigoLoja: number; vendida: number; estoque: number; minimo: number | null; sugestao: number }[];
    }[];
    const aas = semFiltro.find((p) => p.produtoId === "p-2");
    expect(aas).toMatchObject({ estoque: 23, minimo: 10, sugestao: 3 });
    expect(aas?.lojas).toEqual([
      expect.objectContaining({ codigoLoja: 1, vendida: 1, estoque: 4, minimo: null, sugestao: 0 }),
      expect.objectContaining({ codigoLoja: 2, vendida: 0, estoque: 7, minimo: 10, sugestao: 3 }),
      expect.objectContaining({ codigoLoja: 3, vendida: 0, estoque: 12, minimo: null, sugestao: 0 }),
    ]);

    const comFiltroLojas = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&lojas=1,2")).json()) as {
      produtoId: string;
      estoque: number;
      lojas: { codigoLoja: number }[];
    }[];
    const aasFiltrado = comFiltroLojas.find((p) => p.produtoId === "p-2");
    expect(aasFiltrado?.estoque).toBe(11);
    expect(aasFiltrado?.lojas.map((l) => l.codigoLoja)).toEqual([1, 2]);
  });
});

describe("Lançamento de Pedidos: movimentação mensal", () => {
  it("junta venda e compra por mês do produto", async () => {
    const res = await boot().get("/pedidos/lancamento/movimentacao?produtoId=p-1&lojas=1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { mes: "2027-03", vendida: 12, comprada: 0 },
      { mes: "2027-04", vendida: 0, comprada: 30 },
    ]);
  });

  it("exige o produto", async () => {
    expect((await boot().get("/pedidos/lancamento/movimentacao")).status).toBe(400);
  });
});

describe("Lançamento de Pedidos: estoque mínimo e máximo", () => {
  const PRODUTOS = "/pedidos/lancamento/produtos?modo=apartir&de=2027-04-01";

  it("grava o mínimo e o máximo da Filial, com version, e registra no Audit Log", async () => {
    const { put, log } = boot();
    const res = await put({ produtoId: "p-1", codigoLoja: 1, minimo: 20, maximo: 50, version: 0 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ produtoId: "p-1", codigoLoja: 1, minimo: 20, maximo: 50, version: 1 });
    expect(log).toHaveLength(1);
    expect(log[0]).toContain("20");
  });

  it("reflete na grade e na sugestão: vendas + mínimo - estoque, nunca negativa", async () => {
    const { get, put } = boot();
    await put({ produtoId: "p-1", codigoLoja: 1, minimo: 20, maximo: null, version: 0 });
    const produtos = (await (await get(PRODUTOS)).json()) as { produtoId: string; minimo: number; sugestao: number; lojas: { codigoLoja: number; minimo: number | null; sugestao: number; version: number }[] }[];
    const dipirona = produtos.find((p) => p.produtoId === "p-1");
    expect(dipirona?.lojas[0]).toMatchObject({ minimo: 20, sugestao: 15, version: 1 });
    expect(dipirona?.lojas[1]).toMatchObject({ minimo: null, sugestao: 3 });
    expect(dipirona).toMatchObject({ minimo: 20, sugestao: 18 });
  });

  it("filtra apenas os produtos com estoque mínimo", async () => {
    const { get, put } = boot();
    await put({ produtoId: "p-2", codigoLoja: 1, minimo: 5, maximo: null, version: 0 });
    const produtos = (await (await get(`${PRODUTOS}&apenasMinimo=1`)).json()) as { produtoId: string }[];
    expect(produtos.map((p) => p.produtoId)).toEqual(["p-2"]);
  });

  it("recusa com 409 uma edição sobre version desatualizada", async () => {
    const { put } = boot();
    await put({ produtoId: "p-1", codigoLoja: 1, minimo: 1, maximo: null, version: 0 });
    const res = await put({ produtoId: "p-1", codigoLoja: 1, minimo: 2, maximo: null, version: 0 });
    expect(res.status).toBe(409);
  });

  it("recusa máximo menor que o mínimo e valores negativos", async () => {
    const { put } = boot();
    expect((await put({ produtoId: "p-1", codigoLoja: 1, minimo: 10, maximo: 5, version: 0 })).status).toBe(400);
    expect((await put({ produtoId: "p-1", codigoLoja: 1, minimo: -1, maximo: null, version: 0 })).status).toBe(400);
  });

  it("exige a Permission de editar", async () => {
    const res = await boot({ permissions: [PERMISSAO] }).put({ produtoId: "p-1", codigoLoja: 1, minimo: 1, maximo: null, version: 0 });
    expect(res.status).toBe(403);
  });
});

describe("Lançamento de Pedidos: a chegar", () => {
  const item = (produtoId: string, quantidades: { codigoLoja: number; quantidade: number }[]) => ({ produtoId, nome: produtoId, codigoBarra: null, quantidades });
  const consulta = "/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-30";

  it("mostra o pedido aberto menos as entradas de NF, por Filial e por produto", async () => {
    const { get, pedidos } = boot();
    const p = await pedidos.criar({ itens: [item("p-1", [{ codigoLoja: 1, quantidade: 10 }, { codigoLoja: 2, quantidade: 4 }])] }, { id: "u", nome: "U" });
    await pedidos.iniciarCotacao(p.id, 1);
    await pedidos.marcarCotado(p.id);
    await pedidos.confirmar(p.id, { "p-1": 7 }, 3);
    const produtos = (await (await get(consulta)).json()) as { produtoId: string; aChegar: number; lojas: { codigoLoja: number; aChegar: number }[] }[];
    const dipirona = produtos.find((x) => x.produtoId === "p-1");
    expect(dipirona?.lojas.map((l) => l.aChegar)).toEqual([4, 4]);
    expect(dipirona?.aChegar).toBe(8);
    expect(produtos.find((x) => x.produtoId === "p-2")?.aChegar).toBe(0);
  });

  it("consulta as entradas de NF uma única vez, mesmo com vários Pedidos abertos", async () => {
    const { get, pedidos, consultas } = boot();
    for (const loja of [1, 2]) {
      const p = await pedidos.criar({ itens: [item("p-1", [{ codigoLoja: loja, quantidade: 10 }])] }, { id: "u", nome: "U" });
      await pedidos.iniciarCotacao(p.id, 1);
      await pedidos.marcarCotado(p.id);
      await pedidos.confirmar(p.id, { "p-1": 7 }, 3);
    }
    await get(consulta);
    expect(consultas.filter((q) => q.sql.includes("@desde"))).toHaveLength(1);
  });

  it("não conta Pedido que ainda não foi confirmado nem o já recebido por inteiro", async () => {
    const { get, pedidos } = boot();
    await pedidos.criar({ itens: [item("p-1", [{ codigoLoja: 1, quantidade: 10 }])] }, { id: "u", nome: "U" });
    const feito = await pedidos.criar({ itens: [item("p-1", [{ codigoLoja: 1, quantidade: 6 }])] }, { id: "u", nome: "U" });
    await pedidos.iniciarCotacao(feito.id, 1);
    await pedidos.marcarCotado(feito.id);
    await pedidos.confirmar(feito.id, { "p-1": 7 }, 3);
    const produtos = (await (await get(consulta)).json()) as { produtoId: string; aChegar: number }[];
    expect(produtos.find((x) => x.produtoId === "p-1")?.aChegar).toBe(0);
  });
});

describe("Lançamento de Pedidos: Falteiro", () => {
  it("informa podeGerirFalteiro no contexto e devolve as faltas ativas em cada produto", async () => {
    const { get, falteiro } = boot({ permissions: [PERMISSAO, FALTEIRO] });
    const ctx = (await (await get("/pedidos/lancamento/contexto")).json()) as { podeGerirFalteiro?: boolean };
    expect(ctx.podeGerirFalteiro).toBe(true);

    const f = await falteiro.criar({ produtoId: "p-1", codigoLoja: 1, quantidade: 6, observacao: "Cliente aguardando" }, { id: "u", nome: "Ana" });
    const res = await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02");
    expect(res.status).toBe(200);
    const lista = (await res.json()) as { produtoId: string; faltas?: { id: string; codigoLoja: number | null; quantidade: number | null; observacao: string | null }[] }[];
    expect(lista.find((p) => p.produtoId === "p-1")?.faltas).toEqual([
      expect.objectContaining({ id: f.id, codigoLoja: 1, quantidade: 6, observacao: "Cliente aguardando" }),
    ]);
    expect(lista.find((p) => p.produtoId === "p-2")?.faltas ?? []).toEqual([]);

    // Produto no Falteiro sem venda recente no período também aparece na grade do Lançamento
    const fSemVenda = await falteiro.criar({ produtoId: "p-3", codigoLoja: null, quantidade: 4, observacao: "Faltou geral" }, { id: "u", nome: "Ana" });
    const listaComSemVenda = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02")).json()) as { produtoId: string; nome: string; vendida: number; faltas?: { id: string }[] }[];
    expect(listaComSemVenda.find((p) => p.produtoId === "p-3")).toMatchObject({
      produtoId: "p-3",
      nome: "PARACETAMOL",
      vendida: 0,
      faltas: [expect.objectContaining({ id: fSemVenda.id })],
    });
  });

  it("filtra por modo do Falteiro (incluir, somente, excluir) e casa falta global com qualquer filtro de Filial", async () => {
    const { get, falteiro } = boot({ permissions: [PERMISSAO, FALTEIRO] });
    await falteiro.criar({ produtoId: "p-1", codigoLoja: 1, quantidade: 2, observacao: null }, { id: "u", nome: "Ana" });
    await falteiro.criar({ produtoId: "p-3", codigoLoja: null, quantidade: 5, observacao: "Global" }, { id: "u", nome: "Ana" });

    // Somente em falta: traz apenas p-1 (teve venda) e p-3 (sem venda), excluindo p-2
    const somente = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&falteiro=somente")).json()) as { produtoId: string }[];
    expect(somente.map((p) => p.produtoId)).toEqual(["p-1", "p-3"]);

    // Somente em falta filtrando pela Filial 2: p-1 (falta só na Filial 1) sai; p-3 (falta global, Todas as Filiais) permanece
    const somenteLoja2 = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&lojas=2&falteiro=somente")).json()) as { produtoId: string }[];
    expect(somenteLoja2.map((p) => p.produtoId)).toEqual(["p-3"]);

    // Excluir em falta: oculta p-1 e p-3, mantendo apenas p-2
    const excluir = (await (await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&falteiro=excluir")).json()) as { produtoId: string }[];
    expect(excluir.map((p) => p.produtoId)).toEqual(["p-2"]);
  });

  it("inclui produtos ativos sem venda no período somente quando há recorte ativo (Filtro de produtos, Regra de Limite ou Apenas com estoque mínimo)", async () => {
    const { get, put, consultas } = boot();
    // Sem recorte ativo -> HTTP 400
    const semRecorte = await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&incluirSemVenda=1");
    expect(semRecorte.status).toBe(400);
    const corpoErro = (await semRecorte.json()) as { error: { issues: { message: string }[] } };
    expect(corpoErro.error.issues[0]?.message).toContain("Para incluir produtos sem venda no período");

    // Com Regra de Limite -> 200 e traz p-4 (ativo sem venda)
    const comRegra = await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&regra=r-1&incluirSemVenda=1");
    expect(comRegra.status).toBe(200);
    const listaRegra = (await comRegra.json()) as { produtoId: string; vendida: number; estoque: number }[];
    expect(listaRegra.find((p) => p.produtoId === "p-4")).toMatchObject({ produtoId: "p-4", vendida: 0, estoque: 15 });

    // Com Filtro de produtos -> 200
    const entradas = encodeURIComponent(JSON.stringify([{ tipo: "grupo", id: "3", nome: "MEDICAMENTOS" }]));
    const comEntradas = await get(`/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&entradas=${entradas}&incluirSemVenda=1`);
    expect(comEntradas.status).toBe(200);

    // Com Apenas com estoque mínimo -> 200 e filtra no SQL pelos produtos que possuem mínimo gravado
    await put({ produtoId: "p-4", codigoLoja: 1, minimo: 10, maximo: null, version: 0 });
    consultas.length = 0;
    const comMinimo = await get("/pedidos/lancamento/produtos?modo=periodo&de=2027-04-01&ate=2027-04-02&apenasMinimo=1&incluirSemVenda=1");
    expect(comMinimo.status).toBe(200);
    const listaMinimo = (await comMinimo.json()) as { produtoId: string; minimo: number }[];
    expect(listaMinimo.map((p) => p.produtoId)).toEqual(["p-4"]);
    expect(consultas.some((q) => q.sql.includes("pe.Ativo = 1") && q.sql.includes("@minProd0"))).toBe(true);
  });
});
