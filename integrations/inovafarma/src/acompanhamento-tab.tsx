import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@platform/ui/components/alert";
import { Label } from "@platform/ui/components/label";
import type { ReactElement, ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@platform/ui/components/select";
import {
  DataTable,
  PrintDetailTable,
  type DataTableColumn,
} from "@platform/ui/data-table/data-table";
import { useUi } from "@platform/ui/imperative/provider";
import { apiFetch } from "@platform/ui/lib/api";
import type { ResultadoParticipante } from "./apuracao";
import type { TipoApuracao } from "./apuracao-store";
import type { LojaMetas } from "./montar-metas-tab";
import { OlhoAvaliacoes } from "./avaliacoes-do-colaborador";
import { formatarValor, reais, type Indicador } from "./indicadores";
import { DetailTooltip, TrendTooltip } from "@platform/ui/components/trend";
import { useVisaoMetas, VisaoSelect } from "./metas-visualizacao";
import { indicadorDoTipo } from "./tipos-meta";
import { hojeLocal, projetar, type PeriodoDaProjecao } from "./projecao";
import { Stack, Text } from "@platform/ui/components/layout";
import { Tooltip, TooltipContent, TooltipTrigger } from "@platform/ui/components/tooltip";
import { API } from "./inovafarma-api";
import type { Periodo } from "./periodos";
import { SeletorPeriodo, usePeriodoSelecionado } from "./periodo-selecionado";
import { useLatestFetch } from "./use-latest-fetch";

const TODAS = "todas";

export interface VisualizacaoMetas {
  id: "geral" | "loja";
  /** Filiais que a Visualização filtra: todas na Geral, as do Vínculo do Usuário na Filial. */
  lojas: LojaMetas[];
}

interface LinhaAcompanhamento extends ResultadoParticipante {
  metaId: string;
  /** `tipoAvaliacao`: nome do Tipo de Avaliação, só na Meta de Avaliações. */
  tipo: TipoApuracao & { tipoAvaliacao?: string };
  /** O mesmo Participante na mesma Meta do Período anterior. */
  anterior?: { alvo: number | null; realizado: number; atingimento: number | null; atingida: boolean | null; premioCentavos: number; premioDescricao?: string };
}

interface Acompanhamento {
  congelada: boolean;
  apuradoEm: string;
  linhas: LinhaAcompanhamento[];
  totais: TotalColaborador[];
}

/** Comissão e Incentivo de vendas do ERP, em centavos. */
interface ComissaoVendas {
  comissaoCentavos: number;
  incentivoCentavos: number;
}

interface TotalColaborador extends ComissaoVendas {
  codigoColaborador: number;
  nome: string;
  /** Prêmios das Metas mais a Comissão e o Incentivo. */
  premioCentavos: number;
  premiosDescritivos?: string[];
  /** Período fechado: a Comissão e o Incentivo de agora no ERP, para comparar com os gravados. */
  atual?: ComissaoVendas;
}

const premioTexto = (p: { premioCentavos: number; premioDescricao?: string }, descritivo?: boolean) =>
  p.premioDescricao ?? (descritivo ? "–" : reais(p.premioCentavos));

function resumirDescritivos(descritivos: string[]): string {
  const contagem = new Map<string, number>();
  for (const d of descritivos) contagem.set(d, (contagem.get(d) ?? 0) + 1);
  return [...contagem.entries()].map(([d, n]) => (n > 1 ? `${n}× ${d}` : d)).join(", ");
}

function formatarTotalPremios(centavos: number, descritivos?: string[]): string {
  if (!descritivos?.length) return reais(centavos);
  const texto = resumirDescritivos(descritivos);
  return centavos > 0 ? `${reais(centavos)} + ${texto}` : texto;
}

const totalPremios = <T extends { premioCentavos: number; premiosDescritivos?: string[] }>(rows: T[]) => {
  const centavos = rows.reduce((acc, r) => acc + r.premioCentavos, 0);
  const descritivos = rows.flatMap((r) => r.premiosDescritivos ?? []);
  return descritivos.length > 0 ? formatarTotalPremios(centavos, descritivos) : centavos / 100;
};

const VISUALIZACAO_LABEL = { geral: "Geral", loja: "Filial" } as const;
/** Olho das Avaliações na Meta de Avaliações; null quando o Usuário não pode lê-las. */
type Olho = (l: LinhaAcompanhamento) => ReactNode;

const DICA_PROJECAO = "Onde termina o Período no ritmo atual. Passe o mouse no valor para ver o que falta para atingir o Alvo.";

/** Só mostra a coluna Projeção se ela diz algo além do Realizado em alguma destas linhas. */
const temProjecao = (linhas: LinhaAcompanhamento[], periodo: PeriodoDaProjecao | null) =>
  periodo !== null && linhas.some((l) => projetar(indicadorDoTipo(l.tipo), l.realizado, l.alvo, periodo, hojeLocal()) !== null);

/** Projeção até o fim do Período, com a dica no tooltip: verde se atinge o Alvo no ritmo atual. */
function CelulaProjecao({ linha, periodo }: { linha: LinhaAcompanhamento; periodo: PeriodoDaProjecao | null }) {
  if (!periodo) return null;
  const indicador = indicadorDoTipo(linha.tipo);
  const p = projetar(indicador, linha.realizado, linha.alvo, periodo, hojeLocal());
  if (!p) return null;
  const tone = p.atinge === null ? "default" : p.atinge ? "success" : "destructive";
  return (
    <Tooltip>
      <TooltipTrigger render={<Text variant="small" tone={tone} />}>
        {numero(indicador, p.valor)}
      </TooltipTrigger>
      <TooltipContent>{p.dica}</TooltipContent>
    </Tooltip>
  );
}

/** Valor sem o "R$": o cabeçalho e as casas decimais já dizem que é dinheiro, e a coluna fica estreita. */
const numero = (indicador: Indicador, n: number) => formatarValor(indicador, n).replace(/^R\$\s*/, "");

const alvoTexto = (l: LinhaAcompanhamento) => (l.alvo !== null ? numero(indicadorDoTipo(l.tipo), l.alvo) : l.tipo.semAlvo ? "–" : "Pendente");

function CelulaAlvo({ linha }: { linha: LinhaAcompanhamento }) {
  return (
    <Text variant="small" tone={linha.alvo === null ? "muted" : "default"}>
      {alvoTexto(linha)}
    </Text>
  );
}

/** Verde se atingiu, vermelho se não; o tooltip compara com o Alvo. */
function CelulaRealizado({ linha }: { linha: LinhaAcompanhamento }) {
  const indicador = indicadorDoTipo(linha.tipo);
  return (
    <ComTendencia indicador={indicador} atual={linha.realizado} anterior={linha.alvo} rotulo="Meta">
      <Text variant="small" tone={linha.atingida === null ? "default" : linha.atingida ? "success" : "destructive"}>
        {numero(indicador, linha.realizado)}
      </Text>
    </ComTendencia>
  );
}

/** Prêmio em negrito, com o Período anterior no tooltip. */
function CelulaPremio({ linha }: { linha: LinhaAcompanhamento }) {
  const indicador = indicadorDoTipo(linha.tipo);
  const a = linha.anterior;
  const premio = <Text variant="small" weight="semibold">{premioTexto(linha, linha.tipo.descritivo)}</Text>;
  if (!a) return premio;
  return (
    <DetailTooltip
      title="Período anterior"
      rows={[
        { label: "Realizado", value: formatarValor(indicador, a.realizado) },
        ...(a.alvo === null ? [] : [{ label: "Meta", value: formatarValor(indicador, a.alvo) }]),
        { label: "Prêmio", value: premioTexto(a, linha.tipo.descritivo) },
      ]}
    >
      {premio}
    </DetailTooltip>
  );
}

const situacao = (l: LinhaAcompanhamento) => (l.atingida === null ? "" : l.atingida ? "Atingida" : "Não atingida");

/** As Metas de um Colaborador (ou os Participantes de uma Meta), na linha expandida. `papel`: a cor vira a coluna Situação e os valores saem em texto. */
function colunasDe(linhas: LinhaAcompanhamento[], primeira: "meta" | "colaborador", { olho = null, periodo = null, papel = false }: { olho?: Olho | null; periodo?: PeriodoDaProjecao | null; papel?: boolean }): DataTableColumn<LinhaAcompanhamento>[] {
  // Números à direita, como na linha de cima: alinhados pelas casas, dá para comparar descendo a coluna.
  const aDireita = { alignEnd: true, nowrap: true } as const;
  // A altura da linha com o botão das Avaliações vale para todas: nenhuma fica mais baixa que a outra.
  const alturaDaLinha = papel ? undefined : "h-9.25";
  const colunas: DataTableColumn<LinhaAcompanhamento>[] = [
    primeira === "meta"
      ? { key: "meta", label: "Meta", value: (l) => l.tipo.nome, sortable: true, nowrap: true, mobileRole: "primary", cellClassName: alturaDaLinha }
      : { key: "colaborador", label: "Colaborador", value: (l) => l.nome, searchable: true, sortable: true, nowrap: true, mobileRole: "primary", cellClassName: alturaDaLinha },
  ];
  if (linhas.some((l) => !l.tipo.semAlvo)) colunas.push({ key: "alvo", label: "Alvo", ...aDireita, value: alvoTexto, render: (l) => <CelulaAlvo linha={l} /> });
  colunas.push({ key: "realizado", label: "Realizado", ...aDireita, value: (l) => numero(indicadorDoTipo(l.tipo), l.realizado), render: (l) => <CelulaRealizado linha={l} /> });
  if (!papel && temProjecao(linhas, periodo))
    colunas.push({ key: "projecao", label: "Projeção", tooltip: DICA_PROJECAO, ...aDireita, render: (l) => <CelulaProjecao linha={l} periodo={periodo} /> });
  colunas.push({
    key: "atingimento",
    label: "% Atingido",
    // Com Alvo zero (ex.: nenhuma ocorrência) não há percentual que faça sentido.
    value: (l) => (l.atingimento === null || l.alvo === 0 || !Number.isFinite(l.atingimento) ? null : l.atingimento),
    format: "percent",
    sortable: true,
  });
  if (papel) colunas.push({ key: "situacao", label: "Situação", centered: true, nowrap: true, value: situacao });
  colunas.push({ key: "premio", label: "Prêmio", ...aDireita, value: (l) => (papel ? premioTexto(l, l.tipo.descritivo) : l.premioCentavos / 100), sortable: true, render: (l) => <CelulaPremio linha={l} /> });
  if (olho && !papel && linhas.some((l) => l.tipo.indicador === "avaliacoes"))
    colunas.push({ key: "ver", label: "", mobileLabel: "Avaliações", centered: true, render: (l) => (l.tipo.indicador === "avaliacoes" ? olho(l) : null) });
  return colunas;
}

/** Uma linha por Colaborador; expande para as Metas dele. */
interface LinhaColaborador extends TotalColaborador {
  metas: LinhaAcompanhamento[];
}

/** Valor de vendas do ERP; no Período fechado, o de agora no InovaFarma vai no tooltip. */
function CelulaVendasErp({ centavos, atual }: { centavos: number; atual: number | undefined }) {
  if (atual === undefined) return reais(centavos);
  return (
    <DetailTooltip
      title="Valor do InovaFarma"
      rows={[
        { label: "No fechamento", value: reais(centavos) },
        { label: "Agora", value: reais(atual) },
      ]}
    >
      <Text variant="small">{reais(centavos)}</Text>
    </DetailTooltip>
  );
}

const colunaVendasErp = (key: "comissaoCentavos" | "incentivoCentavos", label: string, tooltip: string): DataTableColumn<LinhaColaborador> => ({
  key: key === "comissaoCentavos" ? "comissao" : "incentivo",
  label,
  tooltip,
  value: (c) => c[key] / 100,
  format: "currency",
  sortable: true,
  render: (c) => <CelulaVendasErp centavos={c[key]} atual={c.atual?.[key]} />,
  printValue: (c) => <Text variant="small">{reais(c[key])}</Text>,
});

/** Comissão e Incentivo do relatório Comissão de Vendedores do InovaFarma, antes do Total de Prêmios. */
const colunasVendasErp: DataTableColumn<LinhaColaborador>[] = [
  colunaVendasErp("comissaoCentavos", "Comissão", "Comissão de vendas do Período no InovaFarma, em todas as Filiais. Soma no Total de Prêmios."),
  colunaVendasErp("incentivoCentavos", "Incentivo", "Incentivo de vendas do Período no InovaFarma, em todas as Filiais. Soma no Total de Prêmios."),
];

const totaisVendasErp = (rows: LinhaColaborador[]) => ({
  comissao: rows.reduce((acc, r) => acc + r.comissaoCentavos, 0) / 100,
  incentivo: rows.reduce((acc, r) => acc + r.incentivoCentavos, 0) / 100,
});

const colunasColaborador: DataTableColumn<LinhaColaborador>[] = [
  {
    key: "colaborador",
    label: "Colaborador",
    value: (c) => c.nome,
    searchable: true,
    sortable: true,
    mobileRole: "primary",
  },
  {
    key: "metas",
    label: "Metas",
    value: (c) => c.metas.length,
    format: "number",
    sortable: true,
  },
  { key: "atingidas", label: "Atingidas", value: (c) => c.metas.filter((m) => m.atingida === true).length, format: "number", sortable: true },
  ...colunasVendasErp,
  {
    key: "premio",
    label: "Total de Prêmios",
    value: (c) => c.premioCentavos / 100,
    format: "currency",
    sortable: true,
    render: (c) => formatarTotalPremios(c.premioCentavos, c.premiosDescritivos),
    // No papel, do mesmo tamanho das Metas.
    printValue: (c) => (
      <Text variant="small" weight="semibold">
        {formatarTotalPremios(c.premioCentavos, c.premiosDescritivos)}
      </Text>
    ),
  },
];

const porColaborador = (dados: Acompanhamento | null): LinhaColaborador[] =>
  !dados
    ? []
    : dados.totais
        .map((t) => ({
          ...t,
          metas: dados.linhas.filter(
            (l) => l.codigoColaborador === t.codigoColaborador,
          ),
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome));

/** Uma linha por Meta; expande para os Participantes. */
interface LinhaMeta {
  metaId: string;
  tipo: TipoApuracao;
  participantes: LinhaAcompanhamento[];
  premioCentavos: number;
  premiosDescritivos?: string[];
}

const porMeta = (dados: Acompanhamento | null): LinhaMeta[] => {
  const metas = new Map<string, LinhaMeta>();
  for (const l of dados?.linhas ?? []) {
    const m = metas.get(l.metaId) ?? { metaId: l.metaId, tipo: l.tipo, participantes: [], premioCentavos: 0 };
    m.participantes.push(l);
    m.premioCentavos += l.premioCentavos;
    if (l.premioDescricao) {
      m.premiosDescritivos ??= [];
      m.premiosDescritivos.push(l.premioDescricao);
    }
    metas.set(l.metaId, m);
  }
  return [...metas.values()];
};

const colunasMeta: DataTableColumn<LinhaMeta>[] = [
  { key: "meta", label: "Meta", value: (m) => m.tipo.nome, searchable: true, sortable: true, mobileRole: "primary" },
  { key: "participantes", label: "Participantes", value: (m) => m.participantes.length, format: "number", sortable: true },
  { key: "atingidas", label: "Atingidas", value: (m) => m.participantes.filter((p) => p.atingida === true).length, format: "number", sortable: true },
  {
    key: "premio",
    label: "Total de Prêmios",
    value: (m) => m.premioCentavos / 100,
    format: "currency",
    sortable: true,
    render: (m) => formatarTotalPremios(m.premioCentavos, m.premiosDescritivos),
    printValue: (m) => formatarTotalPremios(m.premioCentavos, m.premiosDescritivos),
  },
];

/** Valor com o tooltip de comparação do Desempenho de Vendas (em %, ou p.p. nos Indicadores em %). */
function ComTendencia({ indicador, atual, anterior, rotulo, children }: { indicador: Indicador; atual: number; anterior: number | null | undefined; rotulo: string; children: ReactElement }) {
  if (anterior === null || anterior === undefined) return children;
  const formato = indicador.unidade === "reais" ? "currency" : indicador.unidade === "percentual" ? "percent" : "number";
  const exibir = (v: number) => (indicador.unidade === "reais" ? v / 100 : v);
  return (
    <TrendTooltip title={indicador.nome} trend={{ current: exibir(atual), previous: exibir(anterior), label: rotulo, format: formato, favorable: indicador.direcao === "menor" ? "down" : "up" }}>
      {children}
    </TrendTooltip>
  );
}

/**
 * Visualização Tabela, como a planilha: uma linha por Colaborador e, sob o nome de cada Meta, as colunas Meta, Realizado e
 * Projeção só com os números; o Prêmio vai embaixo do Realizado e o Período anterior, no tooltip do Prêmio.
 * `papel`: sem a Projeção e sem o que só serve na tela.
 */
function colunasTabela(metas: LinhaMeta[], olho: Olho | null, periodo: PeriodoDaProjecao | null, papel = false): DataTableColumn<LinhaColaborador>[] {
  const colunas: DataTableColumn<LinhaColaborador>[] = [
    { key: "colaborador", label: "Colaborador", value: (c) => c.nome, printValue: (c) => <Text variant="small">{c.nome}</Text>, searchable: true, sortable: true, mobileRole: "primary", nowrap: true },
  ];
  for (const meta of metas) {
    const linha = (c: LinhaColaborador) => c.metas.find((l) => l.metaId === meta.metaId);
    const avaliacoes = meta.tipo.indicador === "avaliacoes";
    const comum = { group: meta.tipo.nome, centered: true, nowrap: true, cellClassName: "align-top" } as const;
    // Meta sem Alvo (ex.: comissão pura) não tem a coluna Meta.
    if (!meta.tipo.semAlvo)
      colunas.push({
        ...comum,
        key: `${meta.metaId}:meta`,
        label: avaliacoes ? "Inicial" : "Meta",
        divider: true,
        value: (c) => linha(c)?.alvo ?? null,
        render: (c) => {
          const l = linha(c);
          return l ? <CelulaAlvo linha={l} /> : "–";
        },
      });
    colunas.push({
        ...comum,
        key: meta.metaId,
        label: avaliacoes ? "Saldo" : "Realizado",
        tooltip: "O Prêmio fica embaixo, em negrito. Passe o mouse nele para ver o Período anterior.",
        value: (c) => linha(c)?.realizado ?? null,
        sortable: true,
        firstSort: "desc",
        render: (c) => {
          const l = linha(c);
          // Quem não é Participante da Meta (ex.: só tem Comissão).
          if (!l) return "–";
          return (
            <Stack align="center">
              <CelulaRealizado linha={l} />
              <CelulaPremio linha={l} />
            </Stack>
          );
        },
    });
    if (papel) continue;
    if (temProjecao(meta.participantes, periodo))
      colunas.push({
        ...comum,
        key: `${meta.metaId}:projecao`,
        label: "Projeção",
        tooltip: DICA_PROJECAO,
        render: (c) => {
          const l = linha(c);
          return l ? <CelulaProjecao linha={l} periodo={periodo} /> : null;
        },
      });
    if (avaliacoes && olho)
      colunas.push({
        ...comum,
        key: `${meta.metaId}:ver`,
        label: "",
        cellClassName: "align-middle",
        mobileLabel: "Avaliações",
        render: (c) => {
          const l = linha(c);
          return l ? olho(l) : null;
        },
      });
  }
  colunas.push(...colunasVendasErp.map((coluna) => ({ ...coluna, divider: true })), {
    key: "premio",
    label: "Total de Prêmios",
    value: (c) => c.premioCentavos / 100,
    format: "currency",
    sortable: true,
    divider: true,
    render: (c) => formatarTotalPremios(c.premioCentavos, c.premiosDescritivos),
    // No papel, do mesmo tamanho das Metas.
    printValue: (c) => (
      <Text variant="small" weight="semibold">
        {formatarTotalPremios(c.premioCentavos, c.premiosDescritivos)}
      </Text>
    ),
  });
  return colunas;
}

/** Aba Acompanhamento: Realizado, % Atingido e Prêmio de cada Participante, com o total por Colaborador. */
export function AcompanhamentoMetas({
  periodos,
  visualizacoes,
  lerAvaliacoes = false,
}: {
  periodos: Periodo[];
  visualizacoes: VisualizacaoMetas[];
  /** Quem gerencia as Avaliações ganha o olho para lê-las na Meta de Avaliações. */
  lerAvaliacoes?: boolean;
}) {
  const { visao, salvar: salvarVisao, disponiveis } = useVisaoMetas("acompanhamento", ["table", "by-colaborador", "by-meta"], "by-colaborador");
  const { feedback } = useUi();
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(periodos);
  const [visualizacao, setVisualizacao] = useState(
    visualizacoes[0]?.id ?? "geral",
  );
  const [loja, setLoja] = useState(TODAS);
  const [dados, setDados] = useState<Acompanhamento | null>(null);
  const [carregando, setCarregando] = useState(false);
  const novaConsulta = useLatestFetch();
  const periodo = periodos.find((p) => p.id === periodoId);
  const lojas = visualizacoes.find((v) => v.id === visualizacao)?.lojas ?? [];

  const carregar = useCallback(async () => {
    if (!periodoId) return;
    const vale = novaConsulta();
    setCarregando(true);
    const filtro =
      loja === TODAS ? "" : `&codigoEmpresa=${encodeURIComponent(loja)}`;
    try {
      const a = await apiFetch<Acompanhamento>(
        `${API}/metas/acompanhamento?periodoId=${encodeURIComponent(periodoId)}&visualizacao=${visualizacao}${filtro}`,
      );
      if (vale()) setDados(a);
    } catch (err: unknown) {
      if (vale()) {
        setDados(null);
        feedback.notifyError(
          err instanceof Error
            ? err
            : new Error("Erro ao carregar o Acompanhamento."),
        );
      }
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [periodoId, visualizacao, loja, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (periodos.length === 0)
    return (
      <Alert>
        <AlertTitle>Nenhum Período de Fechamento</AlertTitle>
        <AlertDescription>
          Crie um Período de Fechamento para acompanhar as Metas.
        </AlertDescription>
      </Alert>
    );

  const lojaLabel =
    loja === TODAS
      ? visualizacao === "geral"
        ? "Todas as Filiais"
        : "Minhas Filiais"
      : lojas.find((l) => String(l.codigo) === loja)?.nome || `Filial ${loja}`;
  const olho: Olho | null = lerAvaliacoes
    ? (l) => <OlhoAvaliacoes periodoId={periodoId} codigoColaborador={l.codigoColaborador} tipoAvaliacaoId={l.tipo.tipoAvaliacaoId} tipoAvaliacao={l.tipo.tipoAvaliacao} nome={l.nome} acesso="gerenciar" />
    : null;
  const linhas = dados?.linhas ?? [];
  const colunasExpandidas = colunasDe(linhas, "meta", { olho, periodo });
  const metasAgrupadas = porMeta(dados);
  const linhasColaborador = porColaborador(dados);
  const impressao = periodo
    ? `${periodo.name} · ${lojaLabel}${dados?.congelada ? " · Apuração gravada no fechamento" : ""}`
    : undefined;
  return (
    <Stack gap="section">
      <Stack direction="row" align="end" gap="section" wrap>
        <VisaoSelect visao={visao} disponiveis={disponiveis} onChange={salvarVisao} />
        <SeletorPeriodo periodos={periodos} valor={periodoId} onChange={setPeriodoId} />
        {visualizacoes.length > 1 && (
          <Stack gap="field">
            <Label>Visualização</Label>
            <Select
              value={visualizacao}
              onValueChange={(v) => {
                if (v !== "geral" && v !== "loja") return;
                setVisualizacao(v);
                setLoja(TODAS);
              }}
            >
              <SelectTrigger aria-label="Visualização">
                <SelectValue>
                  {(v: "geral" | "loja") => VISUALIZACAO_LABEL[v]}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {visualizacoes.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {VISUALIZACAO_LABEL[v.id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Stack>
        )}
        <Stack gap="field">
          <Label>Filial</Label>
          <Select value={loja} onValueChange={(v) => v && setLoja(v)}>
            <SelectTrigger aria-label="Filial">
              <SelectValue>{() => lojaLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>
                {visualizacao === "geral" ? "Todas as Filiais" : "Minhas Filiais"}
              </SelectItem>
              {lojas.map((l) => (
                <SelectItem key={l.codigo} value={String(l.codigo)}>
                  {l.nome || `Filial ${l.codigo}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Stack>
      </Stack>
      {dados?.congelada && (
        <Alert>
          <AlertTitle>Apuração gravada no fechamento</AlertTitle>
          <AlertDescription>
            O Período está fechado: o resultado não muda com alterações no ERP.
            Reabra o Período para apurar de novo.
          </AlertDescription>
        </Alert>
      )}
      {visao === "table" && (
        <DataTable
          scroll="page"
          columns={colunasTabela(metasAgrupadas, olho, periodo ?? null)}
          rows={linhasColaborador}
          getRowId={(c) => String(c.codigoColaborador)}
          loading={carregando}
          title="Acompanhamento"
          description={
            periodo?.status === "open"
              ? "Apuração ao vivo: o resultado acompanha as vendas do ERP até o fechamento do Período."
              : undefined
          }
          emptyMessage="Nenhum Participante nas Metas deste Período e filtro."
          search={{ placeholder: "Buscar Colaborador" }}
          frozenUntil="colaborador"
          compact
          striped
          totals={(rows) => ({
            colaborador: "Total",
            ...totaisVendasErp(rows),
            premio: totalPremios(rows),
          })}
          print={{
            orientation: "landscape",
            columns: colunasTabela(metasAgrupadas, null, null, true),
            description: impressao,
            fileName: periodo ? `Acompanhamento de Metas - ${periodo.name} - ${lojaLabel}` : undefined,
          }}
        />
      )}
      {visao === "by-meta" && (
        <DataTable
          scroll="page"
          compact
          columns={colunasMeta}
          rows={metasAgrupadas}
          getRowId={(m) => m.metaId}
          loading={carregando}
          title="Acompanhamento"
          emptyMessage="Nenhum Participante nas Metas deste Período e filtro."
          search={{ placeholder: "Buscar Meta" }}
          striped
          totals={(rows) => ({
            meta: "Total",
            premio: totalPremios(rows),
          })}
          print={{
            orientation: "landscape",
            details: (m) => (
              <PrintDetailTable columns={colunasDe(m.participantes, "colaborador", { papel: true })} rows={m.participantes} getRowId={(l) => String(l.codigoColaborador)} />
            ),
            description: impressao,
            fileName: periodo ? `Acompanhamento de Metas - ${periodo.name} - ${lojaLabel}` : undefined,
          }}
          renderExpanded={(m) => (
            <DataTable
              scroll="page"
              compact
              columns={colunasDe(m.participantes, "colaborador", { olho, periodo })}
              rows={m.participantes}
              getRowId={(l) => String(l.codigoColaborador)}
            />
          )}
        />
      )}
      {visao === "by-colaborador" && <DataTable
        scroll="page"
        compact
        columns={colunasColaborador}
        rows={linhasColaborador}
        getRowId={(c) => String(c.codigoColaborador)}
        loading={carregando}
        title="Acompanhamento"
        description={
          periodo?.status === "open"
            ? "Apuração ao vivo: o resultado acompanha as vendas do ERP até o fechamento do Período."
            : undefined
        }
        emptyMessage="Nenhum Participante nas Metas deste Período e filtro."
        search={{ placeholder: "Buscar Colaborador" }}
        striped
        totals={(rows) => ({
          colaborador: "Total",
          ...totaisVendasErp(rows),
          premio: totalPremios(rows),
        })}
        print={{
          orientation: "landscape",
          details: (c) => (
            <PrintDetailTable
              columns={colunasDe(linhas, "meta", { papel: true })}
              rows={c.metas}
              getRowId={(l) => l.metaId}
            />
          ),
          description: impressao,
          fileName: periodo
            ? `Acompanhamento de Metas - ${periodo.name} - ${lojaLabel}`
            : undefined,
        }}
        defaultExpanded
        renderExpanded={(c) => (
          <DataTable
            scroll="page"
            compact
            columns={colunasExpandidas}
            rows={c.metas}
            getRowId={(l) => l.metaId}
          />
        )}
      />}
    </Stack>
  );
}
