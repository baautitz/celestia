import { PRECO_POR_UNIDADE, UNIDADES_COMPRADAS } from "./compra-fracao.js";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { horaDoErp } from "./baixas-da-loja.js";
import { vendasFromWhere } from "./desempenho-vendas.js";
import { ator, DiaDoCalendario, erroDoErp, recusaDeValidacao, SEM_CONEXAO, Version, versaoDesatualizada, type AuthContext, type ErpQuery } from "./metas-comum.js";
import { PEDIDOS_PLUGIN } from "./pedidos-audit.js";
import { lojasDoUsuario } from "./pedidos-escopo-lojas.js";
import type { FalteiroStore } from "./pedidos-falteiro-store.js";
import type { Falta } from "./pedidos-falteiro.js";
import { PEDIDOS_MINIMOS_ACTION, PEDIDOS_MINIMOS_TARGET } from "./pedidos-minimos-audit.js";
import type { MinimoMaximoStore } from "./pedidos-minimos-store.js";
import type { AuditService } from "./vinculo-audit.js";
import type { VinculoStore } from "./vinculo-store.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { COLUNA_DO_PRODUTO, idsPorTipo } from "./lista-produtos.js";
import { EntradaLista, idValido } from "./tipos-meta.js";
import { aChegarPorLinha, chaveDaLinha, conferir } from "./pedidos-conferencia.js";
import { entradasDosPedidos } from "./pedidos-nf.js";
import { daLista } from "./pedidos-limites-consumo.js";
import type { LimitesStore } from "./pedidos-limites-store.js";
import type { PedidoStore } from "./pedidos-store.js";
import { MODO_FALTEIRO } from "./pedidos-visoes.js";
import { lojasDoErp } from "./pre-vencidos-comum.js";

export interface PedidosLancamentoRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: ModuleContext["permissions"];
  auth: MiddlewareHandler;
  erpClient: () => ErpQuery | undefined;
  minimos: MinimoMaximoStore;
  /** As Regras de Limite, para filtrar a grade pelos produtos de uma delas. */
  limites: Pick<LimitesStore, "regras">;
  /** Os Pedidos do Celestia: os confirmados e ainda não recebidos por inteiro alimentam a coluna a chegar. */
  pedidos: PedidoStore;
  falteiro?: Pick<FalteiroStore, "listar">;
  vinculos?: Pick<VinculoStore, "porUsuario">;
  audit: AuditService;
}

const VER = INOVAFARMA_PERMISSIONS.ref("pedidos-lancamento:ver");
const EDITAR_MINIMOS = INOVAFARMA_PERMISSIONS.ref("pedidos-minimos:editar");
const GERIR_FALTEIRO = INOVAFARMA_PERMISSIONS.ref("pedidos-falteiro:gerir");
const MINIMOS_DESATUALIZADOS = versaoDesatualizada("O estoque mínimo foi alterado por outra pessoa. A grade foi recarregada.");
const BASE = "/pedidos/lancamento";
/** Meses da movimentação do produto, contando o atual. */
const MESES_DA_MOVIMENTACAO = 12;

const Lojas = z
  .string()
  .regex(/^\d+(,\d+)*$/, "Parâmetro 'lojas' deve ser uma lista de códigos separados por vírgula.")
  .transform((v) => v.split(",").map(Number))
  .optional();
const ID_INVALIDO = "Uma entrada do Filtro de produtos tem um identificador inválido.";
/** O "Filtro de produtos": as entradas (Produto, Grupo, Seção, Laboratório) em JSON na query, com o id validado pelo tipo. */
const Entradas = z
  .string()
  .max(60_000)
  .transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Parâmetro 'entradas' deve ser um JSON válido." });
      return z.NEVER;
    }
  })
  .pipe(z.array(EntradaLista.pick({ tipo: true, id: true }).refine(idValido, ID_INVALIDO)).max(500))
  .optional();
const MENSAGEM_DATA = "Informe a data no formato AAAA-MM-DD.";

const EXIGE_RECORTE_SEM_VENDA = "Para incluir produtos sem venda no período, escolha ao menos um Filtro de produtos, uma Regra de Limite ou marque Apenas com estoque mínimo.";

const ConsultaProdutos = z
  .object({
    modo: z.enum(["periodo", "apartir"], "Parâmetro 'modo' deve ser 'periodo' ou 'apartir'."),
    de: DiaDoCalendario(MENSAGEM_DATA),
    ate: DiaDoCalendario(MENSAGEM_DATA).optional(),
    lojas: Lojas,
    entradas: Entradas,
    regra: z.string().min(1).max(60).optional(),
    apenasMinimo: z.enum(["1"]).optional(),
    falteiro: z.enum(MODO_FALTEIRO, "Parâmetro 'falteiro' deve ser 'incluir', 'somente' ou 'excluir'.").default("incluir"),
    incluirSemVenda: z.enum(["1"]).optional(),
  })
  .refine((q) => q.modo === "apartir" || q.ate !== undefined, { error: "Informe a data final do período.", path: ["ate"] })
  .refine((q) => q.ate === undefined || q.modo === "apartir" || q.de <= q.ate, { error: "A data final não pode ser anterior à data inicial.", path: ["ate"] })
  .refine((q) => !q.incluirSemVenda || Boolean(q.entradas?.length || q.regra || q.apenasMinimo), {
    error: EXIGE_RECORTE_SEM_VENDA,
    path: ["incluirSemVenda"],
  });

const Quantidade = z.number().min(0, "Informe um valor maior ou igual a zero.").max(1_000_000_000);
const EdicaoMinimo = z
  .object({ produtoId: z.string().min(1, "Informe o produto.").max(36), codigoLoja: z.number().int().min(1), minimo: Quantidade, maximo: Quantidade.nullable(), version: Version.or(z.literal(0)) })
  .refine((e) => e.maximo === null || e.maximo >= e.minimo, { error: "O máximo não pode ser menor que o mínimo.", path: ["maximo"] });

const MAX_PRODUTOS_ENTRADAS = 200;
const ConsultaEntradas = z.object({
  produtoIds: z
    .string()
    .min(1, "Informe os produtos.")
    .transform((v) => v.split(",").filter(Boolean))
    .pipe(z.array(z.string().min(1).max(36)).min(1, "Informe os produtos.").max(MAX_PRODUTOS_ENTRADAS, "Produtos demais na consulta.")),
});

const ConsultaUltimasCompras = z.object({ produtoId: z.string().min(1, "Informe o produto.").max(36) });

const ConsultaMovimentacao = z.object({ produtoId: z.string().min(1, "Informe o produto.").max(36), lojas: Lojas });

export interface LinhaVenda {
  produtoId: string;
  codigoProduto: number | null;
  nome: string | null;
  codigoBarra: string | null;
  fabricante: string | null;
  formula: string | null;
  grupo: string | null;
  secao: string | null;
  codigoLoja: number;
  vendida: number | null;
  estoque: number | null;
}

interface LojaLancamento {
  codigoLoja: number;
  vendida: number;
  estoque: number;
  minimo: number | null;
  maximo: number | null;
  sugestao: number;
  /** Pedido aberto menos as entradas de NF. */
  aChegar: number;
  /** 0 enquanto a Filial não tem mínimo/máximo gravado. */
  version: number;
}

interface ProdutoLancamento {
  produtoId: string;
  codigoProduto: number | null;
  nome: string;
  codigoBarra: string | null;
  fabricante: string;
  formula: string;
  grupo: string;
  secao: string;
  ultimoDistribuidor: string;
  vendida: number;
  estoque: number;
  minimo: number;
  sugestao: number;
  aChegar: number;
  lojas: LojaLancamento[];
  faltas?: Falta[];
}

interface LinhaMes {
  mes: string;
  vendida: number | null;
  comprada: number | null;
}

/** Os códigos de Filial por parâmetro (`@loja0`…); sem Filiais, todas. */
function filtroDeLojas(coluna: string, lojas: number[] | undefined, params: Record<string, unknown>): string {
  if (!lojas?.length) return "";
  lojas.forEach((codigo, i) => {
    params[`loja${i}`] = codigo;
  });
  return `AND ${coluna} IN (${lojas.map((_, i) => `@loja${i}`).join(", ")})`;
}

/**
 * Vendas do período por produto e Filial (regras da Venda Líquida), com o estoque atual da Filial. Os filtros entram por
 * parâmetro, nunca no SQL.
 */
export const produtosSql = (filtroVenda: string) => `
  SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, p.CodigoProduto AS codigoProduto, LTRIM(RTRIM(p.NomeProduto)) AS nome, p.CodigoBarra AS codigoBarra,
         LTRIM(RTRIM(fa.NomeFabricante)) AS fabricante, LTRIM(RTRIM(fo.NomeFormula)) AS formula, LTRIM(RTRIM(gr.NomeGrupo)) AS grupo, LTRIM(RTRIM(se.NomeSessao)) AS secao,
         g.codigoLoja AS codigoLoja, g.vendida AS vendida,
         CAST((SELECT TOP 1 pe.Estoque FROM Produto_Estoque pe WHERE pe.CodigoProduto = g.codigoProduto AND pe.CodigoEmpresa = g.codigoLoja) AS float) AS estoque
  FROM (
    SELECT vp.CodigoProduto AS codigoProduto, v.CodigoEmpresa AS codigoLoja, CAST(SUM(vp.Quantidade) AS float) AS vendida
    ${vendasFromWhere(filtroVenda)}
    GROUP BY vp.CodigoProduto, v.CodigoEmpresa
  ) g
  JOIN Produto p ON p.CodigoProduto = g.codigoProduto
  LEFT JOIN Produto_Fabricante fa ON fa.CodigoFabricante = p.CodigoFabricante
  LEFT JOIN Produto_Formula fo ON fo.CodigoFormula = p.CodigoFormula
  LEFT JOIN Produto_Grupo gr ON gr.CodigoGrupo = p.CodigoGrupo
  LEFT JOIN Produto_Sessao se ON se.CodigoSessao = p.CodigoSessao
  ORDER BY p.NomeProduto, g.codigoLoja
`;

/** Dados e estoques por Filial dos produtos em falta que não tiveram venda no período mas passam nos filtros de produto. */
const faltantesSemVendaSql = (n: number, filtroProduto: string, filtroLojasEstoque: string) => {
  const ids = Array.from({ length: n }, (_, i) => `@faltante${i}`).join(", ");
  return `
  SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, p.CodigoProduto AS codigoProduto, LTRIM(RTRIM(p.NomeProduto)) AS nome, p.CodigoBarra AS codigoBarra,
         LTRIM(RTRIM(fa.NomeFabricante)) AS fabricante, LTRIM(RTRIM(fo.NomeFormula)) AS formula, LTRIM(RTRIM(gr.NomeGrupo)) AS grupo, LTRIM(RTRIM(se.NomeSessao)) AS secao,
         ISNULL(pe.CodigoEmpresa, 0) AS codigoLoja, CAST(0 AS float) AS vendida, CAST(pe.Estoque AS float) AS estoque
  FROM Produto p
  LEFT JOIN Produto_Estoque pe ON pe.CodigoProduto = p.CodigoProduto ${filtroLojasEstoque}
  LEFT JOIN Produto_Fabricante fa ON fa.CodigoFabricante = p.CodigoFabricante
  LEFT JOIN Produto_Formula fo ON fo.CodigoFormula = p.CodigoFormula
  LEFT JOIN Produto_Grupo gr ON gr.CodigoGrupo = p.CodigoGrupo
  LEFT JOIN Produto_Sessao se ON se.CodigoSessao = p.CodigoSessao
  WHERE p.Eliminado = 0 AND CONVERT(varchar(36), p.rowguid) IN (${ids}) ${filtroProduto}
  ORDER BY p.NomeProduto, pe.CodigoEmpresa
`;
};

/** Produtos ativos do ERP (`Produto.Eliminado = 0` e `Produto_Estoque.Ativo = 1`) dentro do recorte ativo para incluir itens sem venda no período. */
const ativosSemVendaSql = (filtroProduto: string, filtroLojasEstoque: string) => `
  SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, p.CodigoProduto AS codigoProduto, LTRIM(RTRIM(p.NomeProduto)) AS nome, p.CodigoBarra AS codigoBarra,
         LTRIM(RTRIM(fa.NomeFabricante)) AS fabricante, LTRIM(RTRIM(fo.NomeFormula)) AS formula, LTRIM(RTRIM(gr.NomeGrupo)) AS grupo, LTRIM(RTRIM(se.NomeSessao)) AS secao,
         ISNULL(pe.CodigoEmpresa, 0) AS codigoLoja, CAST(0 AS float) AS vendida, CAST(pe.Estoque AS float) AS estoque
  FROM Produto p
  JOIN Produto_Estoque pe ON pe.CodigoProduto = p.CodigoProduto AND pe.Ativo = 1 ${filtroLojasEstoque}
  LEFT JOIN Produto_Fabricante fa ON fa.CodigoFabricante = p.CodigoFabricante
  LEFT JOIN Produto_Formula fo ON fo.CodigoFormula = p.CodigoFormula
  LEFT JOIN Produto_Grupo gr ON gr.CodigoGrupo = p.CodigoGrupo
  LEFT JOIN Produto_Sessao se ON se.CodigoSessao = p.CodigoSessao
  WHERE p.Eliminado = 0 ${filtroProduto}
  ORDER BY p.NomeProduto, pe.CodigoEmpresa
`;

/** Vendas e compras (entradas de NF) do produto por mês, na janela de `@dataInicio` a `@dataFim`. */
const movimentacaoSql = (filtroVenda: string, filtroCompra: string) => `
  SELECT mes, CAST(SUM(vendida) AS float) AS vendida, CAST(SUM(comprada) AS float) AS comprada
  FROM (
    SELECT CONVERT(varchar(7), v.DataVenda, 120) AS mes, vp.Quantidade AS vendida, NULL AS comprada
    ${vendasFromWhere(filtroVenda)}
    UNION ALL
    SELECT CONVERT(varchar(7), c.DataNota, 120) AS mes, NULL AS vendida, ${UNIDADES_COMPRADAS} AS comprada
    FROM Compra c
    JOIN Compra_Produto cp ON cp.CodigoCompra = c.CodigoCompra
    JOIN Produto p ON p.CodigoProduto = cp.CodigoProduto
    WHERE c.Eliminado = 0 AND c.DataNota >= @dataInicio AND c.DataNota <= @dataFim
      AND CONVERT(varchar(36), p.rowguid) = @produtoId
      ${filtroCompra}
  ) m
  GROUP BY mes
  ORDER BY mes
`;

/** Quantas distribuidoras (as de entrada mais recente) a janela de uma Filial já traz preenchidas. */
const MAX_ENTRADAS_POR_LOJA = 3;
/** As distribuidoras que já deram entrada de NF nos produtos (todo o histórico), por Filial, a mais recente primeiro. */
const entradasSql = (produtos: string) => `
  SELECT produtoId, codigoLoja, codigoFornecedor
  FROM (
    SELECT x.produtoId, x.codigoLoja, x.codigoFornecedor, ROW_NUMBER() OVER (PARTITION BY x.produtoId, x.codigoLoja ORDER BY x.ultima DESC) AS n
    FROM (
      SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, c.CodigoEmpresa AS codigoLoja, f.CodigoFornecedor AS codigoFornecedor, MAX(c.DataNota) AS ultima
      FROM Compra c
      JOIN Compra_Produto cp ON cp.CodigoCompra = c.CodigoCompra
      JOIN Produto p ON p.CodigoProduto = cp.CodigoProduto
      JOIN Fornecedor f ON f.CodigoCadastro = c.CodigoCadastro
      WHERE c.Eliminado = 0 AND CONVERT(varchar(36), p.rowguid) IN (${produtos})
      GROUP BY CONVERT(varchar(36), p.rowguid), c.CodigoEmpresa, f.CodigoFornecedor
    ) x
  ) y
  WHERE y.n <= ${MAX_ENTRADAS_POR_LOJA}
  ORDER BY y.produtoId, y.codigoLoja, y.n`;

/** O valor unitário da última compra (entrada de NF) do produto em cada Filial. */
const ULTIMAS_COMPRAS_SQL = `
  SELECT codigoLoja, CAST(preco AS float) AS preco
  FROM (
    SELECT c.CodigoEmpresa AS codigoLoja, ${PRECO_POR_UNIDADE} AS preco, ROW_NUMBER() OVER (PARTITION BY c.CodigoEmpresa ORDER BY c.DataNota DESC, c.CodigoCompra DESC) AS n
    FROM Compra c
    JOIN Compra_Produto cp ON cp.CodigoCompra = c.CodigoCompra
    JOIN Produto p ON p.CodigoProduto = cp.CodigoProduto
    WHERE c.Eliminado = 0 AND CONVERT(varchar(36), p.rowguid) = @produtoId
  ) x
  WHERE x.n = 1`;

/** O estoque atual do produto em cada Filial, tenha ou não venda no período. */
const ESTOQUES_SQL = `
  SELECT pe.CodigoEmpresa AS codigoLoja, CAST(pe.Estoque AS float) AS estoque
  FROM Produto_Estoque pe
  JOIN Produto p ON p.CodigoProduto = pe.CodigoProduto
  WHERE CONVERT(varchar(36), p.rowguid) = @produtoId`;

const MAX_PRODUTOS_ESTOQUE = 500;
/** Estoque atual por Filial de um lote de produtos, para preencher Filiais sem venda no período. */
const estoquesDosProdutosSql = (n: number, filtroLojasEstoque: string) => {
  const ids = Array.from({ length: n }, (_, i) => `@est${i}`).join(", ");
  return `
  SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, pe.CodigoEmpresa AS codigoLoja, CAST(pe.Estoque AS float) AS estoque
  FROM Produto_Estoque pe
  JOIN Produto p ON p.CodigoProduto = pe.CodigoProduto
  WHERE CONVERT(varchar(36), p.rowguid) IN (${ids}) ${filtroLojasEstoque}`;
};

/** A distribuidora da entrada de NF mais recente de cada produto. */
const ultimosDistribuidoresSql = (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `@dist${i}`).join(", ");
  return `
  SELECT produtoId, ultimoDistribuidor
  FROM (
    SELECT CONVERT(varchar(36), p.rowguid) AS produtoId, LTRIM(RTRIM(cad.Nome)) AS ultimoDistribuidor,
           ROW_NUMBER() OVER (PARTITION BY p.CodigoProduto ORDER BY c.DataNota DESC, c.CodigoCompra DESC) AS n
    FROM Compra c
    JOIN Compra_Produto cp ON cp.CodigoCompra = c.CodigoCompra
    JOIN Produto p ON p.CodigoProduto = cp.CodigoProduto
    JOIN Fornecedor f ON f.CodigoCadastro = c.CodigoCadastro
    JOIN Cadastro cad ON cad.CodigoCadastro = f.CodigoCadastro
    WHERE c.Eliminado = 0 AND CONVERT(varchar(36), p.rowguid) IN (${ids})
  ) x
  WHERE x.n = 1`;
};

/** Nome para o Audit Log; se o ERP falhar, o que se tem (o código), sem barrar a gravação. */
async function nomeDoProduto(client: ErpQuery | undefined, produtoId: string): Promise<string> {
  try {
    const [r] = (await client?.query<{ nome: string | null }>("SELECT LTRIM(RTRIM(p.NomeProduto)) AS nome FROM Produto p WHERE CONVERT(varchar(36), p.rowguid) = @produtoId", { produtoId })) ?? [];
    return r?.nome?.trim() || produtoId;
  } catch {
    return produtoId;
  }
}

async function nomeDaLoja(client: ErpQuery | undefined, codigo: number): Promise<string | null> {
  try {
    return client ? ((await lojasDoErp(client)).find((l) => l.codigo === codigo)?.nome ?? null) : null;
  } catch {
    return null;
  }
}

/** Pedido aberto menos as entradas de NF (`produtoId|codigoLoja` -> quantidade), somado entre os Pedidos confirmados ou parcialmente recebidos. */
export async function aChegarDosPedidos(client: ErpQuery, pedidos: PedidoStore): Promise<Map<string, number>> {
  const total = new Map<string, number>();
  const abertos = (await pedidos.listar()).filter((p) => p.status === "confirmado" || p.status === "parcialmente_recebido");
  const entradas = await entradasDosPedidos(client, abertos);
  for (const pedido of abertos) {
    for (const [chave, falta] of aChegarPorLinha(conferir(pedido, entradas.get(pedido) ?? new Map()))) total.set(chave, (total.get(chave) ?? 0) + falta);
  }
  return total;
}

/** `AAAA-MM-DD` de hoje na hora do ERP. */
const hojeNoErp = () => horaDoErp(new Date().toISOString()).slice(0, 10);
const diaAnterior = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Lançamento de Pedidos: filtros, grade de produtos por Filial e movimentação mensal. Só leitura no ERP. */
export function registerPedidosLancamentoRoutes({ routes, permissions, auth, erpClient, minimos, limites, audit, pedidos, falteiro, vinculos }: PedidosLancamentoRoutesDeps): void {
  const recusa = (c: AuthContext) => (permissions.has(c.get("user")?.permissions, VER.key) ? null : c.json({ error: VER.deniedMessage }, 403));

  routes.get(`${BASE}/contexto`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    try {
      const lojas = await lojasDoErp(client);
      const regras = (await limites.regras()).map((r) => ({ id: r.id, nome: r.nome }));
      const hoje = hojeNoErp();
      const podeGerirFalteiro = permissions.has(c.get("user")?.permissions, GERIR_FALTEIRO.key);
      const lojasFalteiro = podeGerirFalteiro && vinculos ? await lojasDoUsuario({ permissions, vinculos }, c) : null;
      return c.json({
        hoje,
        ontem: diaAnterior(hoje),
        podeEditarMinimos: permissions.has(c.get("user")?.permissions, EDITAR_MINIMOS.key),
        podeGerirFalteiro,
        lojasFalteiro,
        lojas,
        regras,
      });
    } catch (err: unknown) {
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.get(`${BASE}/produtos`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const consulta = ConsultaProdutos.safeParse(c.req.query());
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    const { modo, de, entradas: filtroEntradas, lojas, apenasMinimo, regra: regraId, falteiro: modoFalteiro, incluirSemVenda } = consulta.data;
    const ate = modo === "apartir" ? hojeNoErp() : (consulta.data.ate ?? de);
    const params: Record<string, unknown> = { dataInicio: `${de} 00:00:00`, dataFim: `${ate} 23:59:59` };
    const filtros = [filtroDeLojas("v.CodigoEmpresa", lojas, params)];
    const filtrosProduto: string[] = [];
    // As entradas do Filtro de produtos são
    // unidas por OU, como nas colunas do Desempenho de Vendas: o produto casa com qualquer entrada.
    if (filtroEntradas?.length) {
      const condicoes = idsPorTipo(filtroEntradas, params, "ent").map(([tipo, nomes]) => `${COLUNA_DO_PRODUTO[tipo]} IN (${nomes})`);
      const clausula = `AND (${condicoes.join(" OR ")})`;
      filtros.push(clausula);
      filtrosProduto.push(clausula);
    }
    // A Regra de Limite restringe junto com os outros filtros (E).
    if (regraId) {
      const regra = (await limites.regras()).find((r) => r.id === regraId);
      if (!regra) return c.json({ error: "Regra de Limite não encontrada." }, 404);
      const clausula = `AND ${daLista(regra, params, "regra")}`;
      filtros.push(clausula);
      filtrosProduto.push(clausula);
    }
    try {
      const faltasAtivas = falteiro ? await falteiro.listar() : [];
      const faltasPorProduto = new Map<string, Falta[]>();
      for (const f of faltasAtivas) {
        if (lojas && lojas.length > 0 && f.codigoLoja !== null && !lojas.includes(f.codigoLoja)) continue;
        const lista = faltasPorProduto.get(f.produtoId) ?? [];
        lista.push(f);
        faltasPorProduto.set(f.produtoId, lista);
      }
      if (modoFalteiro === "somente" && faltasPorProduto.size === 0) return c.json([]);
      if (modoFalteiro === "somente") {
        const idsFaltantes = [...faltasPorProduto.keys()];
        idsFaltantes.forEach((id, i) => {
          params[`somenteFalta${i}`] = id;
        });
        const clausulaFaltantes = `AND CONVERT(varchar(36), p.rowguid) IN (${idsFaltantes.map((_, i) => `@somenteFalta${i}`).join(", ")})`;
        filtros.push(clausulaFaltantes);
      }

      const linhas = (await client.query<LinhaVenda>(produtosSql(filtros.join(" ")), params)).filter((l) => {
        if (modoFalteiro === "excluir") return !faltasPorProduto.has(l.produtoId);
        if (modoFalteiro === "somente") return faltasPorProduto.has(l.produtoId);
        return true;
      });
      const definidos = new Map((await minimos.listar()).map((m) => [`${m.produtoId}|${m.codigoLoja}`, m]));
      const chegando = await aChegarDosPedidos(client, pedidos);

      if (modoFalteiro !== "excluir") {
        const idsPresentes = new Set(linhas.map((l) => l.produtoId));
        const idsFaltantesSemVenda = [...faltasPorProduto.keys()].filter((id) => !idsPresentes.has(id));
        if (idsFaltantesSemVenda.length > 0) {
          const paramsFaltantes: Record<string, unknown> = { ...params };
          idsFaltantesSemVenda.forEach((id, i) => {
            paramsFaltantes[`faltante${i}`] = id;
          });
          const filtroLojasEstoque = filtroDeLojas("pe.CodigoEmpresa", lojas, paramsFaltantes);
          const linhasFaltantes = await client.query<LinhaVenda>(
            faltantesSemVendaSql(idsFaltantesSemVenda.length, filtrosProduto.join(" "), filtroLojasEstoque),
            paramsFaltantes,
          );
          linhas.push(...linhasFaltantes);
        }
      }

      if (incluirSemVenda && modoFalteiro !== "somente") {
        const paramsSemVenda: Record<string, unknown> = { ...params };
        const filtrosSemVenda = [...filtrosProduto];
        if (!filtrosSemVenda.length && apenasMinimo) {
          const idsComMinimo = [
            ...new Set(
              [...definidos.values()]
                .filter((d) => d.minimo > 0 && (!lojas?.length || lojas.includes(d.codigoLoja)))
                .map((d) => d.produtoId),
            ),
          ];
          if (idsComMinimo.length > 0) {
            idsComMinimo.forEach((id, i) => {
              paramsSemVenda[`minProd${i}`] = id;
            });
            filtrosSemVenda.push(`AND CONVERT(varchar(36), p.rowguid) IN (${idsComMinimo.map((_, i) => `@minProd${i}`).join(", ")})`);
          } else {
            filtrosSemVenda.push("AND 1 = 0");
          }
        }
        const filtroLojasEstoque = filtroDeLojas("pe.CodigoEmpresa", lojas, paramsSemVenda);
        const linhasAtivos = await client.query<LinhaVenda>(ativosSemVendaSql(filtrosSemVenda.join(" "), filtroLojasEstoque), paramsSemVenda);
        const chavesPresentes = new Set(linhas.map((l) => `${l.produtoId}|${l.codigoLoja}`));
        for (const l of linhasAtivos) {
          if (modoFalteiro === "excluir" && faltasPorProduto.has(l.produtoId)) continue;
          if (chavesPresentes.has(`${l.produtoId}|${l.codigoLoja}`)) continue;
          linhas.push(l);
          chavesPresentes.add(`${l.produtoId}|${l.codigoLoja}`);
        }
      }
      const porProduto = new Map<string, ProdutoLancamento>();
      for (const l of linhas) {
        const vendida = Number(l.vendida) || 0;
        const estoque = Number(l.estoque) || 0;
        const codigoLoja = Number(l.codigoLoja);
        const faltasDoProduto = faltasPorProduto.get(l.produtoId);
        const produto = porProduto.get(l.produtoId) ?? { produtoId: l.produtoId, codigoProduto: l.codigoProduto == null ? null : Number(l.codigoProduto), nome: (l.nome ?? "").trim(), codigoBarra: l.codigoBarra, fabricante: l.fabricante ?? "", formula: l.formula ?? "", grupo: l.grupo ?? "", secao: l.secao ?? "", ultimoDistribuidor: "", vendida: 0, estoque: 0, minimo: 0, sugestao: 0, aChegar: 0, lojas: [], ...(faltasDoProduto?.length ? { faltas: faltasDoProduto } : {}) };
        if (codigoLoja > 0) {
          const definido = definidos.get(`${l.produtoId}|${codigoLoja}`);
          // Sugestão: só apoio ao comprador, nunca negativa.
          const loja = { codigoLoja, vendida, estoque, minimo: definido?.minimo ?? null, maximo: definido?.maximo ?? null, sugestao: Math.max(0, vendida + (definido?.minimo ?? 0) - estoque), aChegar: chegando.get(chaveDaLinha(l.produtoId, codigoLoja)) ?? 0, version: definido?.version ?? 0 };
          produto.vendida += vendida;
          produto.estoque += estoque;
          produto.minimo += loja.minimo ?? 0;
          produto.sugestao += loja.sugestao;
          produto.aChegar += loja.aChegar;
          produto.lojas.push(loja);
        }
        porProduto.set(l.produtoId, produto);
      }
      const adicionarLojaSemVenda = (produto: ProdutoLancamento, codigoLoja: number, estoque: number) => {
        if (!(codigoLoja > 0) || produto.lojas.some((l) => l.codigoLoja === codigoLoja)) return;
        const definido = definidos.get(`${produto.produtoId}|${codigoLoja}`);
        const sugestao = Math.max(0, (definido?.minimo ?? 0) - estoque);
        const aChegar = chegando.get(chaveDaLinha(produto.produtoId, codigoLoja)) ?? 0;
        produto.lojas.push({
          codigoLoja,
          vendida: 0,
          estoque,
          minimo: definido?.minimo ?? null,
          maximo: definido?.maximo ?? null,
          sugestao,
          aChegar,
          version: definido?.version ?? 0,
        });
        produto.estoque += estoque;
        produto.minimo += definido?.minimo ?? 0;
        produto.sugestao += sugestao;
        produto.aChegar += aChegar;
      };

      // Preenche o estoque atual das Filiais que não tiveram venda no período e o último distribuidor de cada produto.
      const idsProdutos = [...porProduto.keys()];
      for (let i = 0; i < idsProdutos.length; i += MAX_PRODUTOS_ESTOQUE) {
        const lote = idsProdutos.slice(i, i + MAX_PRODUTOS_ESTOQUE);
        const paramsEst: Record<string, unknown> = {};
        const paramsDist: Record<string, unknown> = {};
        lote.forEach((id, idx) => {
          paramsEst[`est${idx}`] = id;
          paramsDist[`dist${idx}`] = id;
        });
        const filtroLojasEstoque = filtroDeLojas("pe.CodigoEmpresa", lojas, paramsEst);
        const [linhasEst, linhasDist] = await Promise.all([
          client.query<{ produtoId: string; codigoLoja: number; estoque: number | null }>(
            estoquesDosProdutosSql(lote.length, filtroLojasEstoque),
            paramsEst,
          ),
          client.query<{ produtoId: string; ultimoDistribuidor: string | null }>(
            ultimosDistribuidoresSql(lote.length),
            paramsDist,
          ),
        ]);
        for (const e of linhasEst) {
          const produto = porProduto.get(e.produtoId);
          if (produto) adicionarLojaSemVenda(produto, Number(e.codigoLoja), Number(e.estoque) || 0);
        }
        for (const d of linhasDist) {
          const produto = porProduto.get(d.produtoId);
          if (produto) produto.ultimoDistribuidor = d.ultimoDistribuidor?.trim() || "";
        }
      }

      // A Filial com mínimo gravado mas sem venda nem linha em Produto_Estoque entra com o que está gravado (e a version dele),
      // senão a grade a mostraria vazia e a próxima edição seria recusada como conflito.
      for (const produto of porProduto.values()) {
        for (const d of definidos.values()) {
          if (d.produtoId !== produto.produtoId) continue;
          if (lojas && lojas.length > 0 && !lojas.includes(d.codigoLoja)) continue;
          adicionarLojaSemVenda(produto, d.codigoLoja, 0);
        }
        produto.lojas.sort((a, b) => a.codigoLoja - b.codigoLoja);
      }
      const todos = [...porProduto.values()];
      return c.json(apenasMinimo ? todos.filter((p) => p.lojas.some((l) => (l.minimo ?? 0) > 0)) : todos);
    } catch (err: unknown) {
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.get(`${BASE}/estoques`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const produtoId = c.req.query("produtoId") ?? "";
    if (!produtoId || produtoId.length > 36) return c.json({ error: "Informe o produto." }, 400);
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    try {
      const linhas = await client.query<{ codigoLoja: number; estoque: number | null }>(ESTOQUES_SQL, { produtoId });
      return c.json(linhas.map((l) => ({ codigoLoja: Number(l.codigoLoja), estoque: Number(l.estoque) || 0 })));
    } catch (err: unknown) {
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.get(`${BASE}/movimentacao`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const consulta = ConsultaMovimentacao.safeParse(c.req.query());
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    const { produtoId, lojas } = consulta.data;
    const hoje = hojeNoErp();
    const [ano = 0, mes = 1] = hoje.split("-").map(Number);
    const inicio = new Date(Date.UTC(ano, mes - MESES_DA_MOVIMENTACAO, 1)).toISOString().slice(0, 10);
    const params: Record<string, unknown> = { dataInicio: `${inicio} 00:00:00`, dataFim: `${hoje} 23:59:59`, produtoId };
    const filtroVenda = `AND CONVERT(varchar(36), p.rowguid) = @produtoId ${filtroDeLojas("v.CodigoEmpresa", lojas, params)}`;
    const filtroCompra = filtroDeLojas("c.CodigoEmpresa", lojas, params);
    try {
      const linhas = await client.query<LinhaMes>(movimentacaoSql(filtroVenda, filtroCompra), params);
      return c.json(linhas.map((l) => ({ mes: l.mes, vendida: Number(l.vendida) || 0, comprada: Number(l.comprada) || 0 })));
    } catch (err: unknown) {
      // A tela só mostra "ERP indisponível"; o motivo real (ex.: coluna inexistente) fica no log do servidor.
      console.error("Pedidos: falha na movimentação mensal do ERP.", err);
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.get(`${BASE}/ultimas-compras`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const consulta = ConsultaUltimasCompras.safeParse(c.req.query());
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    try {
      const linhas = await client.query<{ codigoLoja: number; preco: number | null }>(ULTIMAS_COMPRAS_SQL, { produtoId: consulta.data.produtoId });
      return c.json(linhas.map((l) => ({ codigoLoja: Number(l.codigoLoja), preco: Number(l.preco) || 0 })));
    } catch (err: unknown) {
      console.error("Pedidos: falha na última compra do ERP.", err);
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.get(`${BASE}/entradas`, auth, async (c: AuthContext) => {
    const negado = recusa(c);
    if (negado) return negado;
    const consulta = ConsultaEntradas.safeParse(c.req.query());
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    const { produtoIds } = consulta.data;
    const params: Record<string, unknown> = {};
    produtoIds.forEach((id, i) => {
      params[`p${i}`] = id;
    });
    try {
      const linhas = await client.query<{ produtoId: string; codigoLoja: number; codigoFornecedor: number }>(entradasSql(produtoIds.map((_, i) => `@p${i}`).join(", ")), params);
      return c.json(linhas.map((l) => ({ produtoId: l.produtoId, codigoLoja: Number(l.codigoLoja), codigoFornecedor: Number(l.codigoFornecedor) })));
    } catch (err: unknown) {
      console.error("Pedidos: falha nas entradas de NF do ERP.", err);
      return c.json(erroDoErp(err), 503);
    }
  });

  routes.put(`${BASE}/minimos`, auth, async (c: AuthContext) => {
    if (!permissions.has(c.get("user")?.permissions, EDITAR_MINIMOS.key)) return c.json({ error: EDITAR_MINIMOS.deniedMessage }, 403);
    const lido = EdicaoMinimo.safeParse(await c.req.json().catch(() => null));
    if (!lido.success) return recusaDeValidacao(c, lido.error);
    const { produtoId, codigoLoja, version, ...valores } = lido.data;
    const anterior = (await minimos.listar()).find((m) => m.produtoId === produtoId && m.codigoLoja === codigoLoja) ?? null;
    const gravado = await minimos.definir(produtoId, codigoLoja, valores, version);
    if (!gravado) return c.json(MINIMOS_DESATUALIZADOS, 409);
    const client = erpClient();
    const [produto, nomeLoja] = await Promise.all([nomeDoProduto(client, produtoId), nomeDaLoja(client, codigoLoja)]);
    await audit.record({
      plugin: PEDIDOS_PLUGIN,
      action: PEDIDOS_MINIMOS_ACTION,
      actor: ator(c),
      target: { type: PEDIDOS_MINIMOS_TARGET, id: `${produtoId}:${codigoLoja}` },
      attributes: { ...valores, produto, codigoLoja, nomeLoja, anterior: anterior && { minimo: anterior.minimo, maximo: anterior.maximo } },
    });
    return c.json(gravado);
  });
}
