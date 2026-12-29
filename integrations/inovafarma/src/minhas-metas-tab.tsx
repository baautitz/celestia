import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@platform/ui/components/alert";
import { Badge } from "@platform/ui/components/badge";
import { PairGrid, Stack, Text } from "@platform/ui/components/layout";
import { Tooltip, TooltipContent, TooltipTrigger } from "@platform/ui/components/tooltip";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { useUi } from "@platform/ui/imperative/provider";
import { apiFetch } from "@platform/ui/lib/api";
import { dataHora } from "./datas";
import { reais } from "./indicadores";
import type { MinhaBaixa, MinhaMeta } from "./minhas-metas";
import { OlhoAvaliacoes } from "./avaliacoes-do-colaborador";
import { useVisaoMetas, VisaoSelect } from "./metas-visualizacao";
import { API } from "./inovafarma-api";
import type { Periodo } from "./periodos";
import { SeletorPeriodo, usePeriodoSelecionado } from "./periodo-selecionado";
import { useLatestFetch } from "./use-latest-fetch";

interface MinhasMetas {
  congelada: boolean;
  periodoAnterior?: { id: string; name: string } | null;
  metas: MinhaMeta[];
  /** Baixas de Pré-vencido do Colaborador no Período: só quem tem Meta de Pré-vencidos. */
  baixas: MinhaBaixa[];
}

/** O resultado na Exibição do Tipo de Meta; o servidor já cortou o que o Colaborador não vê. */
function resultado(m: MinhaMeta): string {
  if (m.realizado === undefined) return "";
  const alvo = m.alvo ? ` de ${m.alvo}` : "";
  return `Realizado ${m.realizado}${alvo}${m.falta ? ` · faltam ${m.falta}` : ""}`;
}

/** Projeção até o fim do Período, com a dica no tooltip: verde se atinge o Alvo no ritmo atual. */
function Projecao({ meta: { projecao } }: { meta: MinhaMeta }) {
  if (!projecao) return "–";
  const tone = projecao.atinge === null ? "default" : projecao.atinge ? "success" : "destructive";
  return (
    <Tooltip>
      <TooltipTrigger render={<Text variant="small" tone={tone} />}>{projecao.valor}</TooltipTrigger>
      <TooltipContent>{projecao.dica}</TooltipContent>
    </Tooltip>
  );
}

const PROJECAO: DataTableColumn<MinhaMeta> = {
  key: "projecao",
  centered: true,
  label: "Projeção",
  value: (m) => m.projecao?.valor ?? "",
  render: (m) => <Projecao meta={m} />,
};

const colunas: DataTableColumn<MinhaMeta>[] = [
  {
    key: "meta",
    label: "Meta",
    value: (m) => m.nome,
    searchable: true,
    sortable: true,
    mobileRole: "primary",
    // Na Lista de Produtos, o Colaborador vê o que conta.
    render: (m) =>
      m.lista ? (
        <Stack gap="tight">
          <Text weight="medium">{m.nome}</Text>
          <Text variant="caption" tone="muted">
            {m.lista.join(" · ")}
          </Text>
        </Stack>
      ) : (
        m.nome
      ),
  },
  { key: "resultado", label: "Resultado", value: resultado },
  {
    key: "situacao",
    centered: true,
    label: "Situação",
    value: (m) => (m.atingida === null ? "" : m.atingida ? "Atingida" : "Não atingida"),
    render: (m) => (m.atingida === null ? null : <Badge variant={m.atingida ? "default" : "outline"}>{m.atingida ? "Atingida" : "Não atingida"}</Badge>),
  },
  { key: "premio", label: "Prêmio", value: (m) => m.premioDescricao ?? (m.premioCentavos === undefined ? null : reais(m.premioCentavos)) },
];

const coluna = (indice: number): DataTableColumn<MinhaMeta> => {
  const achada = colunas[indice];
  if (!achada) throw new Error(`Coluna ${indice} não definida em Minhas Metas.`);
  return achada;
};

/** Visualização Tabela: cada Meta com rótulo e valor; em cima o Período anterior, embaixo o atual. */
const colunasTabela = (olho: (m: MinhaMeta) => ReactNode): DataTableColumn<MinhaMeta>[] => [
  coluna(0),
  {
    key: "valores",
    label: "Metas",
    centered: true,
    divider: true,
    value: (m) => m.realizado ?? "",
    render: (m) => (
      <PairGrid
        pairs={3}
        valueWidths={["6.5rem", "8rem", "6.5rem"]}
        rows={[
          [
            { label: "Meta anterior", value: m.anterior?.alvo ?? "–" },
            {
              label: "Atingido anterior",
              value: m.anterior?.realizado ? <Text variant="small" tone={m.anterior.atingida === true ? "success" : "default"}>{m.anterior.realizado}</Text> : "–",
            },
            { label: "", value: null },
          ],
          [
            { label: "Meta atual", value: m.alvo ?? "–" },
            {
              label: "Realizado",
              value: (
                <Stack direction="row" gap="tight" align="center">
                  {m.realizado ?? "–"}
                  {olho(m)}
                </Stack>
              ),
            },
            { label: "Prêmio", value: m.premioDescricao ?? (m.premioCentavos === undefined ? "–" : reais(m.premioCentavos)) },
          ],
        ]}
      />
    ),
    cellClassName: "min-w-md",
  },
  { ...PROJECAO, divider: true },
  { ...coluna(2), divider: true },
];

const colunasBaixa: DataTableColumn<MinhaBaixa>[] = [
  { key: "venda", label: "Venda", value: (b) => String(b.vendaId), mobileRole: "primary" },
  { key: "data", centered: true, label: "Data", value: (b) => b.data, render: (b) => dataHora(b.data) },
  { key: "produto", label: "Produto", value: (b) => b.nomeProduto },
  { key: "vendida", label: "Qtde vendida", value: (b) => b.quantidadeVendida, format: "number" },
  { key: "quantidade", label: "Pré-vencido", value: (b) => b.quantidade, format: "number" },
  { key: "correcao", label: "Correção", value: (b) => (b.correcao ? `Corrigida: ${b.correcao.motivo}` : "") },
];

/** Aba Minhas Metas: as Metas do Colaborador vinculado ao Usuário, na Exibição de cada Tipo de Meta. Sem impressão. */
export function MinhasMetas({ periodos, lerAvaliacoes = false }: { periodos: Periodo[]; lerAvaliacoes?: boolean }) {
  const { feedback } = useUi();
  const { visao, salvar: salvarVisao, disponiveis } = useVisaoMetas("minhas-metas", ["table", "list"], "list");
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(periodos);
  const [dados, setDados] = useState<MinhasMetas | null>(null);
  const [carregando, setCarregando] = useState(false);
  const novaConsulta = useLatestFetch();

  const carregar = useCallback(async () => {
    if (!periodoId) return;
    const vale = novaConsulta();
    setCarregando(true);
    try {
      const d = await apiFetch<MinhasMetas>(`${API}/metas/minhas?periodoId=${encodeURIComponent(periodoId)}`);
      if (vale()) setDados(d);
    } catch (err: unknown) {
      if (vale()) {
        setDados(null);
        feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar as suas Metas."));
      }
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [periodoId, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (periodos.length === 0)
    return (
      <Alert>
        <AlertTitle>Nenhum Período de Fechamento</AlertTitle>
        <AlertDescription>Ainda não há Período de Fechamento com Metas.</AlertDescription>
      </Alert>
    );

  // Na Meta de Avaliações, o olho abre as Avaliações recebidas (só com a Permission de vê-las).
  const olho = (m: MinhaMeta) =>
    lerAvaliacoes && m.indicador === "avaliacoes" ? <OlhoAvaliacoes periodoId={periodoId} codigoColaborador={0} tipoAvaliacaoId={m.tipoAvaliacaoId} tipoAvaliacao={m.tipoAvaliacao} nome="você" acesso="minhas" /> : null;
  const colunasLista: DataTableColumn<MinhaMeta>[] = [...colunas.slice(0, 2), PROJECAO, ...colunas.slice(2)].map((c) =>
    c.key === "resultado" ? { ...c, render: (m: MinhaMeta) => (
      <Stack direction="row" gap="tight" align="center">
        {resultado(m) || (olho(m) ? null : "–")}
        {olho(m)}
      </Stack>
    ) } : c,
  );
  return (
    <Stack gap="section">
      <Stack direction="row" align="end" gap="section" wrap>
      <VisaoSelect visao={visao} disponiveis={disponiveis} onChange={salvarVisao} />
      <SeletorPeriodo periodos={periodos} valor={periodoId} onChange={setPeriodoId} />
      </Stack>
      <DataTable
        scroll="page"
        columns={(visao === "table" ? colunasTabela(olho) : colunasLista).filter((c) => c.key !== PROJECAO.key || dados?.metas.some((m) => m.projecao))}
        rows={dados?.metas ?? []}
        getRowId={(m) => m.metaId}
        loading={carregando}
        title="Minhas Metas"
        description={`${dados?.congelada ? "Período fechado: resultado gravado no fechamento." : "O resultado acompanha as vendas do ERP até o fechamento do Período."}${visao === "table" && dados?.periodoAnterior ? ` Período anterior: ${dados.periodoAnterior.name}.` : ""}`}
        emptyMessage="Você não participa de nenhuma Meta neste Período."
        striped
      />
      {dados && dados.baixas.length > 0 && (
        <DataTable
          scroll="page"
          columns={colunasBaixa}
          rows={dados.baixas}
          getRowId={(b) => `${b.vendaId}|${b.produtoId}`}
          title="Minhas Baixas de Pré-vencido"
          description="As suas vendas no Período que gastaram o Estoque de Pré-vencidos: é o que conta em Pré-vencidos vendidos."
        />
      )}
    </Stack>
  );
}
