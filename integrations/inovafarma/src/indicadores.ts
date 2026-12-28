/** Se o % Atingido cresce com o Realizado (`maior`) ou cai (`menor`, como o CMV %). */
export type Direcao = "maior" | "menor";

/**
 * Unidade dos valores do Indicador (Realizado e Alvo): `percentual` em pontos (30 = 30%),
 * `reais` em centavos e `quantidade` em unidades.
 */
export type Unidade = "percentual" | "reais" | "quantidade";

export interface Indicador {
  id: string;
  nome: string;
  direcao: Direcao;
  unidade: Unidade;
  /** Quando menor é melhor e zero é o melhor resultado (ex.: Desconto), não falta de vendas (ex.: CMV). */
  zeroEhResultado?: boolean;
  /** Valor vendido em R$: pode ser Sem Alvo e base do Percentual. */
  valorVendido?: boolean;
  /** Nome da unidade nas quantidades (ex.: "40 incentivos"); sem ele, "un.". */
  substantivo?: string;
  /** O Tipo de Meta define o que é medido numa Lista de Produtos própria. */
  lista?: boolean;
  /** O Realizado cresce a cada dia trabalhado (não é média nem %): o Alvo pode diminuir com as Férias. */
  acumula?: boolean;
  /** Aceita Alvo zero (ex.: nenhuma ocorrência). */
  aceitaZero?: boolean;
}

type Extras = Partial<Pick<Indicador, "direcao" | "zeroEhResultado" | "valorVendido" | "substantivo" | "lista" | "acumula" | "aceitaZero">>;

const indicador = <const I extends string>(id: I, nome: string, unidade: Unidade, extras: Extras = {}) => ({
  id,
  nome,
  unidade,
  direcao: "maior" as Direcao,
  ...extras,
});

const VENDIDO = { valorVendido: true, acumula: true } as const;

/** Indicadores fixos do Plugin: o cliente não cria Indicador, só escolhe um destes no Tipo de Meta. */
export const INDICADORES = [
  indicador("venda-liquida", "Venda Líquida", "reais", VENDIDO),
  indicador("desconto-percent", "Desconto %", "percentual", { direcao: "menor", zeroEhResultado: true }),
  indicador("desconto-valor", "Desconto em R$", "reais", { direcao: "menor", zeroEhResultado: true, acumula: true }),
  indicador("cmv", "CMV %", "percentual", { direcao: "menor" }),
  indicador("ticket-medio", "Ticket Médio", "reais"),
  indicador("vendas-cadastro-qtd", "Qtd. de Vendas com Cadastro", "quantidade", { substantivo: "vendas", acumula: true }),
  indicador("vendas-cadastro-percent", "% de Vendas com Cadastro", "percentual"),
  indicador("pre-vencidos", "Pré-vencidos vendidos", "quantidade", { substantivo: "pré-vencidos", acumula: true }),
  indicador("lista-produtos", "Lista de Produtos", "quantidade", { lista: true, acumula: true }),
  indicador("avaliacoes", "Avaliações (Saldo)", "reais"),
  indicador("pontualidade", "Pontualidade (Ocorrências)", "quantidade", { direcao: "menor", zeroEhResultado: true, aceitaZero: true, substantivo: "ocorrências" }),
] as const satisfies readonly Indicador[];

export type IndicadorId = (typeof INDICADORES)[number]["id"];

export const INDICADOR_IDS = INDICADORES.map((i) => i.id) as [IndicadorId, ...IndicadorId[]];

export const indicadorPorId = (id: IndicadorId): Indicador => {
  const indicador = INDICADORES.find((i) => i.id === id);
  if (!indicador) throw new Error(`Indicador desconhecido: ${id}`);
  return indicador;
};

/**
 * % Atingido: Realizado ÷ Alvo; quando menor é melhor, Alvo ÷ Realizado (ficar abaixo do Alvo passa de 100%).
 * Quando menor é melhor, Realizado zero é falta de vendas, não o melhor resultado: % Atingido 0.
 * A interface nunca mostra essa conta.
 */
export function atingimento(indicador: Indicador, realizado: number, alvo: number): number {
  if (indicador.direcao === "menor") return realizado > 0 ? (alvo / realizado) * 100 : indicador.zeroEhResultado ? Infinity : 0;
  return alvo > 0 ? (realizado / alvo) * 100 : 0;
}

/** Valor do Indicador que dá o % Atingido pedido, para mostrar as regras na unidade do Indicador. */
export const valorNoAtingimento = (indicador: Indicador, alvo: number, pct: number): number =>
  indicador.direcao === "menor" ? alvo / (pct / 100) : alvo * (pct / 100);

const numero = (n: number, max = 2) => n.toLocaleString("pt-BR", { maximumFractionDigits: max });

/** R$ a partir de centavos, com espaço comum (sem o espaço fino do Intl) para caber em texto e Log Entry. */
export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");

export const porcentagem = (pct: number) => `${numero(pct)}%`;

/** Um valor na unidade do Indicador, como a tela mostra (30%, R$ 50,00, 200). */
export function formatarValor(indicador: Indicador, valor: number): string {
  switch (indicador.unidade) {
    case "percentual":
      return porcentagem(valor);
    case "reais":
      return reais(Math.round(valor));
    default:
      return numero(valor);
  }
}

/** Nome do valor a atingir: o que é teto (menor é melhor) se chama Limite. */
export const nomeDoAlvo = (indicador: Pick<Indicador, "id" | "direcao">): string =>
  indicador.id === "avaliacoes" ? "Valor inicial" : indicador.direcao === "menor" ? "Limite" : "Alvo";

/** O que impede um valor de ser Alvo (ou ponto de Faixa) do Indicador; null se é válido. */
export function problemaNoValor(indicador: Indicador, valor: number, nome = nomeDoAlvo(indicador)): string | null {
  if (!Number.isFinite(valor) || valor < 0 || (valor === 0 && !indicador.aceitaZero)) return `${nome}: informe um valor ${indicador.aceitaZero ? "a partir de zero" : "maior que zero"}.`;
  if (indicador.unidade === "quantidade" && !Number.isInteger(valor)) return `${nome}: informe um número inteiro.`;
  if (indicador.unidade === "percentual" && valor > 100) return `${nome}: informe no máximo 100%.`;
  return null;
}

/** Valor na unidade do Indicador, com "un." nas quantidades (ex.: "40 un.", "R$ 50,00"). */
export const comUnidade = (indicador: Indicador, valor: number) => `${formatarValor(indicador, valor)}${indicador.unidade === "quantidade" ? " un." : ""}`;
