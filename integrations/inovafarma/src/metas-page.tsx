import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, MoreHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@platform/ui/components/badge";
import { Button } from "@platform/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@platform/ui/components/dropdown-menu";
import { Show, Stack } from "@platform/ui/components/layout";
import { Tabs, TabsList, TabsTrigger } from "@platform/ui/components/tabs";
import { useTabParam } from "@platform/ui/hooks/use-tab-param";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { useUi } from "@platform/ui/imperative/provider";
import { apiFetch } from "@platform/ui/lib/api";
import { AcompanhamentoMetas, type VisualizacaoMetas } from "./acompanhamento-tab";
import { AlvoPadraoWindow } from "./alvo-padrao-window";
import { formatarValor, indicadorPorId } from "./indicadores";
import { MinhasMetas } from "./minhas-metas-tab";
import { MontarMetas, type LojaMetas } from "./montar-metas-tab";
import type { Periodo } from "./periodos";
import { PremioVisual } from "./premio-visual";
import { EXIBICAO_LABEL, faixasPorValor, indicadorDoTipo } from "./tipos-meta";
import { BASE, TipoMetaWindow, type TipoMetaComPremio, type TipoMetaSalvo } from "./tipo-meta-window";
import { API } from "./inovafarma-api";
import { useLatestFetch } from "./use-latest-fetch";
import { FalhaAoCarregar, useContexto } from "./contexto";

/** Aba Tipos de Meta: cadastro dos Tipos com a prévia do Prêmio. */
function TiposDeMeta() {
  const { feedback, windows } = useUi();
  const [tipos, setTipos] = useState<TipoMetaComPremio[]>([]);
  const [carregando, setCarregando] = useState(true);
  const novaConsulta = useLatestFetch();

  const carregar = useCallback(async () => {
    const vale = novaConsulta();
    setCarregando(true);
    try {
      const lista = await apiFetch<TipoMetaComPremio[]>(BASE);
      if (vale()) setTipos(lista);
    } catch (err: unknown) {
      if (vale()) feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar os Tipos de Meta."));
    } finally {
      if (vale()) setCarregando(false);
    }
  }, [feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const abrir = async (tipo?: TipoMetaComPremio) => {
    const resultado = await windows.open<TipoMetaSalvo>({
      surface: "dialog",
      size: "full",
      title: tipo ? "Alterar Tipo de Meta" : "Novo Tipo de Meta",
      description: "O que a Meta mede e como paga o Prêmio. Uma alteração afeta só os Períodos abertos.",
      content: () => <TipoMetaWindow tipo={tipo} />,
    });
    void carregar();
    if (resultado.status !== "confirmed" || !resultado.value.alvoPadraoMudou) return;
    const salvo = resultado.value.tipo;
    await windows.open<true>({
      surface: "sheet",
      title: salvo.indicador === "avaliacoes" ? "Aplicar o novo valor inicial" : "Aplicar o novo Alvo padrão",
      description: `Tipo de Meta "${salvo.nome}"`,
      content: () => <AlvoPadraoWindow tipo={salvo} />,
    });
  };

  const remover = async (tipo: TipoMetaComPremio) => {
    const abertos = tipo.periodosAbertos ?? [];
    const fechados = tipo.periodosFechados ?? [];
    const ok = await windows.confirm({
      title: "Remover Tipo de Meta",
      description: `Remover o Tipo de Meta "${tipo.nome}"?${abertos.length > 0 ? ` As Metas dele em ${abertos.join(", ")} também saem, com os Participantes e os Alvos.` : ""}${fechados.length > 0 ? ` O resultado dos Períodos fechados continua no Acompanhamento: ${fechados.join(", ")}.` : ""}`,
      confirmLabel: "Remover",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${BASE}/${tipo.id}?version=${tipo.version}`, { method: "DELETE" });
      feedback.notify({ type: "success", title: "Tipo de Meta removido." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao remover o Tipo de Meta."));
    }
    void carregar();
  };

  const colunas: DataTableColumn<TipoMetaComPremio>[] = [
    { key: "nome", label: "Tipo de Meta", value: (t) => t.nome, searchable: true, sortable: true, mobileRole: "primary" },
    { key: "indicador", label: "Indicador", value: (t) => indicadorPorId(t.indicador).nome, searchable: true, sortable: true },
    { key: "exibicao", label: "Exibição", value: (t) => EXIBICAO_LABEL[t.exibicao] },
    { key: "premio", label: "Prêmio", value: (t) => t.premio, render: (t) => <PremioVisual tipo={t} />, searchable: true, cellClassName: "min-w-64 whitespace-normal" },
    {
      key: "alvoPadrao",
      label: "Alvo padrão",
      value: (t) => (t.semAlvo ? "Sem Alvo" : faixasPorValor(t.regra) ? "Nas Faixas" : t.alvoPadrao === null ? "" : formatarValor(indicadorDoTipo(t), t.alvoPadrao)),
    },
    {
      key: "ativo",
      centered: true,
      label: "Situação",
      value: (t) => (t.ativo ? "Ativo" : "Inativo"),
      render: (t) => <Badge variant={t.ativo ? "success" : "secondary"}>{t.ativo ? "Ativo" : "Inativo"}</Badge>,
    },
  ];

  return (
    <Stack gap="section">
      <HeaderActions>
        <Show on="lgUp">
          <Button onClick={() => void abrir()}>
            <Plus />
            Novo Tipo de Meta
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
                Novo Tipo de Meta
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </HeaderActions>
      <DataTable
        scroll="page"
        columns={colunas}
        rows={tipos}
        getRowId={(t) => t.id}
        loading={carregando}
        title="Tipos de Meta"
        description="Um Tipo de Meta inativo sai do montador de Metas, mas continua nas Metas que já o usam."
        emptyMessage="Nenhum Tipo de Meta cadastrado."
        search={{ placeholder: "Buscar Tipo de Meta ou Indicador" }}
        rowActions={(t) => (
          <Stack direction="row" gap="tight">
            <Button size="icon" variant="outline" aria-label={`Alterar Tipo de Meta ${t.nome}`} onClick={() => void abrir(t)}>
              <Pencil />
            </Button>
            <Button size="icon" variant="outline" tone="destructive" aria-label={`Remover Tipo de Meta ${t.nome}`} onClick={() => void remover(t)}>
              <Trash2 />
            </Button>
          </Stack>
        )}
      />
    </Stack>
  );
}

interface Contexto {
  abas: { tipos: boolean; montar: boolean; acompanhamento: boolean; minhas: boolean };
  periodos: Periodo[];
  lojas: LojaMetas[];
  visualizacoes: VisualizacaoMetas[];
  avaliacoes?: { gerenciar: boolean; minhas: boolean };
}
type Aba = keyof Contexto["abas"];

/** Página Metas: construtor de Metas do InovaFarma, com as abas que a Permission libera. */
export function MetasPage() {
  const { contexto, falha, carregar } = useContexto<Contexto>(`${API}/metas/contexto`, "Erro ao abrir as Metas.");
  const [aba, setAba] = useTabParam<Aba>(
    contexto ? [contexto.abas.tipos && "tipos", contexto.abas.montar && "montar", contexto.abas.acompanhamento && "acompanhamento", contexto.abas.minhas && "minhas"] : [],
  );

  if (!contexto) return falha ? <FalhaAoCarregar titulo="Não foi possível abrir as Metas" descricao={falha} onTentarNovamente={carregar} /> : null;
  if (!aba) return null;
  return (
    <Stack gap="section">
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          {contexto.abas.tipos && <TabsTrigger value="tipos">Tipos de Meta</TabsTrigger>}
          {contexto.abas.montar && <TabsTrigger value="montar">Montar Metas</TabsTrigger>}
          {contexto.abas.acompanhamento && <TabsTrigger value="acompanhamento">Acompanhamento</TabsTrigger>}
          {contexto.abas.minhas && <TabsTrigger value="minhas">Minhas Metas</TabsTrigger>}
        </TabsList>
      </Tabs>
      {aba === "tipos" && <TiposDeMeta />}
      {aba === "montar" && <MontarMetas periodos={contexto.periodos} lojas={contexto.lojas} />}
      {aba === "acompanhamento" && <AcompanhamentoMetas periodos={contexto.periodos} visualizacoes={contexto.visualizacoes} lerAvaliacoes={contexto.avaliacoes?.gerenciar ?? false} />}
      {aba === "minhas" && <MinhasMetas periodos={contexto.periodos} lerAvaliacoes={contexto.avaliacoes?.minhas ?? false} />}
    </Stack>
  );
}
