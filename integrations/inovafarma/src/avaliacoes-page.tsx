import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, MoreHorizontal } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@platform/ui/components/alert";
import { Button } from "@platform/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@platform/ui/components/dropdown-menu";
import { Label } from "@platform/ui/components/label";
import { Show, Stack } from "@platform/ui/components/layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@platform/ui/components/select";
import { Tabs, TabsList, TabsTrigger } from "@platform/ui/components/tabs";
import { useTabParam } from "@platform/ui/hooks/use-tab-param";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { useUi } from "@platform/ui/imperative/provider";
import { apiFetch } from "@platform/ui/lib/api";
import { AvaliacaoWindow, type Avaliacao, type LojaOpcao, type TipoAvaliacaoOpcao } from "./avaliacao-window";
import { API } from "./inovafarma-api";
import type { Periodo, } from "./periodos";
import { usePeriodoSelecionado, SeletorPeriodo } from "./periodo-selecionado";
import { TiposDeAvaliacao } from "./tipos-avaliacao-tab";
import { useLatestFetch } from "./use-latest-fetch";
import { FalhaAoCarregar, useContexto } from "./contexto";

const BASE = `${API}/avaliacoes`;
const TODAS = "todas";
const TODOS = "todos";

interface Contexto {
  podeVer: boolean;
  podeGerenciar: boolean;
  todasAsLojas: boolean;
  vinculado: boolean;
  /** Closing Periods, o de data mais recente primeiro; só os abertos aceitam lançar, editar e excluir. */
  periodos: Periodo[];
  lojas: LojaOpcao[];
  lojasGerenciadas: LojaOpcao[];
  /** Tipos de Avaliação do cadastro. */
  tipos: TipoAvaliacaoOpcao[];
}

interface LinhaColaborador {
  codigoColaborador: number;
  nomeColaborador: string;
  quantidade: number;
  total: number;
  avaliacoes: Avaliacao[];
}

const somar = (avaliacoes: Avaliacao[]) => avaliacoes.reduce((total, a) => total + a.valor, 0);

/** Lista as Avaliações de `url`; só a resposta da última consulta vale. */
function useAvaliacoes(url: string | null) {
  const { feedback } = useUi();
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const novaConsulta = useLatestFetch();
  const carregar = useCallback(async () => {
    if (!url) return;
    const vale = novaConsulta();
    setCarregando(true);
    try {
      const recebidas = await apiFetch<Avaliacao[]>(url);
      if (vale()) setAvaliacoes(recebidas);
    } catch (err: unknown) {
      if (vale()) feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar as Avaliações."));
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [url, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { avaliacoes, carregando, carregar };
}

/**
 * Filtro por Tipo de Avaliação: os do cadastro e os excluídos que ainda têm Avaliações na lista. Só aparece com mais de um.
 * Se o Tipo escolhido sai das opções, volta a mostrar todos.
 */
function useFiltroTipo(avaliacoes: Avaliacao[], cadastro: TipoAvaliacaoOpcao[]) {
  const [escolhido, setEscolhido] = useState(TODOS);
  const opcoes = new Map([...cadastro.map((t) => [t.id, t.nome] as const), ...avaliacoes.map((a) => [a.tipoAvaliacaoId, a.tipo] as const)]);
  const tipo = opcoes.has(escolhido) ? escolhido : TODOS;
  const filtradas = useMemo(() => (tipo === TODOS ? avaliacoes : avaliacoes.filter((a) => a.tipoAvaliacaoId === tipo)), [avaliacoes, tipo]);
  const campo = opcoes.size > 1 && (
    <Stack gap="field">
      <Label>Tipo de Avaliação</Label>
      <Select value={tipo} onValueChange={(v) => v && setEscolhido(v)}>
        <SelectTrigger aria-label="Tipo de Avaliação">
          <SelectValue>{(v: string) => opcoes.get(v) ?? "Todos os Tipos"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos os Tipos</SelectItem>
          {[...opcoes].map(([id, nome]) => (
            <SelectItem key={id} value={id}>
              {nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Stack>
  );
  return { filtradas, campo };
}

function SemPeriodo() {
  return (
    <Alert>
      <AlertTitle>Nenhum Período de Fechamento</AlertTitle>
      <AlertDescription>As Avaliações são lançadas em um Período de Fechamento aberto.</AlertDescription>
    </Alert>
  );
}

function MinhasAvaliacoes({ contexto }: { contexto: Contexto }) {
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(contexto.periodos);
  const { avaliacoes, carregando } = useAvaliacoes(contexto.vinculado && periodoId ? `${BASE}/minhas?periodoId=${encodeURIComponent(periodoId)}` : null);
  const { filtradas, campo } = useFiltroTipo(avaliacoes, contexto.tipos);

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
  const colunas: DataTableColumn<Avaliacao>[] = [
    { key: "data", label: "Data", value: (a) => a.criadoEm, format: "date", sortable: true },
    { key: "loja", label: "Filial", value: (a) => nomeLoja(a.codigoLoja), sortable: true },
    { key: "tipo", label: "Tipo", value: (a) => a.tipo, sortable: true },
    { key: "descricao", label: "Descrição", value: (a) => a.descricao, searchable: true },
    { key: "valor", label: "Valor descontado (R$)", value: (a) => a.valor, format: "currency", sortable: true },
  ];

  return (
    <Stack gap="section">
      <Stack direction="row" align="end" gap="section" wrap>
        <SeletorPeriodo periodos={contexto.periodos} valor={periodoId} onChange={setPeriodoId} />
        {campo}
      </Stack>
      <DataTable
        scroll="page"
        columns={colunas}
        rows={filtradas}
        getRowId={(a) => a.id}
        loading={carregando}
        title="Minhas Avaliações"
        emptyMessage="Nenhuma Avaliação neste período."
        totals={(linhas) => ({ valor: somar(linhas) })}
      />
    </Stack>
  );
}

function AvaliacoesDaLoja({ contexto }: { contexto: Contexto }) {
  const { feedback, windows } = useUi();
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(contexto.periodos);
  const [loja, setLoja] = useState(contexto.todasAsLojas || contexto.lojasGerenciadas.length !== 1 ? TODAS : String(contexto.lojasGerenciadas[0]?.codigo ?? TODAS));
  const consulta = new URLSearchParams({ periodoId });
  if (loja !== TODAS) consulta.set("codigoLoja", loja);
  const { avaliacoes, carregando, carregar } = useAvaliacoes(periodoId ? `${BASE}?${consulta}` : null);
  const { filtradas, campo } = useFiltroTipo(avaliacoes, contexto.tipos);

  const linhas = useMemo<LinhaColaborador[]>(() => {
    const porColaborador = new Map<number, Avaliacao[]>();
    for (const a of filtradas) porColaborador.set(a.codigoColaborador, [...(porColaborador.get(a.codigoColaborador) ?? []), a]);
    return [...porColaborador.values()].flatMap((lista) => {
      const primeira = lista[0];
      if (!primeira) return [];
      return [
        {
          codigoColaborador: primeira.codigoColaborador,
          nomeColaborador: primeira.nomeColaborador,
          quantidade: lista.length,
          total: somar(lista),
          avaliacoes: lista,
        },
      ];
    });
  }, [filtradas]);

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

  const abrir = async (avaliacao?: Avaliacao) => {
    const resultado = await windows.open<Avaliacao>({
      surface: "dialog",
      size: "small",
      title: avaliacao ? "Editar Avaliação" : "Nova Avaliação",
      description: avaliacao ? avaliacao.nomeColaborador : "Avalie um Colaborador da sua Filial.",
      content: () => <AvaliacaoWindow periodoId={periodoId} lojas={contexto.lojasGerenciadas} tipos={contexto.tipos} avaliacao={avaliacao} />,
    });
    if (resultado.status === "confirmed") void carregar();
  };

  const excluir = async (avaliacao: Avaliacao) => {
    const ok = await windows.confirm({
      title: "Excluir Avaliação",
      description: `Excluir a Avaliação de ${avaliacao.nomeColaborador}: "${avaliacao.descricao}"?`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${BASE}/${avaliacao.id}?version=${avaliacao.version}`, { method: "DELETE" });
      feedback.notify({ type: "success", title: "Avaliação excluída." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao excluir a Avaliação."));
    }
    void carregar();
  };

  const nomeLoja = (codigo: number) => contexto.lojas.find((l) => l.codigo === codigo)?.nome || `Filial ${codigo}`;
  const colunas: DataTableColumn<LinhaColaborador>[] = [
    { key: "colaborador", label: "Colaborador", value: (l) => l.nomeColaborador, searchable: true, sortable: true },
    { key: "quantidade", label: "Qtde de Avaliações", value: (l) => l.quantidade, format: "number", sortable: true },
    { key: "total", label: "Total descontado (R$)", value: (l) => l.total, format: "currency", sortable: true },
  ];
  const colunasDetalhe: DataTableColumn<Avaliacao>[] = [
    { key: "data", label: "Data", value: (a) => a.criadoEm, format: "date" },
    { key: "loja", label: "Filial", value: (a) => nomeLoja(a.codigoLoja) },
    { key: "tipo", label: "Tipo", value: (a) => a.tipo },
    { key: "descricao", label: "Descrição", value: (a) => a.descricao },
    { key: "lancadoPor", label: "Lançado por", value: (a) => a.lancadoPor ?? "" },
    { key: "valor", label: "Valor (R$)", value: (a) => a.valor, format: "currency" },
  ];

  return (
    <Stack gap="section">
      <HeaderActions>
        <Show on="lgUp">
          <Button disabled={!aberto} onClick={() => void abrir()}>
            <Plus />
            Nova Avaliação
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
                Nova Avaliação
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </HeaderActions>
      <Stack direction="row" align="end" justify="between" gap="section" wrap>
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
          {campo}
        </Stack>
      </Stack>
      {!aberto && (
        <Alert>
          <AlertTitle>Período fechado</AlertTitle>
          <AlertDescription>Neste período você só consulta as Avaliações. Para lançar, escolha um Período de Fechamento aberto.</AlertDescription>
        </Alert>
      )}
      <DataTable
        scroll="page"
        columns={colunas}
        rows={linhas}
        getRowId={(l) => String(l.codigoColaborador)}
        loading={carregando}
        title="Avaliações da Filial"
        emptyMessage="Nenhuma Avaliação neste período."
        search={{ placeholder: "Buscar Colaborador" }}
        totals={(filtradas) => ({ quantidade: filtradas.reduce((n, l) => n + l.quantidade, 0), total: filtradas.reduce((n, l) => n + l.total, 0) })}
        renderExpanded={(l) => (
          <DataTable
            scroll="page"
            columns={colunasDetalhe}
            rows={l.avaliacoes}
            getRowId={(a) => a.id}
            rowActions={
              aberto
                ? (a) => (
                    <Stack direction="row" gap="tight">
                      <Button size="icon" variant="outline" aria-label={`Editar Avaliação de ${a.nomeColaborador}`} onClick={() => void abrir(a)}>
                        <Pencil />
                      </Button>
                      <Button size="icon" variant="outline" tone="destructive" aria-label={`Excluir Avaliação de ${a.nomeColaborador}`} onClick={() => void excluir(a)}>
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

/** Tela Avaliações: o Colaborador vê as que recebeu; o gestor lança e gerencia as da sua Filial. */
export function AvaliacoesPage() {
  const { contexto, falha, carregar } = useContexto<Contexto>(`${BASE}/contexto`, "Erro ao carregar as Avaliações.");
  const [aba, setAba] = useTabParam<"minhas" | "loja" | "tipos">(contexto ? [contexto.podeVer && "minhas", contexto.podeGerenciar && "loja", contexto.todasAsLojas && "tipos"] : []);

  if (!contexto) return falha ? <FalhaAoCarregar titulo="Não foi possível carregar as Avaliações" descricao={falha} onTentarNovamente={carregar} /> : null;
  if (!aba) return null;
  return (
    <Stack gap="section">
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          {contexto.podeVer && <TabsTrigger value="minhas">Minhas Avaliações</TabsTrigger>}
          {contexto.podeGerenciar && <TabsTrigger value="loja">Avaliações da Filial</TabsTrigger>}
          {contexto.todasAsLojas && <TabsTrigger value="tipos">Tipos de Avaliação</TabsTrigger>}
        </TabsList>
      </Tabs>
      {aba === "minhas" && <MinhasAvaliacoes contexto={contexto} />}
      {aba === "loja" && <AvaliacoesDaLoja contexto={contexto} />}
      {aba === "tipos" && <TiposDeAvaliacao onMudou={() => void carregar()} />}
    </Stack>
  );
}
