import { useCallback, useEffect, useState } from "react";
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
import { diasInclusivos } from "./ferias";
import { FeriasWindow, type FeriasRegistro } from "./ferias-window";
import { API } from "./inovafarma-api";
import { useLatestFetch } from "./use-latest-fetch";

const BASE = `${API}/ferias`;
const TODAS = "todas";

interface Contexto {
  podeVer: boolean;
  podeGerenciar: boolean;
  todasAsLojas: boolean;
  vinculado: boolean;
  lojas: LojaOpcao[];
  lojasGerenciadas: LojaOpcao[];
}

function useFerias(url: string | null) {
  const { feedback } = useUi();
  const [registros, setRegistros] = useState<FeriasRegistro[]>([]);
  const [carregando, setCarregando] = useState(false);
  const novaConsulta = useLatestFetch();
  const carregar = useCallback(async () => {
    if (!url) return;
    const vale = novaConsulta();
    setCarregando(true);
    try {
      const recebidos = await apiFetch<FeriasRegistro[]>(url);
      if (vale()) setRegistros(recebidos);
    } catch (err: unknown) {
      if (vale()) feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar as Férias."));
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [url, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { registros, carregando, carregar };
}

function MinhasFerias({ contexto }: { contexto: Contexto }) {
  const { registros, carregando } = useFerias(contexto.vinculado ? `${BASE}/minhas` : null);

  if (!contexto.vinculado) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Sem vínculo</AlertTitle>
        <AlertDescription>Seu usuário não está vinculado a um Colaborador. Peça o vínculo a quem administra os Colaboradores.</AlertDescription>
      </Alert>
    );
  }

  const nomeLoja = (codigo: number) => contexto.lojas.find((l) => l.codigo === codigo)?.nome || `Filial ${codigo}`;
  const colunas: DataTableColumn<FeriasRegistro>[] = [
    { key: "inicio", label: "Início", value: (f) => f.dataInicio, format: "date", sortable: true },
    { key: "fim", label: "Fim", value: (f) => f.dataFim, format: "date", sortable: true },
    { key: "dias", label: "Dias", value: (f) => diasInclusivos(f.dataInicio, f.dataFim), format: "number", sortable: true },
    { key: "loja", label: "Filial", value: (f) => nomeLoja(f.codigoLoja), sortable: true },
    { key: "observacao", label: "Observação", value: (f) => f.observacao ?? "–", searchable: true },
  ];

  return (
    <DataTable
      scroll="page"
      columns={colunas}
      rows={registros}
      getRowId={(f) => f.id}
      loading={carregando}
      title="Minhas Férias"
      emptyMessage="Nenhuma Férias registrada."
    />
  );
}

function FeriasDaLoja({ contexto }: { contexto: Contexto }) {
  const { feedback, windows } = useUi();
  const [loja, setLoja] = useState(contexto.todasAsLojas || contexto.lojasGerenciadas.length !== 1 ? TODAS : String(contexto.lojasGerenciadas[0]?.codigo ?? TODAS));
  const consulta = new URLSearchParams();
  if (loja !== TODAS) consulta.set("codigoLoja", loja);
  const query = consulta.toString();
  const { registros, carregando, carregar } = useFerias(query ? `${BASE}?${query}` : BASE);

  if (!contexto.todasAsLojas && contexto.lojasGerenciadas.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Sem Filial</AlertTitle>
        <AlertDescription>Seu usuário não está vinculado a uma Filial. Peça o vínculo a quem administra os Colaboradores.</AlertDescription>
      </Alert>
    );
  }

  const abrir = async (ferias?: FeriasRegistro) => {
    const resultado = await windows.open<FeriasRegistro>({
      surface: "dialog",
      size: "small",
      title: ferias ? "Editar Férias" : "Novas Férias",
      description: ferias ? ferias.nomeColaborador : "Registre o período de férias do Colaborador.",
      content: () => <FeriasWindow lojas={contexto.lojasGerenciadas} ferias={ferias} />,
    });
    if (resultado.status === "confirmed") void carregar();
  };

  const excluir = async (ferias: FeriasRegistro) => {
    const ok = await windows.confirm({
      title: "Excluir Férias",
      description: `Excluir as Férias de ${ferias.nomeColaborador}?`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${BASE}/${ferias.id}?version=${ferias.version}`, { method: "DELETE" });
      feedback.notify({ type: "success", title: "Férias excluídas." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao excluir as Férias."));
    }
    void carregar();
  };

  const nomeLoja = (codigo: number) => contexto.lojas.find((l) => l.codigo === codigo)?.nome || `Filial ${codigo}`;
  const colunas: DataTableColumn<FeriasRegistro>[] = [
    { key: "colaborador", label: "Colaborador", value: (f) => f.nomeColaborador, searchable: true, sortable: true },
    { key: "loja", label: "Filial", value: (f) => nomeLoja(f.codigoLoja), sortable: true },
    { key: "inicio", label: "Início", value: (f) => f.dataInicio, format: "date", sortable: true },
    { key: "fim", label: "Fim", value: (f) => f.dataFim, format: "date", sortable: true },
    { key: "dias", label: "Dias", value: (f) => diasInclusivos(f.dataInicio, f.dataFim), format: "number", sortable: true },
    { key: "observacao", label: "Observação", value: (f) => f.observacao ?? "–", searchable: true },
    { key: "lancadoPor", label: "Lançado por", value: (f) => f.lancadoPor ?? "" },
  ];

  return (
    <Stack gap="section">
      <HeaderActions>
        <Show on="lgUp">
          <Button onClick={() => void abrir()}>
            <Plus />
            Lançar Férias
          </Button>
        </Show>
        <Show on="belowLg">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Mais ações" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void abrir()}>
                <Plus />
                Lançar Férias
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </HeaderActions>
      <Stack direction="row" align="end" gap="section" wrap>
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
      <DataTable
        scroll="page"
        columns={colunas}
        rows={registros}
        getRowId={(f) => f.id}
        loading={carregando}
        title="Férias da Filial"
        emptyMessage="Nenhuma Férias registrada."
        search={{ placeholder: "Buscar Colaborador" }}
        rowActions={(f) => (
          <Stack direction="row" gap="tight">
            <Button size="icon" variant="outline" aria-label={`Editar Férias de ${f.nomeColaborador}`} onClick={() => void abrir(f)}>
              <Pencil />
            </Button>
            <Button size="icon" variant="outline" tone="destructive" aria-label={`Excluir Férias de ${f.nomeColaborador}`} onClick={() => void excluir(f)}>
              <Trash2 />
            </Button>
          </Stack>
        )}
      />
    </Stack>
  );
}

/** Tela Férias: o Colaborador consulta as próprias; o gestor lança e gerencia as da sua Filial. */
export function FeriasPage() {
  const { contexto, falha, carregar } = useContexto<Contexto>(`${BASE}/contexto`, "Erro ao carregar as Férias.");
  const [aba, setAba] = useTabParam<"minhas" | "loja">(contexto ? [contexto.podeVer && "minhas", contexto.podeGerenciar && "loja"] : []);

  if (!contexto) return falha ? <FalhaAoCarregar titulo="Não foi possível carregar as Férias" descricao={falha} onTentarNovamente={carregar} /> : null;
  if (!aba) return null;
  return (
    <Stack gap="section">
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          {contexto.podeVer && <TabsTrigger value="minhas">Minhas Férias</TabsTrigger>}
          {contexto.podeGerenciar && <TabsTrigger value="loja">Férias da Filial</TabsTrigger>}
        </TabsList>
      </Tabs>
      {aba === "minhas" ? <MinhasFerias contexto={contexto} /> : <FeriasDaLoja contexto={contexto} />}
    </Stack>
  );
}
