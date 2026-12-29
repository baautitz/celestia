import { useCallback, useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@platform/ui/components/alert";
import { Button } from "@platform/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@platform/ui/components/dropdown-menu";
import { Label } from "@platform/ui/components/label";
import { Show, Stack } from "@platform/ui/components/layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@platform/ui/components/select";
import { Tabs, TabsList, TabsTrigger } from "@platform/ui/components/tabs";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { useTabParam } from "@platform/ui/hooks/use-tab-param";
import { useUi } from "@platform/ui/imperative/provider";
import { apiFetch } from "@platform/ui/lib/api";
import type { LojaOpcao } from "./avaliacao-window";
import { FalhaAoCarregar, useContexto } from "./contexto";
import { API } from "./inovafarma-api";
import { SeletorPeriodo, usePeriodoSelecionado } from "./periodo-selecionado";
import type { Periodo } from "./periodos";
import { PontualidadeWindow, TIPO_OCORRENCIA_LABEL, type PontualidadeRegistro } from "./pontualidade-window";
import { useLatestFetch } from "./use-latest-fetch";

const BASE = `${API}/pontualidade`;
const TODAS = "todas";

interface Contexto {
  podeVer: boolean;
  podeGerenciar: boolean;
  todasAsLojas: boolean;
  vinculado: boolean;
  periodos: Periodo[];
  lojas: LojaOpcao[];
  lojasGerenciadas: LojaOpcao[];
}

interface LinhaColaborador {
  codigoColaborador: number;
  nomeColaborador: string;
  atrasos: number;
  faltas: number;
  total: number;
  ocorrencias: PontualidadeRegistro[];
}

function usePontualidade(url: string | null) {
  const { feedback } = useUi();
  const [registros, setRegistros] = useState<PontualidadeRegistro[]>([]);
  const [carregando, setCarregando] = useState(false);
  const novaConsulta = useLatestFetch();
  const carregar = useCallback(async () => {
    if (!url) return;
    const vale = novaConsulta();
    setCarregando(true);
    try {
      const recebidos = await apiFetch<PontualidadeRegistro[]>(url);
      if (vale()) setRegistros(recebidos);
    } catch (err: unknown) {
      if (vale()) feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar a Pontualidade."));
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [url, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { registros, carregando, carregar };
}

function SemPeriodo() {
  return (
    <Alert>
      <AlertTitle>Nenhum Período de Fechamento</AlertTitle>
      <AlertDescription>As ocorrências de Pontualidade são lançadas em um Período de Fechamento aberto.</AlertDescription>
    </Alert>
  );
}

function MinhaPontualidade({ contexto }: { contexto: Contexto }) {
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(contexto.periodos);
  const { registros, carregando } = usePontualidade(contexto.vinculado && periodoId ? `${BASE}/minhas?periodoId=${encodeURIComponent(periodoId)}` : null);

  if (!contexto.vinculado) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Sem vínculo</AlertTitle>
        <AlertDescription>Seu usuário não está vinculado a um Colaborador. Peça o vínculo a quem administra os Colaboradores.</AlertDescription>
      </Alert>
    );
  }
  if (contexto.periodos.length === 0) return <SemPeriodo />;

  const nomeLoja = (codigo: number) => contexto.lojas.find((l) => l.codigo === codigo)?.nome || `Filial ${codigo}`;
  const colunas: DataTableColumn<PontualidadeRegistro>[] = [
    { key: "data", label: "Data", value: (p) => p.data, format: "date", sortable: true },
    { key: "tipo", label: "Tipo", value: (p) => TIPO_OCORRENCIA_LABEL[p.tipo], sortable: true },
    { key: "minutos", label: "Minutos", value: (p) => (p.minutos != null ? `${p.minutos} min` : "–") },
    { key: "loja", label: "Filial", value: (p) => nomeLoja(p.codigoLoja), sortable: true },
    { key: "observacao", label: "Observação", value: (p) => p.observacao ?? "–", searchable: true },
  ];

  return (
    <Stack gap="section">
      <SeletorPeriodo periodos={contexto.periodos} valor={periodoId} onChange={setPeriodoId} />
      <DataTable
        scroll="page"
        columns={colunas}
        rows={registros}
        getRowId={(p) => p.id}
        loading={carregando}
        title="Minha Pontualidade"
        emptyMessage="Nenhuma ocorrência neste período."
      />
    </Stack>
  );
}

function PontualidadeDaLoja({ contexto }: { contexto: Contexto }) {
  const { feedback, windows } = useUi();
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(contexto.periodos);
  const [loja, setLoja] = useState(contexto.todasAsLojas || contexto.lojasGerenciadas.length !== 1 ? TODAS : String(contexto.lojasGerenciadas[0]?.codigo ?? TODAS));
  const consulta = new URLSearchParams({ periodoId });
  if (loja !== TODAS) consulta.set("codigoLoja", loja);
  const { registros, carregando, carregar } = usePontualidade(periodoId ? `${BASE}?${consulta}` : null);

  const linhas = useMemo<LinhaColaborador[]>(() => {
    const porColaborador = new Map<number, PontualidadeRegistro[]>();
    for (const p of registros) porColaborador.set(p.codigoColaborador, [...(porColaborador.get(p.codigoColaborador) ?? []), p]);
    return [...porColaborador.values()].flatMap((lista) => {
      const primeira = lista[0];
      if (!primeira) return [];
      const atrasos = lista.filter((p) => p.tipo === "atraso").length;
      const faltas = lista.length - atrasos;
      return [
        {
          codigoColaborador: primeira.codigoColaborador,
          nomeColaborador: primeira.nomeColaborador,
          atrasos,
          faltas,
          total: lista.length,
          ocorrencias: lista,
        },
      ];
    });
  }, [registros]);

  if (!contexto.todasAsLojas && contexto.lojasGerenciadas.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Sem Filial</AlertTitle>
        <AlertDescription>Seu usuário não está vinculado a uma Filial. Peça o vínculo a quem administra os Colaboradores.</AlertDescription>
      </Alert>
    );
  }
  if (contexto.periodos.length === 0) return <SemPeriodo />;
  const aberto = contexto.periodos.find((p) => p.id === periodoId)?.status !== "closed";

  const abrir = async (ocorrencia?: PontualidadeRegistro) => {
    const resultado = await windows.open<PontualidadeRegistro>({
      surface: "dialog",
      size: "small",
      title: ocorrencia ? "Editar ocorrência" : "Nova ocorrência de Pontualidade",
      description: ocorrencia ? ocorrencia.nomeColaborador : "Registre um atraso ou falta de um Colaborador da sua Filial.",
      content: () => <PontualidadeWindow periodoId={periodoId} lojas={contexto.lojasGerenciadas} ocorrencia={ocorrencia} />,
    });
    if (resultado.status === "confirmed") void carregar();
  };

  const excluir = async (ocorrencia: PontualidadeRegistro) => {
    const ok = await windows.confirm({
      title: "Excluir ocorrência",
      description: `Excluir ${TIPO_OCORRENCIA_LABEL[ocorrencia.tipo].toLowerCase()} de ${ocorrencia.nomeColaborador}?`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${BASE}/${ocorrencia.id}?version=${ocorrencia.version}`, { method: "DELETE" });
      feedback.notify({ type: "success", title: "Ocorrência excluída." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao excluir a ocorrência."));
    }
    void carregar();
  };

  const nomeLoja = (codigo: number) => contexto.lojas.find((l) => l.codigo === codigo)?.nome || `Filial ${codigo}`;
  const colunas: DataTableColumn<LinhaColaborador>[] = [
    { key: "colaborador", label: "Colaborador", value: (l) => l.nomeColaborador, searchable: true, sortable: true },
    { key: "atrasos", label: "Atrasos", value: (l) => l.atrasos, format: "number", sortable: true },
    { key: "faltas", label: "Faltas", value: (l) => l.faltas, format: "number", sortable: true },
    { key: "total", label: "Total", value: (l) => l.total, format: "number", sortable: true },
  ];
  const colunasDetalhe: DataTableColumn<PontualidadeRegistro>[] = [
    { key: "data", label: "Data", value: (p) => p.data, format: "date" },
    { key: "tipo", label: "Tipo", value: (p) => TIPO_OCORRENCIA_LABEL[p.tipo] },
    { key: "minutos", label: "Minutos", value: (p) => (p.minutos != null ? `${p.minutos} min` : "–") },
    { key: "loja", label: "Filial", value: (p) => nomeLoja(p.codigoLoja) },
    { key: "observacao", label: "Observação", value: (p) => p.observacao ?? "–" },
    { key: "lancadoPor", label: "Lançado por", value: (p) => p.lancadoPor ?? "" },
  ];

  return (
    <Stack gap="section">
      <HeaderActions>
        <Show on="lgUp">
          <Button disabled={!aberto} onClick={() => void abrir()}>
            <Plus />
            Nova ocorrência
          </Button>
        </Show>
        <Show on="belowLg">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Mais ações" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!aberto} onClick={() => void abrir()}>
                <Plus />
                Nova ocorrência
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </HeaderActions>
      <Stack direction="row" align="end" gap="section" wrap>
        <SeletorPeriodo periodos={contexto.periodos} valor={periodoId} onChange={setPeriodoId} />
        <Stack gap="field">
          <Label>Filial</Label>
          <Select value={loja} onValueChange={(v) => v && setLoja(v)}>
            <SelectTrigger aria-label="Filial">
              <SelectValue>{(v: string) => (v === TODAS ? "Todas as Filiais" : contexto.lojasGerenciadas.find((l) => String(l.codigo) === v)?.nome || `Filial ${v}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as Filiais</SelectItem>
              {contexto.lojasGerenciadas.map((l) => (
                <SelectItem key={l.codigo} value={String(l.codigo)}>
                  {l.nome || `Filial ${l.codigo}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Stack>
      </Stack>
      {!aberto && (
        <Alert>
          <AlertTitle>Período fechado</AlertTitle>
          <AlertDescription>Neste período você só consulta a Pontualidade. Para lançar, escolha um Período de Fechamento aberto.</AlertDescription>
        </Alert>
      )}
      <DataTable
        scroll="page"
        columns={colunas}
        rows={linhas}
        getRowId={(l) => String(l.codigoColaborador)}
        loading={carregando}
        title="Pontualidade da Filial"
        emptyMessage="Nenhuma ocorrência neste período."
        search={{ placeholder: "Buscar Colaborador" }}
        totals={(filtradas) => ({
          atrasos: filtradas.reduce((n, l) => n + l.atrasos, 0),
          faltas: filtradas.reduce((n, l) => n + l.faltas, 0),
          total: filtradas.reduce((n, l) => n + l.total, 0),
        })}
        renderExpanded={(l) => (
          <DataTable
            scroll="page"
            columns={colunasDetalhe}
            rows={l.ocorrencias}
            getRowId={(p) => p.id}
            rowActions={
              aberto
                ? (p) => (
                    <Stack direction="row" gap="tight">
                      <Button size="icon" variant="outline" aria-label={`Editar ocorrência de ${p.nomeColaborador}`} onClick={() => void abrir(p)}>
                        <Pencil />
                      </Button>
                      <Button size="icon" variant="outline" tone="destructive" aria-label={`Excluir ocorrência de ${p.nomeColaborador}`} onClick={() => void excluir(p)}>
                        <Trash2 />
                      </Button>
                    </Stack>
                  )
                : undefined
            }
          />
        )}
      />
    </Stack>
  );
}

/** Tela Pontualidade: o Colaborador consulta a própria; o gestor lança e gerencia atrasos e faltas da sua Filial. */
export function PontualidadePage() {
  const { contexto, falha, carregar } = useContexto<Contexto>(`${BASE}/contexto`, "Erro ao carregar a Pontualidade.");
  const [aba, setAba] = useTabParam<"minhas" | "loja">(contexto ? [contexto.podeVer && "minhas", contexto.podeGerenciar && "loja"] : []);

  if (!contexto) return falha ? <FalhaAoCarregar titulo="Não foi possível carregar a Pontualidade" descricao={falha} onTentarNovamente={carregar} /> : null;
  if (!aba) return null;
  return (
    <Stack gap="section">
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          {contexto.podeVer && <TabsTrigger value="minhas">Minha Pontualidade</TabsTrigger>}
          {contexto.podeGerenciar && <TabsTrigger value="loja">Pontualidade da Filial</TabsTrigger>}
        </TabsList>
      </Tabs>
      {aba === "minhas" ? <MinhaPontualidade contexto={contexto} /> : <PontualidadeDaLoja contexto={contexto} />}
    </Stack>
  );
}
