import { lazy, useState, useEffect, useCallback, useMemo, type ComponentType, type ReactNode } from "react";
import { TrendingUp, RefreshCw, Eye, Store, Users, DollarSign, Award, AlertCircle, MoreHorizontal, Package, Pill, Plus, SlidersHorizontal, PackageX, ClipboardCheck, PackageSearch, ShoppingCart, Target, CalendarDays, Clock, RotateCcw } from "lucide-react";
import { DateRangePicker } from "@platform/ui/components/date-range-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@platform/ui/components/select";
import { Button } from "@platform/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@platform/ui/components/dropdown-menu";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { Badge } from "@platform/ui/components/badge";
import { Alert, AlertDescription, AlertTitle } from "@platform/ui/components/alert";
import { Grid, KpiCard, Show, Spin, Stack, Text } from "@platform/ui/components/layout";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { defineWebModule } from "@platform/ui/contracts/module";
import { formatCurrency, formatDecimal, formatNumber, formatDate, formatPercent } from "@platform/ui/lib/format";
import { apiFetch } from "@platform/ui/lib/api";
import { useUi } from "@platform/ui/imperative/provider";
import { WindowActions, WindowCancelButton, useWindow } from "@platform/ui/imperative/use-window";
import type { Trend } from "@platform/ui/components/trend";
import { abrirColuna, ColunasDesempenhoWindow } from "./colunas-desempenho-window";
import { MEDIDA_LABEL, MEDIDAS_COLUNA, type ColunaDesempenho, type MedidaColuna } from "./colunas-desempenho";
import { ColaboradoresPendentesBadge } from "./colaboradores-badge";
import { colaboradoresTotals, colaboradoresTotalsCompare } from "./colaboradores-totals";
import { SeletorPeriodo, usePeriodoSelecionado } from "./periodo-selecionado";
import { previousClosingPeriodRange, type ClosingPeriod } from "./previous-closing-period";
import { API } from "./inovafarma-api";
import { paraDia, paraIso } from "./datas";

// Telas carregadas sob demanda (code-splitting): o chunk só é baixado quando a rota é aberta.
const lazyPage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): ComponentType =>
  lazy<ComponentType>(async () => ({ default: (await load())[name] }));
const ColaboradoresPage = lazyPage(() => import("./colaboradores-page"), "ColaboradoresPage");
const AvaliacoesPage = lazyPage(() => import("./avaliacoes-page"), "AvaliacoesPage");
const FeriasPage = lazyPage(() => import("./ferias-page"), "FeriasPage");
const PontualidadePage = lazyPage(() => import("./pontualidade-page"), "PontualidadePage");
const PreVencidosPage = lazyPage(() => import("./pre-vencidos-page"), "PreVencidosPage");
const FuroEstoquePage = lazyPage(() => import("./furo-estoque-page"), "FuroEstoquePage");
const MetasPage = lazyPage(() => import("./metas-page"), "MetasPage");
const PedidosPage = lazyPage(() => import("./pedidos-page"), "PedidosPage");

interface Loja {
  codigoEmpresa: number;
  nome: string;
}

/** Escopo do relatório; o servidor decide quais o Usuário tem (Permission e vínculo). */
type Visualizacao = "geral" | "loja" | "individual";

interface VisualizacaoDisponivel {
  id: Visualizacao;
  /** Filiais que a Visualização permite filtrar; vazio em Individual. */
  lojas: Loja[];
}

const VISUALIZACAO_LABEL: Record<Visualizacao, string> = { geral: "Geral", loja: "Filial", individual: "Individual" };

/** O que a Filial escolhida filtra: as vendas feitas nela, ou os Colaboradores vinculados a ela com as vendas deles em todas as Filiais. */
type FiltrarPor = "vendas" | "colaboradores";
const FILTRAR_POR_LABEL: Record<FiltrarPor, string> = { vendas: "Vendas da Filial", colaboradores: "Colaboradores da Filial" };

const SEM_VISUALIZACAO = "Seu perfil não possui nenhuma visualização disponível.";

/** Uma coluna personalizada do Desempenho de Vendas, com as medidas dela (R$ em reais); o servidor decide quais existem. */
interface ColunaMedidas {
  id: string;
  nome: string;
  /** As medidas que a coluna mostra, escolhidas por quem a criou. */
  mostra: MedidaColuna[];
  quantidade: number;
  valor: number;
  cmv: number;
  cmvPercent: number;
  ticketMedio: number;
  participacaoPercent: number;
}

const FORMATO_TREND: Record<MedidaColuna, Trend["format"]> = { quantidade: "number", valor: "currency", participacaoPercent: "percent", cmv: "currency", cmvPercent: "percent", ticketMedio: "currency" };

/** O que o cartão de uma coluna mostra em destaque: o valor vendido; sem ele, a primeira medida que a coluna escolheu. */
function destaqueDoCartao(c: ColunaMedidas): { medida: MedidaColuna; texto: string } {
  const medida = c.mostra.includes("valor") ? "valor" : (MEDIDAS_COLUNA.find((m) => c.mostra.includes(m)) ?? "valor");
  const v = c[medida];
  return { medida, texto: medida === "valor" || medida === "cmv" || medida === "ticketMedio" ? formatCurrency(v) : medida === "quantidade" ? formatNumber(v) : formatPercent(v) };
}

interface ColaboradorItem {
  codigoColaborador: number;
  nomeColaborador: string;
  quantidadeVendas: number;
  totalBruto: number;
  totalDesconto: number;
  descontoPercent: number;
  totalLiquido: number;
  totalCmv: number;
  cmvPercent: number;
  ticketMedio: number;
  participacaoPercent: number;
  cadastroPercent: number;
  colunas: ColunaMedidas[];
}

interface ResumoVendas {
  totalVendasGeral: number;
  totalLiquidoGeral: number;
  totalBrutoGeral: number;
  totalDescontoGeral: number;
  descontoPercentGeral: number;
  totalCmvGeral: number;
  cmvPercentGeral: number;
  cadastroPercentGeral: number;
  totalColaboradores: number;
  colunas: ColunaMedidas[];
}

interface RelatorioVendas {
  resumo: ResumoVendas;
  colaboradores: ColaboradorItem[];
}

/** Relatório do Período anterior, base das comparações dos KPIs e da tabela. */
interface Anterior {
  label: string;
  resumo: ResumoVendas;
  colaboradores: Map<number, ColaboradorItem>;
}

/** Colunas e KPIs em que subir é ruim (`down`) ou só acompanha as vendas (`neutral`). */
const FAVORABLE = {
  totalDesconto: "down",
  descontoPercent: "down",
  totalCmv: "neutral",
  cmvPercent: "down",
} satisfies Partial<Record<keyof ColaboradorItem, Trend["favorable"]>>;
const favorableByColumn: Partial<Record<string, Trend["favorable"]>> = FAVORABLE;

const ticketMedio = (r: ResumoVendas) => (r.totalVendasGeral > 0 ? r.totalLiquidoGeral / r.totalVendasGeral : 0);

/** Data local de hoje em `YYYY-MM-DD`. */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Compara cada coluna numérica com o mesmo Colaborador no Período anterior. */
function withComparison(cols: DataTableColumn<ColaboradorItem>[], anterior: Anterior | null): DataTableColumn<ColaboradorItem>[] {
  if (!anterior) return cols;
  return cols.map((col) => {
    const value = col.value;
    if (!col.format || !value) return col;
    return {
      ...col,
      compare: (r) => {
        const previous = anterior.colaboradores.get(r.codigoColaborador);
        return previous && { previous: Number(value(previous)), label: anterior.label, favorable: favorableByColumn[col.key] };
      },
    };
  });
}

const columns: DataTableColumn<ColaboradorItem>[] = [
  {
    key: "codigoColaborador",
    label: "Cód.",
    tooltip: "Código do Colaborador no ERP.",
    value: (r) => r.codigoColaborador,
    sortable: true,
    searchable: true,
    cellClassName: "font-mono text-xs w-20",
  },
  {
    key: "nomeColaborador",
    label: "Colaborador",
    tooltip: "Colaborador que vendeu o item.",
    value: (r) => r.nomeColaborador,
    sortable: true,
    searchable: true,
    nowrap: true,
    cellClassName: "font-medium",
  },
  {
    key: "quantidadeVendas",
    label: "Qtd. Vendas",
    tooltip: "Vendas distintas com ao menos um item do Colaborador.",
    value: (r) => r.quantidadeVendas,
    format: "number",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "totalBruto",
    label: "Total Bruto (R$)",
    tooltip: "Soma dos itens vendidos, antes dos descontos.",
    value: (r) => r.totalBruto,
    format: "decimal",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "totalDesconto",
    label: "Descontos (R$)",
    tooltip: "Soma dos descontos concedidos nos itens.",
    value: (r) => r.totalDesconto,
    format: "decimal",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "descontoPercent",
    label: "Descontos (%)",
    tooltip: "Descontos divididos pelo Total Bruto.",
    value: (r) => r.descontoPercent,
    format: "percent",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "totalLiquido",
    label: "Total Líquido (R$)",
    tooltip: "Total Bruto menos os descontos.",
    value: (r) => r.totalLiquido,
    format: "decimal",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono font-semibold",
  },
  {
    key: "totalCmv",
    label: "CMV (R$)",
    tooltip: "Custo das mercadorias vendidas: quantidade × preço de custo.",
    value: (r) => r.totalCmv,
    format: "decimal",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "cmvPercent",
    label: "CMV (%)",
    tooltip: "CMV dividido pelo Total Líquido.",
    value: (r) => r.cmvPercent,
    format: "percent",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "ticketMedio",
    label: "Ticket Médio (R$)",
    tooltip: "Total Líquido dividido pela quantidade de vendas.",
    value: (r) => r.ticketMedio,
    format: "decimal",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "participacaoPercent",
    label: "Vendas (%)",
    tooltip: "Participação do Colaborador no Total Líquido geral.",
    value: (r) => r.participacaoPercent,
    format: "percent",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
  {
    key: "cadastroPercent",
    label: "Cadastros (%)",
    tooltip: "Vendas com cliente cadastrado divididas pela quantidade de vendas. Vendas para \"CONSUMIDOR\" não contam.",
    value: (r) => r.cadastroPercent,
    format: "percent",
    sortable: true,
    firstSort: "desc",
    cellClassName: "text-right font-mono",
  },
];

/** As medidas de uma coluna personalizada, na ordem da tabela. */
const FORMATO_MEDIDA: Record<MedidaColuna, "number" | "decimal" | "percent"> = {
  quantidade: "number",
  valor: "decimal",
  participacaoPercent: "percent",
  cmv: "decimal",
  cmvPercent: "percent",
  ticketMedio: "decimal",
};
const DICA_MEDIDA: Record<MedidaColuna, string> = {
  quantidade: "unidades vendidas.",
  valor: "valor líquido vendido.",
  participacaoPercent: "participação no Total Líquido geral.",
  cmv: "custo das mercadorias vendidas da coluna.",
  cmvPercent: "CMV dividido pelo valor vendido.",
  ticketMedio: "valor por venda com item da coluna.",
};

/** Colunas da tabela de uma coluna personalizada: as medidas que ela escolheu, agrupadas pelo nome dela. */
function colunasPersonalizadas(colunas: ColunaMedidas[]): DataTableColumn<ColaboradorItem>[] {
  const medida = (r: ColaboradorItem, id: string) => r.colunas.find((c) => c.id === id);
  return colunas.flatMap(({ id, nome, mostra }): DataTableColumn<ColaboradorItem>[] =>
    MEDIDAS_COLUNA.filter((m) => mostra.includes(m)).map((key) => {
      const format = FORMATO_MEDIDA[key];
      return {
        key: `${id}-${key}`,
        label: MEDIDA_LABEL[key],
        group: nome,
        tooltip: `${nome}: ${DICA_MEDIDA[key]}`,
        value: (r) => medida(r, id)?.[key] ?? 0,
        render: (r) => {
          const v = medida(r, id)?.[key] ?? 0;
          return v === 0 ? "-" : format === "number" ? formatNumber(v) : format === "percent" ? formatPercent(v) : formatDecimal(v);
        },
        format,
        sortable: true,
        firstSort: "desc",
        cellClassName: "text-right font-mono",
      };
    }),
  );
}

/** Colunas que cada Cartão de resumo do Desempenho de Vendas liga ou desliga na tabela. */
const COLUNAS_FIXAS_DO_CARTAO: Record<string, readonly string[]> = {
  vendas: ["quantidadeVendas"],
  bruto: ["totalBruto"],
  descontos: ["totalDesconto"],
  descontosPercent: ["descontoPercent"],
  liquido: ["totalLiquido"],
  cmv: ["totalCmv"],
  cmvPercent: ["cmvPercent"],
  ticket: ["ticketMedio"],
  cadastros: ["cadastroPercent"],
};
const COLUNAS_PERSONALIZADAS_DO_CARTAO = (colunas: ColunaMedidas[]): Record<string, readonly string[]> =>
  Object.fromEntries(colunas.map((c) => [c.id, c.mostra.map((m) => `${c.id}-${m}`)]));
type CartaoColuna = string;
const CARTOES_KEY = "inovafarma:vendas:cartoes-ocultos";

/** Os Cartões que o Usuário desligou: uma coluna nova começa ligada. */
function lerOcultos(): CartaoColuna[] {
  try {
    const salvo: unknown = JSON.parse(localStorage.getItem(CARTOES_KEY) ?? "null");
    if (Array.isArray(salvo)) return salvo.filter((c): c is string => typeof c === "string");
  } catch {
    // sem armazenamento ou valor inválido: todas as colunas
  }
  return [];
}

/** Intervalo de datas em `AAAA-MM-DD`. */
interface Intervalo {
  de: string;
  ate: string;
}

interface Filtros {
  periodId: string;
  loja: string;
  /** Só vale com uma Filial escolhida, fora da Visualização Individual. */
  filtrarPor: FiltrarPor;
  visualizacao: Visualizacao;
  /** Datas escolhidas pelo Usuário; `null` usa as do Período selecionado. */
  intervalo: Intervalo | null;
}

const lojaLabel = (lojas: Loja[], loja: string, visualizacao: Visualizacao = "geral") =>
  loja === "all" ? (visualizacao === "loja" ? "Todas as minhas Filiais" : "Todas as Filiais") : lojas.find((l) => String(l.codigoEmpresa) === loja)?.nome || `Filial ${loja}`;

function StatusBadge({ status }: { status: ClosingPeriod["status"] }) {
  return (
    <Badge variant={status === "open" ? "secondary" : "outline"}>
      {status === "open" ? "Aberto" : status === "closed" ? "Fechado" : "Cancelado"}
    </Badge>
  );
}

/** Campo de filtro: rótulo com ícone acima do controle. */
function FiltroSelect({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <Stack gap="field" grow narrow>
      <Stack direction="row" align="center" gap="field" iconSize="sm">
        {icon}
        <Text variant="caption" tone="muted" weight="medium">
          {label}
        </Text>
      </Stack>
      {children}
    </Stack>
  );
}

/** Seletores de Visualização e Filial (o Período de Fechamento fica na barra global), na barra do desktop e no drawer do celular. */
function FiltrosCampos({
  visualizacoes,
  periodo,
  value,
  onChange,
}: {
  visualizacoes: VisualizacaoDisponivel[];
  /** Datas do Período selecionado: o intervalo parte delas e volta a elas quando é limpo. */
  periodo: Intervalo | null;
  value: Filtros;
  onChange: (next: Filtros) => void;
}) {
  const lojas = visualizacoes.find((v) => v.id === value.visualizacao)?.lojas ?? [];
  const datas = value.intervalo ?? periodo;
  return (
    <>
      {periodo && (
        <FiltroSelect icon={<CalendarDays />} label="Datas">
          <DateRangePicker
            value={datas ? { from: paraDia(datas.de), to: paraDia(datas.ate) } : undefined}
            onChange={(r) => {
              const de = paraIso(r?.from);
              const ate = paraIso(r?.to);
              // Intervalo incompleto ou igual ao do Período volta a seguir o Período.
              const intervalo = de && ate && (de !== periodo.de || ate !== periodo.ate) ? { de, ate } : null;
              onChange({ ...value, intervalo });
            }}
          />
        </FiltroSelect>
      )}

      {visualizacoes.length > 0 && (
        <FiltroSelect icon={<Eye />} label="Visualização">
          <Select value={value.visualizacao} onValueChange={(val) => val && onChange({ ...value, visualizacao: val as Visualizacao, loja: "all", filtrarPor: "vendas" })}>
            <SelectTrigger>
              <SelectValue>{VISUALIZACAO_LABEL[value.visualizacao]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {visualizacoes.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {VISUALIZACAO_LABEL[v.id]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FiltroSelect>
      )}

      {value.visualizacao !== "individual" && (
        <FiltroSelect icon={<Store />} label="Filial">
          <Select value={value.loja} onValueChange={(val) => val && onChange({ ...value, loja: val, filtrarPor: val === "all" ? "vendas" : value.filtrarPor })}>
            <SelectTrigger>
              <SelectValue placeholder="Todas as Filiais">{lojaLabel(lojas, value.loja, value.visualizacao)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{lojaLabel(lojas, "all", value.visualizacao)}</SelectItem>
              {lojas.map((l) => (
                <SelectItem key={l.codigoEmpresa} value={String(l.codigoEmpresa)}>
                  {l.codigoEmpresa} - {l.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FiltroSelect>
      )}

      {value.visualizacao !== "individual" && value.loja !== "all" && (
        <FiltroSelect icon={<Users />} label="Filtrar por">
          <Select value={value.filtrarPor} onValueChange={(val) => val && onChange({ ...value, filtrarPor: val as FiltrarPor })}>
            <SelectTrigger>
              <SelectValue>{FILTRAR_POR_LABEL[value.filtrarPor]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(FILTRAR_POR_LABEL) as FiltrarPor[]).map((f) => (
                <SelectItem key={f} value={f}>
                  {FILTRAR_POR_LABEL[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FiltroSelect>
      )}
    </>
  );
}

/** Filtros no drawer do celular: só valem ao tocar em Aplicar, para não consultar o ERP a cada troca. */
function FiltrosDrawer({ visualizacoes, periodo, initial }: { visualizacoes: VisualizacaoDisponivel[]; periodo: Intervalo | null; initial: Filtros }) {
  const { resolve } = useWindow<Filtros>();
  const [draft, setDraft] = useState(initial);
  return (
    <>
      <FiltrosCampos visualizacoes={visualizacoes} periodo={periodo} value={draft} onChange={setDraft} />
      <WindowActions>
        <WindowCancelButton />
        <Button onClick={() => resolve(draft)}>Aplicar</Button>
      </WindowActions>
    </>
  );
}

export function VendasComissoesPage() {
  const ui = useUi();
  const [periods, setPeriods] = useState<ClosingPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = usePeriodoSelecionado(periods);
  // null enquanto carrega; vazio quando o Usuário não tem nenhuma Visualização disponível.
  const [visualizacoes, setVisualizacoes] = useState<VisualizacaoDisponivel[] | null>(null);
  const [visualizacao, setVisualizacao] = useState<Visualizacao>("geral");
  const [selectedLoja, setSelectedLoja] = useState<string>("all");
  const [filtrarPor, setFiltrarPor] = useState<FiltrarPor>("vendas");
  const [intervalo, setIntervalo] = useState<Intervalo | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [resumo, setResumo] = useState<ResumoVendas | null>(null);
  const [colaboradores, setColaboradores] = useState<ColaboradorItem[]>([]);
  const [anterior, setAnterior] = useState<Anterior | null>(null);
  const [podeGerenciarColunas, setPodeGerenciarColunas] = useState(false);

  // Carrega lista de períodos de fechamento e filiais
  useEffect(() => {
    async function initFilters() {
      // Períodos e Visualizações vêm da mesma rota, que não exige a Permission de ler o Fechamento: se falhar, a falha aparece na tela, não some.
      const contexto = await apiFetch<{ periodos: ClosingPeriod[]; visualizacoes: VisualizacaoDisponivel[]; podeGerenciarColunas?: boolean }>(`${API}/relatorios/vendas-colaborador/visualizacoes`).catch((err: unknown) => {
        setError(`Não foi possível carregar os Períodos de Fechamento e as Visualizações: ${err instanceof Error ? err.message : "erro desconhecido"}`);
        return { periodos: [] as ClosingPeriod[], visualizacoes: [] as VisualizacaoDisponivel[], podeGerenciarColunas: false };
      });
      const { periodos, visualizacoes: visualizacoesData } = contexto;

      setPeriods(periodos);
      setPodeGerenciarColunas(Boolean(contexto.podeGerenciarColunas));
      setVisualizacoes(visualizacoesData);
      // A mais ampla que o Usuário tem; o servidor entrega em ordem Geral, Filial, Individual.
      if (visualizacoesData[0]) setVisualizacao(visualizacoesData[0].id);
      else setLoading(false);

      if (periodos.length === 0) setLoading(false);
    }
    void initFilters();
  }, []);

  const selectedPeriod = periods.find((p) => p.id === selectedPeriodId);
  const periodo = selectedPeriod ? { de: selectedPeriod.startDate, ate: selectedPeriod.endDate } : null;
  // Datas escolhidas desvinculam o relatório do Período: sem status nem comparação com o Período anterior.
  const datas = intervalo ?? periodo;
  const dataInicio = datas?.de;
  const dataFim = datas?.ate;
  const personalizado = intervalo !== null;

  // Trocar de Período volta às datas dele, no mesmo render: nenhuma consulta sai com as datas antigas.
  const [periodoDoIntervalo, setPeriodoDoIntervalo] = useState(selectedPeriodId);
  if (periodoDoIntervalo !== selectedPeriodId) {
    setPeriodoDoIntervalo(selectedPeriodId);
    setIntervalo(null);
  }

  const fetchRelatorio = useCallback(async () => {
    if (!selectedPeriod || !dataInicio || !dataFim || !visualizacoes?.length) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fetchVendas = (dataInicio: string, dataFim: string) => {
        const params = new URLSearchParams({ dataInicio, dataFim, visualizacao });
        if (visualizacao !== "individual" && selectedLoja !== "all") {
          params.append("codigoEmpresa", selectedLoja);
          if (filtrarPor === "colaboradores") params.append("filtrarPor", filtrarPor);
        }
        return apiFetch<RelatorioVendas>(`${API}/relatorios/vendas-colaborador?${params.toString()}`);
      };
      const range = personalizado ? undefined : previousClosingPeriodRange(periods, selectedPeriod, today());

      // A comparação é opcional: se o anterior falhar, o relatório segue sem ela.
      const [data, previous] = await Promise.all([
        fetchVendas(dataInicio, dataFim),
        range ? fetchVendas(range.startDate, range.endDate).catch(() => null) : null,
      ]);

      setResumo(data.resumo);
      setColaboradores(data.colaboradores || []);
      setAnterior(
        range && previous && previous.resumo.totalVendasGeral > 0
          ? {
              label: range.name,
              resumo: previous.resumo,
              colaboradores: new Map((previous.colaboradores || []).map((c) => [c.codigoColaborador, c])),
            }
          : null
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro desconhecido ao carregar relatório.");
      setColaboradores([]);
      setResumo(null);
      setAnterior(null);
    } finally {
      setLoading(false);
    }
  }, [periods, selectedPeriod, dataInicio, dataFim, personalizado, selectedLoja, filtrarPor, visualizacao, visualizacoes]);

  useEffect(() => {
    if (selectedPeriodId) {
      void fetchRelatorio();
    }
  }, [selectedPeriodId, fetchRelatorio]);

  const lojas = visualizacoes?.find((v) => v.id === visualizacao)?.lojas ?? [];
  // Individual não filtra por Filial: o rótulo mostra o escopo da Visualização.
  const selectedLojaLabel = visualizacao === "individual" ? "Individual" : lojaLabel(lojas, selectedLoja, visualizacao);
  const porColaboradores = filtrarPor === "colaboradores" && visualizacao !== "individual" && selectedLoja !== "all";
  // Filtrando pelos Colaboradores da Filial, os números deles somam todas as Filiais: o escopo diz isso por extenso.
  const escopoLabel = porColaboradores ? `Colaboradores de ${selectedLojaLabel}, vendas em todas as Filiais` : selectedLojaLabel;
  const arquivoLabel = porColaboradores ? `${selectedLojaLabel} - Colaboradores` : selectedLojaLabel;

  const filtros: Filtros = { periodId: selectedPeriodId, loja: selectedLoja, filtrarPor, visualizacao, intervalo };
  const applyFiltros = (next: Filtros) => {
    setSelectedPeriodId(next.periodId);
    setIntervalo(next.intervalo);
    setSelectedLoja(next.loja);
    setFiltrarPor(next.filtrarPor);
    setVisualizacao(next.visualizacao);
  };

  const openFiltros = async () => {
    const result = await ui.windows.open<Filtros>({
      surface: "drawer",
      title: "Filtros",
      content: () => <FiltrosDrawer visualizacoes={visualizacoes ?? []} periodo={periodo} initial={filtros} />,
    });
    if (result.status === "confirmed") applyFiltros(result.value);
  };

  const colunasDoResumo = resumo?.colunas ?? [];
  const tableColumns = useMemo(() => withComparison([...columns, ...colunasPersonalizadas(colunasDoResumo)], anterior), [anterior, colunasDoResumo]);

  const colunasDoCartao = useMemo(() => ({ ...COLUNAS_FIXAS_DO_CARTAO, ...COLUNAS_PERSONALIZADAS_DO_CARTAO(colunasDoResumo) }), [colunasDoResumo]);
  const CARTOES = Object.keys(colunasDoCartao);
  const [ocultos, setOcultos] = useState<CartaoColuna[]>(lerOcultos);
  const cartoes = CARTOES.filter((c) => !ocultos.includes(c));
  const definirOcultos = (proximo: CartaoColuna[]) => {
    setOcultos(proximo);
    try {
      localStorage.setItem(CARTOES_KEY, JSON.stringify(proximo));
    } catch {
      // a escolha vale só nesta sessão
    }
  };
  const alternarCartao = (c: CartaoColuna) => definirOcultos(ocultos.includes(c) ? ocultos.filter((x) => x !== c) : [...ocultos, c]);
  const definirCartoes = (proximo: CartaoColuna[]) => definirOcultos(CARTOES.filter((c) => !proximo.includes(c)));
  const colunasVisiveis = useMemo(
    () => [
      ...tableColumns.filter((c) => !Object.values(colunasDoCartao).some((cols) => cols.includes(c.key))).map((c) => c.key),
      ...cartoes.flatMap((k) => colunasDoCartao[k] ?? []),
    ],
    [tableColumns, cartoes, colunasDoCartao],
  );
  const cartao = (c: CartaoColuna) => ({ selected: cartoes.includes(c), onSelect: () => alternarCartao(c) });

  const gerenciarColunas = async () => {
    await ui.windows.open<true>({
      surface: "dialog",
      size: "full",
      title: "Colunas do Desempenho de Vendas",
      description: "O que cada coluna soma. Um produto que está em mais de uma entrada conta uma vez.",
      content: () => <ColunasDesempenhoWindow />,
    });
    void fetchRelatorio();
  };
  const adicionarColuna = async () => {
    const todas = await apiFetch<ColunaDesempenho[]>(`${API}/colunas-desempenho`).catch(() => [] as ColunaDesempenho[]);
    if (await abrirColuna(ui.windows, todas)) void fetchRelatorio();
  };

  const trend = (
    pick: (r: ResumoVendas) => number,
    format: Trend["format"],
    favorable?: Trend["favorable"]
  ): Trend | undefined =>
    resumo && anterior
      ? { current: pick(resumo), previous: pick(anterior.resumo), label: anterior.label, format, favorable }
      : undefined;

  if (visualizacoes?.length === 0 && !error) {
    return (
      <Alert>
        <AlertCircle />
        <AlertTitle>{SEM_VISUALIZACAO}</AlertTitle>
        <AlertDescription>Peça a um gestor para ajustar as permissões ou o vínculo do seu Colaborador.</AlertDescription>
      </Alert>
    );
  }

  return (
    <Stack gap="section">
      {podeGerenciarColunas && (
        <HeaderActions>
          <Show on="lgUp">
            <Stack direction="row" align="center" gap="field">
              <Button variant="outline" onClick={() => void gerenciarColunas()}>
                <SlidersHorizontal />
                Colunas
              </Button>
              <Button onClick={() => void adicionarColuna()}>
                <Plus />
                Adicionar coluna
              </Button>
            </Stack>
          </Show>
          <Show on="belowLg">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Mais ações" />}>
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void adicionarColuna()}>
                  <Plus />
                  Adicionar coluna
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void gerenciarColunas()}>
                  <SlidersHorizontal />
                  Colunas
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </Show>
        </HeaderActions>
      )}
      <SeletorPeriodo periodos={periods} valor={selectedPeriodId} onChange={setSelectedPeriodId} />
      {/* Barra de Filtros (desktop) */}
      <Show on="lgUp">
        <Stack
          direction="row"
          wrap
          align="end"
          justify="between"
          gap="section"
          surface="card"
        >
          <Stack direction="row" wrap align="end" gap="section" grow>
            <FiltrosCampos visualizacoes={visualizacoes ?? []} periodo={periodo} value={filtros} onChange={applyFiltros} />

            {selectedPeriod && !personalizado && (
              <Stack direction="row" align="center" gap="field" height="control" surface="muted">
                <Text variant="caption" tone="muted">
                  Status:
                </Text>
                <StatusBadge status={selectedPeriod.status} />
              </Stack>
            )}
            {personalizado && (
              <Stack direction="row" align="center" gap="field" height="control">
                <Badge variant="outline">Datas personalizadas</Badge>
                <Button variant="outline" size="default" onClick={() => setIntervalo(null)}>
                  <RotateCcw />
                  Voltar ao Período
                </Button>
              </Stack>
            )}
          </Stack>

          <Button variant="outline" size="default" onClick={() => void fetchRelatorio()} disabled={loading || !selectedPeriod}>
            <Spin active={loading}>
              <RefreshCw />
            </Spin>
            Atualizar
          </Button>
        </Stack>
      </Show>

      {/* Resumo dos filtros (celular): os selects abrem num drawer */}
      <Show on="belowLg">
        <Stack direction="row" align="center" justify="between" gap="group" surface="card">
          <Stack gap="tight">
            <Text variant="small" weight="semibold" truncate>
              {datas && personalizado ? `${formatDate(datas.de)} até ${formatDate(datas.ate)}` : (selectedPeriod?.name ?? "Selecione um Período")}
            </Text>
            <Text variant="caption" tone="muted" truncate>
              {escopoLabel}
            </Text>
          </Stack>
          <Stack direction="row" align="center" gap="field" shrink={false}>
            {selectedPeriod && !personalizado && <StatusBadge status={selectedPeriod.status} />}
            {personalizado && (
              <>
                <Badge variant="outline">Datas personalizadas</Badge>
                <Button variant="outline" size="icon" aria-label="Voltar ao Período" title="Voltar ao Período" onClick={() => setIntervalo(null)}>
                  <RotateCcw />
                </Button>
              </>
            )}
            <Button variant="outline" size="icon" aria-label="Filtros" title="Filtros" onClick={() => void openFiltros()}>
              <SlidersHorizontal />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Atualizar"
              title="Atualizar"
              onClick={() => void fetchRelatorio()}
              disabled={loading || !selectedPeriod}
            >
              <Spin active={loading}>
                <RefreshCw />
              </Spin>
            </Button>
          </Stack>
        </Stack>
      </Show>

      {/* Alerta se não houver períodos */}
      {periods.length === 0 && !loading && !error && (
        <Alert>
          <AlertCircle />
          <AlertTitle>Nenhum Período de Fechamento cadastrado na plataforma.</AlertTitle>
          <AlertDescription>
            <a href="/closing-periods">Cadastrar Período</a>
          </AlertDescription>
        </Alert>
      )}

      {/* Erro de conexão ou consulta */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Falha na consulta InovaFarma:</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Cards de Resumo / KPI */}
      <Stack direction="row" align="center" justify="end" gap="field">
        <Button variant="outline" size="default" disabled={cartoes.length === CARTOES.length} onClick={() => definirCartoes(CARTOES)}>
          Selecionar todas
        </Button>
        <Button variant="outline" size="default" disabled={cartoes.length === 0} onClick={() => definirCartoes([])}>
          Desmarcar todas
        </Button>
      </Stack>
      <Grid columns="cards">
        <KpiCard
          loading={loading}
          {...cartao("vendas")}
          label="Qtd. Vendas"
          trend={trend((r) => r.totalVendasGeral, "number")}
          value={resumo ? formatNumber(resumo.totalVendasGeral) : "-"}
          hint={resumo ? `${formatNumber(resumo.totalColaboradores)} colaboradores com venda` : "-"}
          icon={<Users />}
          tone="info"
        />
        <KpiCard
          loading={loading}
          {...cartao("bruto")}
          label="Total Bruto"
          trend={trend((r) => r.totalBrutoGeral, "currency")}
          value={formatCurrency(resumo?.totalBrutoGeral)}
          icon={<TrendingUp />}
          tone="primary"
        />
        <KpiCard
          loading={loading}
          {...cartao("descontos")}
          label="Descontos"
          trend={trend((r) => r.totalDescontoGeral, "currency", FAVORABLE.totalDesconto)}
          value={formatCurrency(resumo?.totalDescontoGeral)}
          icon={<TrendingUp />}
          tone="primary"
        />
        <KpiCard
          loading={loading}
          {...cartao("descontosPercent")}
          label="Descontos (%)"
          trend={trend((r) => r.descontoPercentGeral, "percent", FAVORABLE.descontoPercent)}
          value={resumo ? formatPercent(resumo.descontoPercentGeral) : "-"}
          hint="do Total Bruto"
          icon={<TrendingUp />}
          tone="primary"
        />
        <KpiCard
          loading={loading}
          {...cartao("liquido")}
          label="Total Líquido"
          trend={trend((r) => r.totalLiquidoGeral, "currency")}
          value={formatCurrency(resumo?.totalLiquidoGeral)}
          icon={<DollarSign />}
          tone="success"
        />
        <KpiCard
          loading={loading}
          {...cartao("cmv")}
          label="CMV (R$)"
          trend={trend((r) => r.totalCmvGeral, "currency", FAVORABLE.totalCmv)}
          value={formatCurrency(resumo?.totalCmvGeral)}
          icon={<Package />}
          tone="primary"
        />
        <KpiCard
          loading={loading}
          {...cartao("cmvPercent")}
          label="CMV (%)"
          trend={trend((r) => r.cmvPercentGeral, "percent", FAVORABLE.cmvPercent)}
          value={resumo ? formatPercent(resumo.cmvPercentGeral) : "-"}
          hint="do Total Líquido"
          icon={<Package />}
          tone="primary"
        />
        <KpiCard
          loading={loading}
          {...cartao("ticket")}
          label="Ticket Médio"
          trend={trend(ticketMedio, "currency")}
          value={resumo ? formatCurrency(ticketMedio(resumo)) : "R$ 0,00"}
          hint="Média por cupom de venda"
          icon={<Award />}
          tone="warning"
        />
        <KpiCard
          loading={loading}
          {...cartao("cadastros")}
          label="Cadastros (%)"
          trend={trend((r) => r.cadastroPercentGeral, "percent")}
          value={resumo ? formatPercent(resumo.cadastroPercentGeral) : "-"}
          hint="das vendas com cliente cadastrado"
          icon={<Users />}
          tone="info"
        />
        {colunasDoResumo.map((c) => {
          const { medida, texto } = destaqueDoCartao(c);
          return (
            <KpiCard
              key={c.id}
              loading={loading}
              {...cartao(c.id)}
              label={c.nome}
              trend={trend((r) => r.colunas.find((x) => x.id === c.id)?.[medida] ?? 0, FORMATO_TREND[medida])}
              value={texto}
              hint={medida === "quantidade" ? MEDIDA_LABEL[medida] : `${formatNumber(c.quantidade)} un`}
              icon={<Pill />}
              tone="primary"
            />
          );
        })}
      </Grid>

      {/* Tabela de Colaboradores */}
      <DataTable
        scroll="page"
        columns={tableColumns}
        visibleColumns={colunasVisiveis}
        rows={colaboradores}
        getRowId={(r) => String(r.codigoColaborador)}
        loading={loading}
        title="Desempenho por Colaborador"
        description={datas ? `Vendas consolidadas de ${formatDate(datas.de)} até ${formatDate(datas.ate)} (${escopoLabel})` : undefined}
        emptyMessage={
          !selectedPeriod
            ? "Selecione um Período de Fechamento para carregar as vendas."
            : "Nenhuma venda encontrada para o período e filtros selecionados."
        }
        striped
        bordered
        frozenUntil="nomeColaborador"
        totals={colaboradoresTotals(resumo)}
        totalsCompare={colaboradoresTotalsCompare(anterior, favorableByColumn)}
        print={{
          orientation: "landscape",
          fileName: datas
            ? `Desempenho de Vendas - ${personalizado ? `${formatDate(datas.de)} a ${formatDate(datas.ate)}`.replaceAll("/", "-") : selectedPeriod?.name} - ${arquivoLabel}`
            : undefined,
          description: datas
            ? `${personalizado ? "" : `${selectedPeriod?.name} · `}Vendas consolidadas de ${formatDate(datas.de)} até ${formatDate(datas.ate)} (${escopoLabel})`
            : undefined,
        }}
      />
    </Stack>
  );
}

/** Telas e itens de menu do Plugin InovaFarma: Lançamentos, InovaFarma e Relatórios. */
export const inovafarmaWebModule = defineWebModule({
  id: "inovafarma",
  // Colaboradores cria Usuário pelo cadastro do IAM (serviço `iam:users`).
  dependsOn: ["iam", "closing_period"],
  sections: [
    // Trabalho do dia a dia de quem lança, logo abaixo de Fechamento.
    { id: "inovafarma-lancamentos", label: "Lançamentos", order: 150 },
    { id: "inovafarma", label: "InovaFarma", order: 250 },
  ],
  entries: [
    {
      id: "inovafarma-colaboradores",
      label: "Colaboradores",
      title: "Colaboradores",
      icon: Users,
      path: "/inovafarma/colaboradores",
      section: "inovafarma",
      order: 10,
      permission: "inovafarma:colaboradores:view",
      component: ColaboradoresPage,
      badge: ColaboradoresPendentesBadge,
    },
    {
      id: "inovafarma-pre-vencidos",
      label: "Pré-vencidos",
      title: "Pré-vencidos",
      icon: PackageX,
      path: "/inovafarma/pre-vencidos",
      section: "inovafarma-lancamentos",
      order: 20,
      permission: "inovafarma:pre-vencidos-estoque:manage",
      component: PreVencidosPage,
      // Quem só gere ou só vê as Baixas também abre a tela; ela mostra as abas que a Permission libera.
      variants: [
        { permission: "inovafarma:pre-vencidos-baixas:manage", component: PreVencidosPage },
        { permission: "inovafarma:pre-vencidos-baixas-geral:view", component: PreVencidosPage },
        { permission: "inovafarma:pre-vencidos-baixas-loja:view", component: PreVencidosPage },
        { permission: "inovafarma:pre-vencidos-baixas-individual:view", component: PreVencidosPage },
      ],
    },
    {
      id: "inovafarma-avaliacoes",
      label: "Avaliações",
      title: "Avaliações",
      icon: ClipboardCheck,
      path: "/inovafarma/avaliacoes",
      section: "inovafarma-lancamentos",
      order: 30,
      permission: "inovafarma:avaliacoes-individual:view",
      component: AvaliacoesPage,
      // Quem só gerencia também abre a tela; ela mostra as abas que a Permission libera.
      variants: [
        { permission: "inovafarma:avaliacoes-loja:manage", component: AvaliacoesPage },
        { permission: "inovafarma:avaliacoes-geral:manage", component: AvaliacoesPage },
      ],
    },
    {
      id: "inovafarma-ferias",
      label: "Férias",
      title: "Férias",
      icon: CalendarDays,
      path: "/inovafarma/ferias",
      section: "inovafarma-lancamentos",
      order: 34,
      permission: "inovafarma:ferias-individual:view",
      component: FeriasPage,
      variants: [
        { permission: "inovafarma:ferias-loja:manage", component: FeriasPage },
        { permission: "inovafarma:ferias-geral:manage", component: FeriasPage },
      ],
    },
    {
      id: "inovafarma-pontualidade",
      label: "Pontualidade",
      title: "Pontualidade",
      icon: Clock,
      path: "/inovafarma/pontualidade",
      section: "inovafarma-lancamentos",
      order: 36,
      permission: "inovafarma:pontualidade-individual:view",
      component: PontualidadePage,
      variants: [
        { permission: "inovafarma:pontualidade-loja:manage", component: PontualidadePage },
        { permission: "inovafarma:pontualidade-geral:manage", component: PontualidadePage },
      ],
    },
    {
      id: "inovafarma-furo-estoque",
      label: "Furo de Estoque",
      title: "Furo de Estoque",
      icon: PackageSearch,
      path: "/inovafarma/furo-estoque",
      section: "inovafarma-lancamentos",
      order: 40,
      permission: "inovafarma:furo-estoque-loja:manage",
      component: FuroEstoquePage,
      variants: [{ permission: "inovafarma:furo-estoque-geral:manage", component: FuroEstoquePage }],
    },
    {
      id: "inovafarma-pedidos",
      label: "Pedidos",
      title: "Pedidos",
      icon: ShoppingCart,
      path: "/inovafarma/pedidos",
      section: "inovafarma-lancamentos",
      order: 60,
      permission: "inovafarma:pedidos-lancamento:ver",
      component: PedidosPage,
      variants: [
        { permission: "inovafarma:pedidos-pedidos:gerir", component: PedidosPage },
        { permission: "inovafarma:pedidos-falteiro:gerir", component: PedidosPage },
        { permission: "inovafarma:pedidos-limites:ver", component: PedidosPage },
      ],
    },
    {
      id: "inovafarma-metas",
      label: "Metas",
      title: "Metas",
      icon: Target,
      path: "/inovafarma/metas",
      section: "inovafarma-lancamentos",
      order: 50,
      // Cada aba tem a sua Permission; a tela mostra as que o servidor liberar.
      permission: "inovafarma:tipos-meta:manage",
      component: MetasPage,
      variants: [
        { permission: "inovafarma:metas:manage", component: MetasPage },
        { permission: "inovafarma:metas-geral:view", component: MetasPage },
        { permission: "inovafarma:metas-loja:view", component: MetasPage },
        { permission: "inovafarma:metas-individual:view", component: MetasPage },
      ],
    },
    {
      id: "inovafarma-vendas",
      label: "Desempenho de Vendas",
      title: "Desempenho de Vendas",
      icon: TrendingUp,
      path: "/inovafarma/vendas",
      section: "reports",
      order: 10,
      permission: "inovafarma:vendas-geral:view",
      component: VendasComissoesPage,
      // Quem só tem Filial ou Individual também abre a tela; ela mostra a Visualização que o servidor liberar.
      variants: [
        { permission: "inovafarma:vendas-loja:view", component: VendasComissoesPage },
        { permission: "inovafarma:vendas-individual:view", component: VendasComissoesPage },
      ],
    },
  ],
});
