import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Pencil, Plus, Save, Target, Trash2, MoreHorizontal } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@platform/ui/components/alert";
import { Badge } from "@platform/ui/components/badge";
import { Button } from "@platform/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@platform/ui/components/dropdown-menu";
import { Label } from "@platform/ui/components/label";
import { PairGrid, Show, Stack, Text } from "@platform/ui/components/layout";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@platform/ui/components/select";
import { Switch } from "@platform/ui/components/switch";
import {
  DataTable,
  type DataTableColumn,
} from "@platform/ui/data-table/data-table";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { useUi } from "@platform/ui/imperative/provider";
import {
  WindowActions,
  WindowCancelButton,
  useWindow,
} from "@platform/ui/imperative/use-window";
import { abbreviateName } from "@platform/ui/lib/abbreviate-name";
import { apiFetch } from "@platform/ui/lib/api";
import { AlvoInput, rotuloAlvo } from "./alvo-input";
import { DefinirAlvoWindow } from "./alvo-padrao-window";
import { formatarValor, indicadorPorId, nomeDoAlvo, type IndicadorId } from "./indicadores";
import { indicadorDoTipo } from "./tipos-meta";
import { premioProprio, regraDoParticipante } from "./apuracao";
import {
  PremioParticipanteWindow,
  maximoPremio,
  resumoFaixas,
  resumoPremio,
} from "./premio-participante-window";
import type { Meta } from "./metas-store";
import { usaAlvo } from "./montar-metas";
import type { RegraPremio } from "./tipos-meta";
import { Input } from "@platform/ui/components/input";
import { MoneyInput } from "@platform/ui/components/money-input";
import type { TipoMetaComPremio } from "./tipo-meta-window";
import { useVisaoMetas, VisaoSelect } from "./metas-visualizacao";
import { Tooltip, TooltipContent, TooltipTrigger } from "@platform/ui/components/tooltip";
import { TrendTooltip } from "@platform/ui/components/trend";
import { API, json } from "./inovafarma-api";
import type { Periodo } from "./periodos";
import { PremioVisual } from "./premio-visual";
import { SeletorPeriodo, usePeriodoSelecionado } from "./periodo-selecionado";
import { useLatestFetch } from "./use-latest-fetch";

const BASE = `${API}/metas`;
const TODAS = "todas";

export interface LojaMetas {
  codigo: number;
  nome: string;
}

interface Colaborador {
  codigoColaborador: number;
  nome: string;
  ativo: boolean;
  /** Filiais confirmadas no Vínculo; sem nenhuma, só aparece em "Todas as Filiais". */
  lojas: number[];
}

export interface MetaVista extends Meta {
  tipo: TipoMetaComPremio;
  pendentes: number;
}

interface Montagem {
  somenteLeitura: boolean;
  copiadoDe: string | null;
  colaboradores: Colaborador[];
  metas: MetaVista[];
  tiposDisponiveis: { id: string; nome: string; indicador: IndicadorId }[];
}

/** Uma linha por Meta do Período; expande para os Participantes. */
const colunasMetas: DataTableColumn<MetaVista>[] = [
  {
    key: "meta",
    label: "Meta",
    value: (m) => m.tipo.nome,
    searchable: true,
    sortable: true,
    mobileRole: "primary",
  },
  {
    key: "indicador",
    label: "Indicador",
    value: (m) => indicadorPorId(m.tipo.indicador).nome,
    searchable: true,
  },
  { key: "premio", label: "Prêmio", value: (m) => m.tipo.premio, render: (m) => <PremioVisual tipo={m.tipo} />, cellClassName: "min-w-64 whitespace-normal" },
  {
    key: "participantes",
    label: "Participantes",
    value: (m) => m.participantes.length,
    format: "number",
    sortable: true,
  },
  {
    key: "pendentes",
    centered: true,
    label: "Pendentes",
    value: (m) => m.pendentes,
    render: (m) =>
      m.pendentes ? <Badge variant="warning">{m.pendentes}</Badge> : null,
  },
];

/** Adicionar Meta: escolhe um ou vários Tipos de Meta ativos de uma vez; cada um vira uma Meta do Período. */
function AdicionarMetaWindow({
  periodoId,
  tipos,
}: {
  periodoId: string;
  tipos: Montagem["tiposDisponiveis"];
}) {
  const { resolve } = useWindow<true>();
  const { feedback } = useUi();
  const [marcados, setMarcados] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const adicionar = async () => {
    if (marcados.length === 0)
      return feedback.notifyError(
        new Error("Escolha ao menos um Tipo de Meta."),
      );
    setEnviando(true);
    try {
      for (const tipoId of marcados)
        await apiFetch(BASE, json("POST", { periodoId, tipoId }));
      feedback.notify({
        type: "success",
        title:
          marcados.length === 1
            ? "Meta adicionada."
            : `${marcados.length} Metas adicionadas.`,
      });
      resolve(true);
    } catch (err: unknown) {
      feedback.notifyError(
        err instanceof Error ? err : new Error("Erro ao adicionar a Meta."),
      );
      resolve(true);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <>
      <Stack gap="section">
        <Stack direction="row" gap="field" wrap>
          <Button
            type="button"
            variant="outline"
            onClick={() => setMarcados(tipos.map((t) => t.id))}
          >
            Selecionar todos
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setMarcados([])}
          >
            Desmarcar todos
          </Button>
        </Stack>
        <Stack gap="field">
          {tipos.map((t) => (
            <Stack key={t.id} direction="row" gap="field" align="center">
              <Switch
                checked={marcados.includes(t.id)}
                onCheckedChange={(on: boolean) =>
                  setMarcados((m) =>
                    on ? [...m, t.id] : m.filter((id) => id !== t.id),
                  )
                }
                aria-label={t.nome}
              />
              <Text variant="small">
                {t.nome} · {indicadorPorId(t.indicador).nome}
              </Text>
            </Stack>
          ))}
        </Stack>
      </Stack>
      <WindowActions>
        <WindowCancelButton />
        <Button
          type="button"
          disabled={enviando}
          onClick={() => void adicionar()}
        >
          Adicionar
        </Button>
      </WindowActions>
    </>
  );
}

/** Participação editada na tela e ainda não salva. */
interface Edicao {
  participa: boolean;
  alvo: number | null;
}
/** Edições por Meta e por Colaborador. */
type Edicoes = Record<string, Record<number, Edicao>>;

interface Alteracao {
  meta: MetaVista;
  codigoColaborador: number;
  nome: string;
  /** Participação editada; ausente numa alteração só do Prêmio. */
  edicao?: Edicao;
  /** Prêmio editado na célula: a regra própria, ou null para voltar ao Prêmio do Tipo de Meta. */
  premio?: RegraPremio | null;
  antes: string;
  depois: string;
}

/** Resumo das alterações antes de salvar; grava Meta a Meta, uma Participação por vez, seguindo a `version` devolvida. */
function SalvarAlteracoesWindow({ alteracoes }: { alteracoes: Alteracao[] }) {
  const { resolve } = useWindow<true>();
  const { feedback } = useUi();
  const [enviando, setEnviando] = useState(false);
  const salvar = async () => {
    setEnviando(true);
    const versoes = new Map<string, number>();
    try {
      for (const a of alteracoes) {
        const version = versoes.get(a.meta.id) ?? a.meta.version;
        if (!a.edicao) {
          const salva = await apiFetch<MetaVista>(`${BASE}/${a.meta.id}/participantes/${a.codigoColaborador}/premio`, json("PUT", { version, premio: a.premio ?? null }));
          versoes.set(a.meta.id, salva.version);
          continue;
        }
        const corpo = {
          version,
          participa: a.edicao.participa,
          ...(a.edicao.participa && a.edicao.alvo !== null
            ? { alvo: a.edicao.alvo }
            : {}),
        };
        const salva = await apiFetch<MetaVista>(
          `${BASE}/${a.meta.id}/participantes/${a.codigoColaborador}`,
          json("PUT", corpo),
        );
        versoes.set(a.meta.id, salva.version);
      }
      feedback.notify({
        type: "success",
        title:
          alteracoes.length === 1
            ? "Alteração salva."
            : `${alteracoes.length} alterações salvas.`,
      });
    } catch (err: unknown) {
      feedback.notifyError(
        err instanceof Error ? err : new Error("Erro ao salvar as alterações."),
      );
    } finally {
      setEnviando(false);
    }
    resolve(true);
  };
  const colunas: DataTableColumn<Alteracao>[] = [
    { key: "meta", label: "Meta", value: (a) => a.meta.tipo.nome, cellClassName: "whitespace-normal" },
    {
      key: "colaborador",
      label: "Colaborador",
      value: (a) => a.nome,
      mobileRole: "primary",
      cellClassName: "whitespace-normal",
    },
    { key: "antes", label: "Antes", value: (a) => a.antes, cellClassName: "whitespace-normal" },
    { key: "depois", label: "Depois", value: (a) => a.depois, cellClassName: "whitespace-normal" },
  ];
  return (
    <>
      <DataTable
        scroll="page"
        columns={colunas}
        rows={alteracoes}
        getRowId={(a) => `${a.meta.id}-${a.codigoColaborador}-${a.edicao ? "participacao" : "premio"}`}
      />
      <WindowActions>
        <WindowCancelButton>Voltar</WindowCancelButton>
        <Button type="button" disabled={enviando} onClick={() => void salvar()}>
          Salvar
        </Button>
      </WindowActions>
    </>
  );
}

/** Uma Meta do Período: os Colaboradores com o checkbox de Participante e o Alvo de cada um. */
/** Confirmação e exclusão de uma Meta do Período, compartilhada entre as visões Por Meta e Tabela. */
function useRemoverMeta(periodoNome: string, recarregar: () => void) {
  const { feedback, windows } = useUi();
  return useCallback(
    async (meta: MetaVista) => {
      const ok = await windows.confirm({
        title: "Remover Meta",
        description: `Remover a Meta "${meta.tipo.nome}" de ${periodoNome}, com os ${meta.participantes.length} Participantes e os Alvos deles?`,
        confirmLabel: "Remover",
        destructive: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`${BASE}/${meta.id}?version=${meta.version}`, {
          method: "DELETE",
        });
        feedback.notify({ type: "success", title: "Meta removida." });
      } catch (err: unknown) {
        feedback.notifyError(
          err instanceof Error ? err : new Error("Erro ao remover a Meta."),
        );
      }
      recarregar();
    },
    [feedback, periodoNome, recarregar, windows],
  );
}

/** Ações de uma Meta na coluna Ações: Definir Alvo (ou valor inicial) e remover. */
function AcoesDaMeta({
  meta,
  somenteLeitura,
  periodoNome,
  recarregar,
}: {
  meta: MetaVista;
  somenteLeitura: boolean;
  periodoNome: string;
  recarregar: () => void;
}) {
  const { windows } = useUi();
  const remover = useRemoverMeta(periodoNome, recarregar);
  const avaliacoes = meta.tipo.indicador === "avaliacoes";
  const definirAlvo = async () => {
    const r = await windows.open<true>({
      surface: "sheet",
      title: avaliacoes ? "Definir valor inicial" : "Definir Alvo",
      description: `Meta "${meta.tipo.nome}" · ${periodoNome}`,
      content: () => (
        <DefinirAlvoWindow
          indicador={indicadorDoTipo(meta.tipo)}
          meta={{
            id: meta.periodoId,
            name: periodoNome,
            metaId: meta.id,
            version: meta.version,
            participantes: meta.participantes,
          }}
        />
      ),
    });
    if (r.status === "confirmed") recarregar();
  };

  return (
    <Stack direction="row" gap="tight" justify="end">
      {!somenteLeitura && usaAlvo(meta.tipo) && (
        <Button variant="outline" onClick={() => void definirAlvo()}>
          <Target />
          {avaliacoes ? "Definir valor inicial" : "Definir Alvo"}
        </Button>
      )}
      {!somenteLeitura && (
        <Button
          size="icon"
          variant="outline"
          tone="destructive"
          aria-label={`Remover a Meta ${meta.tipo.nome}`}
          onClick={() => void remover(meta)}
        >
          <Trash2 />
        </Button>
      )}
    </Stack>
  );
}

/** O que a tela mostra de um Colaborador na Meta: a edição pendente ou o que está salvo. */
const participacao = (
  meta: MetaVista,
  edicoes: Record<number, Edicao> | undefined,
  codigo: number,
): Edicao => {
  const editada = edicoes?.[codigo];
  if (editada) return editada;
  const p = meta.participantes.find((x) => x.codigoColaborador === codigo);
  return p
    ? { participa: true, alvo: p.alvo }
    : { participa: false, alvo: null };
};

/** Uma Meta do Período: os Colaboradores com o Participa e o Alvo editáveis na própria linha. */
function MetaDoPeriodo({
  meta,
  colaboradores,
  somenteLeitura,
  estado,
  editar,
  atualizar,
}: {
  meta: MetaVista;
  colaboradores: Colaborador[];
  somenteLeitura: boolean;
  estado: VisaoProps["estado"];
  editar: VisaoProps["editar"];
  atualizar: (meta: MetaVista) => void;
}) {
  const alterarPremio = useAlterarPremio(atualizar);
  const metas = useMemo(() => [meta], [meta]);
  const participantes = useMemo(() => new Map(meta.participantes.map((p) => [p.codigoColaborador, p])), [meta]);
  // Os Colaboradores inativos só aparecem enquanto participam.
  const linhas = useLinhas(
    metas,
    colaboradores.filter((c) => c.ativo || participantes.has(c.codigoColaborador)),
    estado,
  );

  const colunas = useMemo(() => {
    const indicador = indicadorDoTipo(meta.tipo);
    const participante = (l: LinhaTabela) => participantes.get(l.colaborador.codigoColaborador);
    const cols: DataTableColumn<LinhaTabela>[] = [
      {
        key: "participa",
        label: "Participa",
        value: (l) => (estadoDaMeta(l, meta.id).participa ? "Sim" : "Não"),
        render: (l) => {
          const e = estadoDaMeta(l, meta.id);
          return (
            <Switch
              checked={e.participa}
              disabled={somenteLeitura}
              onCheckedChange={(on: boolean) => editar(meta, l.colaborador.codigoColaborador, { participa: on, alvo: e.alvo })}
              aria-label={`${l.colaborador.nome} participa da Meta ${meta.tipo.nome}`}
            />
          );
        },
      },
      {
        key: "nome",
        label: "Colaborador",
        value: (l) => l.colaborador.nome,
        searchable: true,
        sortable: true,
        mobileRole: "primary",
      },
    ];
    if (usaAlvo(meta.tipo))
      cols.push({
        key: "alvo",
        label: pagaSaldo(meta) ? "Prêmio" : nomeDoAlvo(indicador),
        value: (l) => textoParticipacao(meta, estadoDaMeta(l, meta.id)),
        render: (l) => {
          const e = estadoDaMeta(l, meta.id);
          if (!e.participa) return null;
          if (somenteLeitura) return e.alvo === null ? <Badge variant="warning">Pendente</Badge> : formatarValor(indicador, e.alvo);
          return (
            <AlvoInput
              indicador={indicador}
              valor={e.alvo}
              onChange={(alvo) => editar(meta, l.colaborador.codigoColaborador, { participa: true, alvo })}
              label={`${pagaSaldo(meta) ? "Prêmio" : rotuloAlvo(indicador)} de ${l.colaborador.nome}`}
            />
          );
        },
      });
    if (meta.tipo.regra.tipo !== "saldo")
      cols.push({
        key: "premio",
        label: "Prêmio",
        value: (l) => {
          const p = participante(l);
          return p ? resumoPremio(regraDoParticipante(meta.tipo.regra, p), indicador) : "";
        },
        render: (l) => {
          const p = participante(l);
          if (!p) return null;
          return (
            <Stack direction="row" gap="tight" align="center">
              <PremioVisual tipo={{ ...meta.tipo, regra: regraDoParticipante(meta.tipo.regra, p), alvoPadrao: p.alvo }} />
              {premioProprio(meta.tipo.regra, p) !== null && <Badge variant="secondary">Próprio</Badge>}
            </Stack>
          );
        },
      });
    return cols;
  }, [meta, participantes, somenteLeitura, editar]);

  const acoes = useCallback(
    (l: LinhaTabela) =>
      !somenteLeitura && meta.tipo.regra.tipo !== "saldo" && participantes.has(l.colaborador.codigoColaborador) ? (
        <Button size="icon" variant="outline" aria-label={`Alterar o Prêmio de ${l.colaborador.nome}`} onClick={() => void alterarPremio(meta, l.colaborador)}>
          <Pencil />
        </Button>
      ) : null,
    [somenteLeitura, meta, participantes, alterarPremio],
  );

  return (
    <DataTable
      scroll="page"
      columns={colunas}
      rows={linhas}
      getRowId={idDaLinha}
      title="Participantes"
      emptyMessage="Nenhum Colaborador nesta Filial."
      search={{ placeholder: "Buscar Colaborador" }}
      rowActions={acoes}
    />
  );
}

/** A mesma Meta (Tipo de Meta) no Período anterior: Alvo e Realizado de cada Participante. */
interface ResultadoAnterior {
  codigoColaborador: number;
  alvo: number | null;
  realizado: number;
  atingimento: number | null;
  atingida: boolean | null;
}
interface Anterior {
  periodo: { id: string; name: string } | null;
  metas: { tipoId: string; participantes: ResultadoAnterior[] }[];
}

/** O valor do Prêmio editável na célula: o R$ (ou o % do Percentual do valor vendido). As Faixas em R$ só pelo lápis. */
const valorDoPremio = (r: RegraPremio): number | null =>
  r.tipo === "fixo" || r.tipo === "proporcional" || r.tipo === "faixasPercentuais" ? r.valorCentavos : r.tipo === "percentual" ? r.percentual : null;
const comValorDoPremio = (r: RegraPremio, v: number): RegraPremio =>
  r.tipo === "percentual" ? { ...r, percentual: v } : r.tipo === "fixo" || r.tipo === "proporcional" || r.tipo === "faixasPercentuais" ? { ...r, valorCentavos: v } : r;
/** A regra que o Participante tem hoje: a própria ou a do Tipo de Meta. */
const regraAtual = (meta: MetaVista, codigo: number): RegraPremio => {
  const p = meta.participantes.find((x) => x.codigoColaborador === codigo);
  return p ? regraDoParticipante(meta.tipo.regra, p) : meta.tipo.regra;
};
/** O Prêmio que a regra fica com o valor da célula: null quando volta a ser o do Tipo de Meta. */
const premioCom = (meta: MetaVista, codigo: number, v: number): RegraPremio | null => {
  const nova = comValorDoPremio(regraAtual(meta, codigo), v);
  return JSON.stringify(nova) === JSON.stringify(meta.tipo.regra) ? null : nova;
};

/** Campo do Prêmio na célula: R$ em centavos ou %. */
function PremioInput({ percentual, valor, onChange, label, disabled }: { percentual: boolean; valor: number; onChange: (v: number | null) => void; label: string; disabled: boolean }) {
  const [texto, setTexto] = useState(String(valor).replace(".", ","));
  useEffect(() => {
    setTexto((t) => (Number(t.replace(",", ".")) === valor ? t : String(valor).replace(".", ",")));
  }, [valor]);
  if (!percentual)
    return <MoneyInput value={valor / 100} disabled={disabled} onValueChange={(v) => onChange(v >= 0 ? Math.round(v * 100) : null)} aria-label={label} />;
  return (
    <Input
      inputMode="decimal"
      value={texto}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => {
        setTexto(e.target.value);
        const n = Number(e.target.value.trim().replace(",", "."));
        onChange(e.target.value.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null);
      }}
    />
  );
}

/** Meta de Avaliações: o valor inicial é o Prêmio, do qual as Avaliações descontam; fica na coluna Prêmio, não como Alvo. */
const pagaSaldo = (meta: MetaVista) => meta.tipo.regra.tipo === "saldo";

/** O Prêmio de quem participa de uma Meta de Avaliações: o valor inicial, editável na célula. */
function CelulaSaldo({ meta, colaborador, estado, editar, somenteLeitura }: { meta: MetaVista; colaborador: Colaborador; estado: Edicao; editar: (edicao: Edicao) => void; somenteLeitura: boolean }) {
  const indicador = indicadorDoTipo(meta.tipo);
  if (!estado.participa) return null;
  if (somenteLeitura) return estado.alvo === null ? <Badge variant="warning">Pendente</Badge> : formatarValor(indicador, estado.alvo);
  return <AlvoInput indicador={indicador} valor={estado.alvo} onChange={(alvo) => editar({ participa: true, alvo })} label={`Prêmio de ${colaborador.nome} na Meta ${meta.tipo.nome}`} />;
}

/** Participa e Alvo de um Colaborador numa Meta, editáveis na célula: digitar o Alvo já liga o Participa. */
function CelulaParticipacao({
  meta,
  colaborador,
  estado,
  editar,
  somenteLeitura,
}: {
  meta: MetaVista;
  colaborador: Colaborador;
  estado: Edicao;
  editar: (edicao: Edicao) => void;
  somenteLeitura: boolean;
}) {
  const indicador = indicadorDoTipo(meta.tipo);
  const comAlvo = usaAlvo(meta.tipo) && !pagaSaldo(meta);
  const salvo = participacao(meta, undefined, colaborador.codigoColaborador);
  if (somenteLeitura)
    return !estado.participa ? (
      <Text variant="small" tone="muted">
        Não participa
      </Text>
    ) : !comAlvo ? (
      "Participa"
    ) : estado.alvo === null ? (
      <Badge variant="warning">Pendente</Badge>
    ) : (
      formatarValor(indicador, estado.alvo)
    );
  return (
    <Stack direction="row" gap="tight" align="center">
      <Switch
        checked={estado.participa}
        onCheckedChange={(on: boolean) => editar(on ? { participa: true, alvo: estado.alvo ?? salvo.alvo } : { participa: false, alvo: salvo.alvo })}
        aria-label={`${colaborador.nome} participa da Meta ${meta.tipo.nome}`}
      />
      {comAlvo && (
        <AlvoInput
          indicador={indicador}
          valor={estado.participa ? estado.alvo : null}
          onChange={(alvo) => editar({ participa: alvo !== null || estado.participa, alvo })}
          label={`${rotuloAlvo(indicador)} de ${colaborador.nome} na Meta ${meta.tipo.nome}`}
        />
      )}
    </Stack>
  );
}

/** Texto da participação para busca, ordenação e impressão. */
const textoParticipacao = (meta: MetaVista, e: Edicao) =>
  !e.participa ? "" : !usaAlvo(meta.tipo) ? "Participa" : e.alvo === null ? "Pendente" : formatarValor(indicadorDoTipo(meta.tipo), e.alvo);

interface VisaoProps {
  metas: MetaVista[];
  colaboradores: Colaborador[];
  somenteLeitura: boolean;
  estado: (meta: MetaVista, codigo: number) => Edicao;
  editar: (meta: MetaVista, codigo: number, edicao: Edicao) => void;
  loading: boolean;
}

/** Opções da impressão do Montar Metas: todas as Metas saem; por padrão, o Prêmio só onde o Colaborador o vê. */
function ImprimirMetasWindow() {
  const { resolve } = useWindow<boolean>();
  const [soVisivel, setSoVisivel] = useState(true);
  return (
    <>
      <Stack direction="row" gap="field" align="center">
        <Switch checked={soVisivel} onCheckedChange={(on: boolean) => setSoVisivel(on)} aria-label="Imprimir o Prêmio só das Metas que o mostram ao Colaborador" />
        <Text variant="small">Imprimir o Prêmio só das Metas que o mostram ao Colaborador</Text>
      </Stack>
      <WindowActions>
        <WindowCancelButton />
        <Button type="button" onClick={() => resolve(soVisivel)}>
          Imprimir
        </Button>
      </WindowActions>
    </>
  );
}

/** Abre a janela do Prêmio do Participante (Faixas em R$, que não cabem numa célula) e atualiza a Meta gravada. */
function useAlterarPremio(atualizar: (meta: MetaVista) => void) {
  const { windows } = useUi();
  return useCallback(
    async (meta: MetaVista, c: Colaborador) => {
      const participante = meta.participantes.find((p) => p.codigoColaborador === c.codigoColaborador);
      if (!participante) return;
      const r = await windows.open<MetaVista>({
        surface: "dialog",
        title: "Prêmio do Participante",
        description: `${c.nome} · Meta "${meta.tipo.nome}". Começa com o Prêmio do Tipo de Meta.`,
        content: () => <PremioParticipanteWindow meta={meta} participante={participante} />,
      });
      if (r.status === "confirmed") atualizar(r.value);
    },
    [windows, atualizar],
  );
}

/** Edição do Prêmio na célula, comum à Tabela e ao Por Colaborador. */
interface EdicaoPremioProps {
  atualizar: (meta: MetaVista) => void;
  premio: (meta: MetaVista, codigo: number) => number | undefined;
  editarPremio: (meta: MetaVista, codigo: number, valor: number | null) => void;
}

/** Uma linha da Tabela: o Colaborador e a participação dele em cada Meta. Mantém a identidade enquanto nada muda nela. */
interface LinhaTabela {
  colaborador: Colaborador;
  estados: Record<string, Edicao>;
  /** Valor do Prêmio editado e ainda não salvo, por Meta. */
  premios: Record<string, number | undefined>;
}
const idDaLinha = (l: LinhaTabela) => String(l.colaborador.codigoColaborador);
const estadoDaMeta = (linha: { estados: Record<string, Edicao> }, metaId: string): Edicao => {
  const estado = linha.estados[metaId];
  if (!estado) throw new Error(`A linha não tem estado para a Meta ${metaId}.`);
  return estado;
};

const mesmaEdicao = (a: Edicao | undefined, b: Edicao) => a !== undefined && a.participa === b.participa && a.alvo === b.alvo;

/** Prêmio do Participante na própria célula: o valor editável (Faixas em R$ pelo lápis) e o selo do Prêmio próprio. */
function CelulaPremio({
  meta,
  colaborador,
  participa,
  pendente,
  somenteLeitura,
  editar,
  alterar,
}: {
  meta: MetaVista;
  colaborador: Colaborador;
  participa: boolean;
  /** Valor editado e ainda não salvo. */
  pendente: number | undefined;
  somenteLeitura: boolean;
  editar: (meta: MetaVista, codigo: number, valor: number | null) => void;
  alterar: (meta: MetaVista, c: Colaborador) => void;
}) {
  const p = meta.participantes.find((x) => x.codigoColaborador === colaborador.codigoColaborador);
  const regra = regraAtual(meta, colaborador.codigoColaborador);
  const proprio = p !== undefined && premioProprio(meta.tipo.regra, p) !== null;
  const valor = valorDoPremio(regra);
  const indicador = indicadorDoTipo(meta.tipo);
  const faixas = resumoFaixas(regra, indicador);
  if (!participa) return null;
  if (somenteLeitura || valor === null)
    return (
      <Stack direction="row" gap="tight" align="center">
        {faixas.length > 0 ? (
          <Stack gap="none">
            {faixas.map((f) => (
              <Stack key={f.ponto} direction="row" gap="tight" align="center">
                <Text variant="small">{f.ponto}</Text>
                <ArrowRight size={14} aria-label="paga" />
                <Text variant="small">{f.paga}</Text>
              </Stack>
            ))}
          </Stack>
        ) : (
          // O Prêmio descritivo pode ser longo: o texto inteiro fica no tooltip.
          <Tooltip>
            <TooltipTrigger render={<Text variant="small" truncate />}>{resumoPremio(regra, indicador)}</TooltipTrigger>
            <TooltipContent>{resumoPremio(regra, indicador)}</TooltipContent>
          </Tooltip>
        )}
        {proprio && <Badge variant="secondary">Próprio</Badge>}
        {!somenteLeitura && p && (
          <Button size="icon" variant="outline" aria-label={`Alterar o Prêmio de ${colaborador.nome} na Meta ${meta.tipo.nome}`} onClick={() => alterar(meta, colaborador)}>
            <Pencil />
          </Button>
        )}
      </Stack>
    );
  return (
    <Stack direction="row" gap="tight" align="center">
      <PremioInput
        percentual={regra.tipo === "percentual"}
        valor={pendente ?? valor}
        disabled={false}
        onChange={(v) => editar(meta, colaborador.codigoColaborador, v)}
        label={`Prêmio de ${colaborador.nome} na Meta ${meta.tipo.nome}`}
      />
      {(proprio || pendente !== undefined) && <Badge variant="secondary">Próprio</Badge>}
    </Stack>
  );
}

/** As linhas de Colaborador com a participação e o Prêmio pendente em cada Meta; quem não mudou mantém a mesma linha. */
function useLinhas(metas: MetaVista[], colaboradores: Colaborador[], estado: VisaoProps["estado"], premio?: EdicaoPremioProps["premio"]): LinhaTabela[] {
  // Reaproveita a linha anterior quando nenhuma participação dela mudou: o DataTable não a redesenha.
  const cache = useRef(new Map<number, LinhaTabela>());
  return colaboradores.map((c) => {
    const antiga = cache.current.get(c.codigoColaborador);
    const estados: Record<string, Edicao> = {};
    const premios: Record<string, number | undefined> = {};
    let igual = antiga !== undefined && antiga.colaborador === c;
    for (const m of metas) {
      premios[m.id] = premio?.(m, c.codigoColaborador);
      if (antiga?.premios[m.id] !== premios[m.id]) igual = false;
      const e = estado(m, c.codigoColaborador);
      const guardada = antiga?.estados[m.id];
      if (igual && guardada !== undefined && mesmaEdicao(guardada, e)) estados[m.id] = guardada;
      else {
        estados[m.id] = e;
        igual = false;
      }
    }
    if (igual && antiga && Object.keys(antiga.estados).length === metas.length) return antiga;
    const nova = { colaborador: c, estados, premios };
    cache.current.set(c.codigoColaborador, nova);
    return nova;
  });
}

/**
 * Visualização Tabela: uma linha por Colaborador; cada Meta mostra a Meta anterior, o Atingido anterior, a Meta e o Prêmio.
 * Setas navegam pelas Novas metas. Colunas e linhas são estáveis: digitar redesenha só a linha editada.
 */
function TabelaMontarMetas({
  metas,
  colaboradores,
  somenteLeitura,
  estado,
  editar,
  loading,
  anterior,
  atualizar,
  premio,
  editarPremio,
  reordenar,
  removerMeta,
  impressao,
}: VisaoProps & {
  anterior: Anterior | null;
  atualizar: (meta: MetaVista) => void;
  premio: (meta: MetaVista, codigo: number) => number | undefined;
  editarPremio: (meta: MetaVista, codigo: number, valor: number | null) => void;
  reordenar?: (fromId: string, toId: string) => void;
  removerMeta: (meta: MetaVista) => void;
  /** Subtítulo e nome do arquivo da impressão (Período, Filial e se há alterações não salvas). */
  impressao: { description: string; fileName: string };
}) {
  const alterarPremio = useAlterarPremio(atualizar);
  const { windows } = useUi();
  const [soPremioVisivel, setSoPremioVisivel] = useState(true);
  const prepararImpressao = async () => {
    const r = await windows.open<boolean>({
      surface: "dialog",
      title: "Imprimir Metas",
      description: "Todas as Metas são impressas. O Prêmio visível é o que o Tipo de Meta mostra ao Colaborador em Minhas Metas.",
      content: () => <ImprimirMetasWindow />,
    });
    if (r.status !== "confirmed") return false;
    setSoPremioVisivel(r.value);
    return true;
  };

  const linhas = useLinhas(metas, colaboradores, estado, premio);

  const colunas = useMemo(() => {
    const doAnterior = new Map((anterior?.metas ?? []).map((m) => [m.tipoId, new Map(m.participantes.map((p) => [p.codigoColaborador, p]))]));
    const cols: DataTableColumn<LinhaTabela>[] = [
      {
        key: "nome",
        label: "Colaborador",
        value: (l) => l.colaborador.nome,
        // No papel, maior e abreviado pela regra do passaporte para não alargar a coluna.
        printValue: (l) => (
          <Text variant="large" weight="semibold">
            {abbreviateName(l.colaborador.nome, 24)}
          </Text>
        ),
        searchable: true,
        sortable: true,
        mobileRole: "primary",
        nowrap: true,
      },
    ];
    for (const meta of metas) {
      const indicador = indicadorDoTipo(meta.tipo);
      const avaliacoes = meta.tipo.indicador === "avaliacoes";
      const antes = (l: LinhaTabela) => doAnterior.get(meta.tipoId)?.get(l.colaborador.codigoColaborador);
      const nomeMeta = avaliacoes ? "Prêmio" : indicador.direcao === "menor" ? "Limite" : "Meta";
      // R$ chegam em centavos; o DataTable formata em reais.
      const formato = indicador.unidade === "reais" ? "currency" : indicador.unidade === "percentual" ? "percent" : "number";
      const emExibicao = (v: number) => (indicador.unidade === "reais" ? v / 100 : v);
      const temPremio = meta.tipo.regra.tipo !== "saldo";
      // Uma célula por Meta: em cima o Período anterior, embaixo o que se edita; rótulo, valor, rótulo, valor.
      cols.push({
        key: meta.id,
        label: meta.tipo.nome,
        centered: true,
        divider: true,
        reorderable: !somenteLeitura,
        renderHeader: !somenteLeitura
          ? () => (
              <Stack direction="row" gap="tight" align="center" justify="center">
                <Text>{meta.tipo.nome}</Text>
                <Button
                  size="icon"
                  variant="outline"
                  tone="destructive"
                  aria-label={`Remover a Meta ${meta.tipo.nome}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removerMeta(meta);
                  }}
                >
                  <Trash2 />
                </Button>
              </Stack>
            )
          : undefined,
        value: (l) => textoParticipacao(meta, estadoDaMeta(l, meta.id)),
        render: (l) => {
          const a = antes(l);
          const estadoMeta = estadoDaMeta(l, meta.id);
          const atingidoTexto = a ? (
            <Text variant="small" tone={a.atingida === true ? "success" : "default"}>
              {formatarValor(indicador, a.realizado)}
            </Text>
          ) : null;
          const atingido = atingidoTexto ?? "–";
          const anteriorLinha = [
            ...(usaAlvo(meta.tipo)
              ? [{ label: `${nomeMeta} anterior`, value: a?.alvo === null || a?.alvo === undefined ? "–" : formatarValor(indicador, a.alvo) }]
              : []),
            {
              label: avaliacoes ? "Saldo anterior" : "Atingido anterior",
              // Como no Desempenho de Vendas: o tooltip compara o Atingido com a Meta anterior, em %.
              value:
                a && a.alvo !== null && atingidoTexto ? (
                  <TrendTooltip
                    title={indicador.nome}
                    trend={{ current: emExibicao(a.realizado), previous: emExibicao(a.alvo), label: `${nomeMeta} anterior`, format: formato, favorable: indicador.direcao === "menor" ? "down" : "up" }}
                  >
                    {atingidoTexto}
                  </TrendTooltip>
                ) : (
                  atingido
                ),
            },
          ];
          const atualLinha = [
            {
              label: avaliacoes || !usaAlvo(meta.tipo) ? "Participa" : nomeMeta,
              value: (
                <CelulaParticipacao
                  meta={meta}
                  colaborador={l.colaborador}
                  estado={estadoMeta}
                  editar={(e) => editar(meta, l.colaborador.codigoColaborador, e)}
                  somenteLeitura={somenteLeitura}
                />
              ),
            },
            ...(avaliacoes && estadoMeta.participa
              ? [
                  {
                    label: "Prêmio",
                    value: <CelulaSaldo meta={meta} colaborador={l.colaborador} estado={estadoMeta} editar={(e) => editar(meta, l.colaborador.codigoColaborador, e)} somenteLeitura={somenteLeitura} />,
                  },
                ]
              : []),
            ...(temPremio && estadoMeta.participa
              ? [
                  {
                    label: "Prêmio",
                    value: (
                      <CelulaPremio
                        meta={meta}
                        colaborador={l.colaborador}
                        participa
                        pendente={l.premios[meta.id]}
                        somenteLeitura={somenteLeitura}
                        editar={editarPremio}
                        alterar={(m, c) => void alterarPremio(m, c)}
                      />
                    ),
                  },
                ]
              : []),
          ];
          return <PairGrid pairs={2} rows={[anteriorLinha, atualLinha]} valueWidths={["13rem", "11rem"]} skipOffscreen />;
        },
        // No papel, o que está na tela (inclusive o ainda não salvo) em texto, sem os campos.
        printValue: (l) => {
          const a = antes(l);
          const e = estadoDaMeta(l, meta.id);
          const codigo = l.colaborador.codigoColaborador;
          const nova = !e.participa ? "Não participa" : !usaAlvo(meta.tipo) ? "Participa" : e.alvo === null ? "Pendente" : formatarValor(indicador, e.alvo);
          const pendente = l.premios[meta.id];
          const regra = pendente === undefined ? regraAtual(meta, codigo) : comValorDoPremio(regraAtual(meta, codigo), pendente);
          // Mesma grade da tela, com campos travados: rótulos e valores alinhados em todas as linhas do papel.
          const campo = (v: string) => <Input readOnly tabIndex={-1} value={v} />;
          const anteriorLinha = [
            ...(usaAlvo(meta.tipo)
              ? [{ label: `${nomeMeta} anterior`, value: campo(a?.alvo === null || a?.alvo === undefined ? "–" : formatarValor(indicador, a.alvo)) }]
              : []),
            { label: avaliacoes ? "Saldo anterior" : "Atingido anterior", value: campo(a ? formatarValor(indicador, a.realizado) : "–") },
          ];
          // Na impressão, o Prêmio de um Tipo que não o mostra ao Colaborador sai só se o gestor pediu.
          const imprimePremio = temPremio && e.participa && (!soPremioVisivel || meta.tipo.mostrarPremio);
          const atualLinha = [
            { label: nomeMeta, value: campo(nova) },
            ...(imprimePremio ? [{ label: "Prêmio", value: campo(maximoPremio(regra)) }] : []),
          ];
          return <PairGrid pairs={2} rows={[anteriorLinha, atualLinha]} valueWidths={["7rem", "8rem"]} />;
        },
        cellClassName: "min-w-md",
      });
    }
    return cols;
  }, [metas, anterior, somenteLeitura, editar, alterarPremio, editarPremio, removerMeta, soPremioVisivel]);

  return (
    <DataTable
      scroll="page"
      columns={colunas}
      rows={linhas}
      getRowId={idDaLinha}
      loading={loading}
      title="Metas do Período"
      description={
        anterior?.periodo
          ? `Referência do período anterior: ${anterior.periodo.name}. Preencha as metas dos participantes ou arraste os cabeçalhos para reordenar as colunas.`
          : "Preencha as metas dos participantes ou arraste os cabeçalhos para reordenar as colunas."
      }
      emptyMessage={metas.length === 0 ? "Nenhuma Meta. Use Adicionar Meta para escolher os Tipos de Meta deste Período." : "Nenhum Colaborador nesta Filial."}
      search={{ placeholder: "Buscar Colaborador" }}
      frozenUntil="nome"
      striped
      onColumnReorder={reordenar}
      print={{
        orientation: "landscape",
        description: impressao.description,
        fileName: impressao.fileName,
        prepare: prepararImpressao,
      }}
    />
  );
}

/** Visualização Por Colaborador: uma linha por Colaborador; expande para as Metas dele, com Participa e Alvo. */
function PorColaboradorMontarMetas({ metas, colaboradores, somenteLeitura, estado, editar, loading, atualizar, premio, editarPremio }: VisaoProps & EdicaoPremioProps) {
  const alterarPremio = useAlterarPremio(atualizar);
  const linhas = useLinhas(metas, colaboradores, estado, premio);
  const colunas = useMemo<DataTableColumn<LinhaTabela>[]>(() => {
    const pendentes = (l: LinhaTabela) =>
      metas.filter((m) => {
        const e = estadoDaMeta(l, m.id);
        return usaAlvo(m.tipo) && e.participa && e.alvo === null;
      }).length;
    return [
      { key: "nome", label: "Colaborador", value: (l) => l.colaborador.nome, searchable: true, sortable: true, mobileRole: "primary" },
      {
        key: "metas",
        label: "Participa de",
        value: (l) => metas.filter((m) => estadoDaMeta(l, m.id).participa).length,
        format: "number",
        sortable: true,
      },
      {
        key: "pendentes",
        centered: true,
        label: "Pendentes",
        value: pendentes,
        render: (l) => {
          const n = pendentes(l);
          return n ? <Badge variant="warning">{n}</Badge> : null;
        },
      },
    ];
  }, [metas]);
  const metasDaLinha = useCallback(
    (l: LinhaTabela) => {
      const codigo = l.colaborador.codigoColaborador;
      return (
        <DataTable
          scroll="page"
          columns={[
            { key: "meta", label: "Meta", value: (m: MetaVista) => m.tipo.nome, sortable: true, mobileRole: "primary" },
            { key: "indicador", label: "Indicador", value: (m: MetaVista) => indicadorPorId(m.tipo.indicador).nome },
            {
              key: "participacao",
              label: "Participa · Alvo",
              value: (m: MetaVista) => (pagaSaldo(m) ? (estadoDaMeta(l, m.id).participa ? "Participa" : "") : textoParticipacao(m, estadoDaMeta(l, m.id))),
              render: (m: MetaVista) => (
                <CelulaParticipacao
                  meta={m}
                  colaborador={l.colaborador}
                  estado={estadoDaMeta(l, m.id)}
                  editar={(e) => editar(m, codigo, e)}
                  somenteLeitura={somenteLeitura}
                />
              ),
            },
            {
              key: "premio",
              label: "Prêmio",
              value: (m: MetaVista) => (pagaSaldo(m) ? textoParticipacao(m, estadoDaMeta(l, m.id)) : resumoPremio(regraAtual(m, codigo), indicadorDoTipo(m.tipo))),
              render: (m: MetaVista) =>
                pagaSaldo(m) ? (
                  <CelulaSaldo meta={m} colaborador={l.colaborador} estado={estadoDaMeta(l, m.id)} editar={(e) => editar(m, codigo, e)} somenteLeitura={somenteLeitura} />
                ) : (
                  <CelulaPremio
                    meta={m}
                    colaborador={l.colaborador}
                    participa={estadoDaMeta(l, m.id).participa}
                    pendente={l.premios[m.id]}
                    somenteLeitura={somenteLeitura}
                    editar={editarPremio}
                    alterar={(mm, cc) => void alterarPremio(mm, cc)}
                  />
                ),
              cellClassName: "min-w-44 whitespace-normal",
            },
          ]}
          rows={metas}
          getRowId={(m) => m.id}
          emptyMessage="Nenhuma Meta neste Período."
        />
      );
    },
    [metas, somenteLeitura, editar, editarPremio, alterarPremio],
  );
  return (
    <DataTable
      scroll="page"
      columns={colunas}
      rows={linhas}
      getRowId={idDaLinha}
      loading={loading}
      title="Colaboradores"
      emptyMessage="Nenhum Colaborador nesta Filial."
      search={{ placeholder: "Buscar Colaborador" }}
      renderExpanded={metasDaLinha}
    />
  );
}

/** Aba Montar Metas: as Metas de cada Período, com Participantes, Alvos e Lista de Produtos. */
export function MontarMetas({
  periodos,
  lojas,
}: {
  periodos: Periodo[];
  lojas: LojaMetas[];
}) {
  const { feedback, windows } = useUi();
  const [periodoId, setPeriodoId] = usePeriodoSelecionado(periodos);
  const [loja, setLoja] = useState(TODAS);
  const [montagem, setMontagem] = useState<Montagem | null>(null);
  const { visao, salvar: salvarVisao, disponiveis } = useVisaoMetas("montar-metas", ["table", "by-colaborador", "by-meta"], "by-meta");
  const [anterior, setAnterior] = useState<Anterior | null>(null);
  const [edicoes, setEdicoes] = useState<Edicoes>({});
  /** Valor do Prêmio editado na Tabela, por Meta e por Colaborador. */
  const [premios, setPremios] = useState<Record<string, Record<number, number>>>({});
  const descartar = () => {
    setEdicoes({});
    setPremios({});
  };
  const novaConsulta = useLatestFetch();
  const periodo = periodos.find((p) => p.id === periodoId);

  /** `manterEdicoes`: depois do Definir Alvo, as edições ainda não salvas da tela continuam. */
  const carregar = useCallback(async (manterEdicoes = false) => {
    if (!periodoId) return;
    const vale = novaConsulta();
    try {
      const m = await apiFetch<Montagem>(
        `${BASE}?periodoId=${encodeURIComponent(periodoId)}`,
      );
      if (!vale()) return;
      setMontagem(m);
      if (!manterEdicoes) {
        setEdicoes({});
        setPremios({});
      }
      if (m.copiadoDe)
        feedback.notify({
          type: "success",
          title: `Metas copiadas de ${m.copiadoDe}.`,
          description: "Confira os Participantes novos e os pendentes.",
        });
    } catch (err: unknown) {
      if (vale())
        feedback.notifyError(
          err instanceof Error ? err : new Error("Erro ao carregar as Metas."),
        );
    }
  }, [periodoId, feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Só a Tabela mostra o Período anterior; ele apura no ERP, então vem à parte e não segura a montagem.
  useEffect(() => {
    if (!periodoId || visao !== "table") return;
    let vivo = true;
    setAnterior(null);
    apiFetch<Anterior>(`${BASE}/anterior?periodoId=${encodeURIComponent(periodoId)}`)
      .then((a) => vivo && setAnterior(a))
      .catch(() => vivo && setAnterior({ periodo: null, metas: [] }));
    return () => {
      vivo = false;
    };
  }, [periodoId, visao]);

  /** Definir Alvo (ou valor inicial) de uma Meta para vários Participantes, fora da visualização Por Meta. */
  const definirAlvo = async (meta: MetaVista) => {
    const avaliacoes = meta.tipo.indicador === "avaliacoes";
    const r = await windows.open<true>({
      surface: "sheet",
      title: avaliacoes ? "Definir valor inicial" : "Definir Alvo",
      description: `Meta "${meta.tipo.nome}" · ${periodo?.name ?? ""}`,
      content: () => (
        <DefinirAlvoWindow
          indicador={indicadorDoTipo(meta.tipo)}
          meta={{ id: meta.periodoId, name: periodo?.name ?? "", metaId: meta.id, version: meta.version, participantes: meta.participantes }}
        />
      ),
    });
    if (r.status === "confirmed") void carregar(true);
  };

  const adicionar = async () => {
    if (!montagem) return;
    const r = await windows.open<true>({
      surface: "sheet",
      title: "Adicionar Meta",
      description: `Escolha os Tipos de Meta de ${periodo?.name ?? "o Período"}. Todos os Colaboradores ativos entram como Participantes.`,
      content: () => (
        <AdicionarMetaWindow
          periodoId={periodoId}
          tipos={montagem.tiposDisponiveis}
        />
      ),
    });
    if (r.status === "confirmed") void carregar();
  };

  const atualizar = useCallback((meta: MetaVista) =>
    setMontagem(
      (m) =>
        m && { ...m, metas: m.metas.map((x) => (x.id === meta.id ? meta : x)) },
    ), []);

  /** Guarda a edição; voltar ao que está salvo desfaz a pendência. */
  const editar = useCallback((meta: MetaVista, codigo: number, edicao: Edicao) =>
    setEdicoes((atual) => {
      const daMeta = { ...(atual[meta.id] ?? {}) };
      const original = participacao(meta, undefined, codigo);
      if (
        original.participa === edicao.participa &&
        (!edicao.participa || original.alvo === edicao.alvo)
      )
        delete daMeta[codigo];
      else daMeta[codigo] = edicao;
      return { ...atual, [meta.id]: daMeta };
    }), []);

  /** Guarda o valor do Prêmio; voltar ao que está salvo desfaz a pendência. */
  const editarPremio = useCallback((meta: MetaVista, codigo: number, valor: number | null) =>
    setPremios((atual) => {
      const daMeta = { ...(atual[meta.id] ?? {}) };
      if (valor === null || valor === valorDoPremio(regraAtual(meta, codigo))) delete daMeta[codigo];
      else daMeta[codigo] = valor;
      return { ...atual, [meta.id]: daMeta };
    }), []);

  const nomeDe = (codigo: number) => montagem?.colaboradores.find((c) => c.codigoColaborador === codigo)?.nome ?? `Colaborador ${codigo}`;
  const alteracoesPremio: Alteracao[] = (montagem?.metas ?? []).flatMap((meta) =>
    Object.entries(premios[meta.id] ?? {}).map(([codigo, valor]) => {
      const premio = premioCom(meta, Number(codigo), valor);
      return {
        meta,
        codigoColaborador: Number(codigo),
        nome: nomeDe(Number(codigo)),
        premio,
        antes: `Prêmio ${resumoPremio(regraAtual(meta, Number(codigo)), indicadorDoTipo(meta.tipo))}`,
        depois: `Prêmio ${resumoPremio(premio ?? meta.tipo.regra, indicadorDoTipo(meta.tipo))}`,
      };
    }),
  );

  const alteracoesParticipacao: Alteracao[] = (montagem?.metas ?? []).flatMap((meta) =>
    Object.entries(edicoes[meta.id] ?? {}).map(([codigo, edicao]) => {
      const indicador = indicadorDoTipo(meta.tipo);
      const valor = (e: Edicao, novo: boolean) =>
        !e.participa
          ? "Não participa"
          : !usaAlvo(meta.tipo)
            ? "Participa"
            : e.alvo === null
              ? novo
                ? "Participa com o Alvo padrão"
                : "Participa · Alvo pendente"
              : `Participa · ${formatarValor(indicador, e.alvo)}`;
      const original = participacao(meta, undefined, Number(codigo));
      return {
        meta,
        codigoColaborador: Number(codigo),
        nome:
          montagem?.colaboradores.find(
            (c) => c.codigoColaborador === Number(codigo),
          )?.nome ?? `Colaborador ${codigo}`,
        edicao,
        antes: valor(original, false),
        depois: valor(edicao, !original.participa),
      };
    }),
  );

  // Participações primeiro: um Colaborador que entra agora já existe quando o Prêmio dele é gravado.
  const alteracoes = [...alteracoesParticipacao, ...alteracoesPremio];
  const lojaNome = loja === TODAS ? "Todas as Filiais" : lojas.find((l) => String(l.codigo) === loja)?.nome || `Filial ${loja}`;
  const impressao = {
    description: `${periodo?.name ?? ""} · ${lojaNome}${anterior?.periodo ? ` · Anterior: ${anterior.periodo.name}` : ""}${alteracoes.length ? ` · Com ${alteracoes.length} alteraç${alteracoes.length === 1 ? "ão" : "ões"} ainda não salva${alteracoes.length === 1 ? "" : "s"}` : ""}`,
    fileName: `Metas - ${periodo?.name ?? ""} - ${lojaNome}`,
  };

  const reordenarMetas = async (fromId: string, toId: string) => {
    if (!montagem || montagem.somenteLeitura) return;
    const ids = montagem.metas.map((m) => m.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, fromId);
    const porId = new Map(montagem.metas.map((m) => [m.id, m]));
    setMontagem((atual) => (atual ? { ...atual, metas: ids.flatMap((id) => porId.get(id) ?? []) } : atual));
    try {
      await apiFetch(`${BASE}/ordem`, json("PUT", { periodoId, ids }));
      feedback.notify({ type: "success", title: "Ordem das Metas atualizada." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao reordenar as Metas."));
    }
    void carregar(true);
  };

  const salvarAlteracoes = async () => {
    const r = await windows.open<true>({
      surface: "dialog",
      size: "full",
      title: "Salvar alterações",
      description: `${alteracoes.length} alteraç${alteracoes.length === 1 ? "ão" : "ões"} nas Metas de ${periodo?.name ?? "o Período"}.`,
      content: () => <SalvarAlteracoesWindow alteracoes={alteracoes} />,
    });
    if (r.status === "confirmed") void carregar();
  };
  // Funções estáveis: as colunas da Tabela dependem delas, e recriá-las redesenharia todas as linhas a cada tecla.
  const recarregar = useCallback(() => void carregar(), [carregar]);
  const removerMeta = useRemoverMeta(periodo?.name ?? "", recarregar);

  if (periodos.length === 0)
    return (
      <Alert>
        <AlertTitle>Nenhum Período de Fechamento</AlertTitle>
        <AlertDescription>
          Crie um Período de Fechamento para montar as Metas.
        </AlertDescription>
      </Alert>
    );

  const colaboradores = (montagem?.colaboradores ?? []).filter(
    (c) => loja === TODAS || c.lojas.includes(Number(loja)),
  );
  const metasDoPeriodo = montagem?.metas ?? [];
  const estadoDe = (meta: MetaVista, codigo: number) => participacao(meta, edicoes[meta.id], codigo);
  const premioDe = (meta: MetaVista, codigo: number): number | undefined => premios[meta.id]?.[codigo];
  // Nas visualizações por Colaborador, os inativos só aparecem enquanto participam de alguma Meta.
  const participantesSalvos = new Set(metasDoPeriodo.flatMap((m) => m.participantes.map((p) => p.codigoColaborador)));
  const linhasColaborador = colaboradores.filter((c) => c.ativo || participantesSalvos.has(c.codigoColaborador));
  const visaoProps: VisaoProps = {
    metas: metasDoPeriodo,
    colaboradores: linhasColaborador,
    somenteLeitura: montagem?.somenteLeitura ?? true,
    estado: estadoDe,
    editar,
    loading: !montagem,
  };
  return (
    <Stack gap="section">
      <HeaderActions>
        <Show on="lgUp">
          <Button
            variant="outline"
            disabled={alteracoes.length === 0}
            onClick={descartar}
          >
            Descartar
          </Button>
          <Button
            variant="outline"
            disabled={alteracoes.length === 0}
            onClick={() => void salvarAlteracoes()}
          >
            <Save />
            Salvar alterações{alteracoes.length ? ` (${alteracoes.length})` : ""}
          </Button>
          <Button
            disabled={
              !montagem ||
              montagem.somenteLeitura ||
              !montagem.tiposDisponiveis?.length
            }
            onClick={() => void adicionar()}
          >
            <Plus />
            Adicionar Meta
          </Button>
        </Show>
        <Show on="belowLg">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Mais ações" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={alteracoes.length === 0} onClick={descartar}>
                Descartar
              </DropdownMenuItem>
              <DropdownMenuItem disabled={alteracoes.length === 0} onClick={() => void salvarAlteracoes()}>
                <Save />
                Salvar alterações{alteracoes.length ? ` (${alteracoes.length})` : ""}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!montagem || montagem.somenteLeitura || !montagem.tiposDisponiveis?.length} onClick={() => void adicionar()}>
                <Plus />
                Adicionar Meta
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </HeaderActions>
      <Stack direction="row" align="end" gap="section" wrap>
        <VisaoSelect visao={visao} disponiveis={disponiveis} onChange={salvarVisao} />
        {visao !== "by-meta" && montagem && !montagem.somenteLeitura && montagem.metas.some((m) => usaAlvo(m.tipo)) && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <Target />
              Definir Alvo
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {montagem.metas
                .filter((m) => usaAlvo(m.tipo))
                .map((m) => (
                  <DropdownMenuItem key={m.id} onClick={() => void definirAlvo(m)}>
                    {m.tipo.nome}
                    {m.tipo.indicador === "avaliacoes" ? " · valor inicial" : ""}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <SeletorPeriodo periodos={periodos} valor={periodoId} onChange={setPeriodoId} />
        <Stack gap="field">
          <Label>Filial</Label>
          <Select value={loja} onValueChange={(v) => v && setLoja(v)}>
            <SelectTrigger aria-label="Filial">
              <SelectValue>
                {(v: string) =>
                  v === TODAS
                    ? "Todas as Filiais"
                    : lojas.find((l) => String(l.codigo) === v)?.nome ||
                      `Filial ${v}`
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as Filiais</SelectItem>
              {lojas.map((l) => (
                <SelectItem key={l.codigo} value={String(l.codigo)}>
                  {l.nome || `Filial ${l.codigo}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Stack>
      </Stack>
      {montagem?.somenteLeitura && (
        <Alert>
          <AlertTitle>Período fechado</AlertTitle>
          <AlertDescription>
            As Metas de um Período fechado ficam só para leitura.
          </AlertDescription>
        </Alert>
      )}
      {visao === "table" && (
        <TabelaMontarMetas
          {...visaoProps}
          anterior={anterior}
          atualizar={atualizar}
          premio={premioDe}
          editarPremio={editarPremio}
          reordenar={(from, to) => void reordenarMetas(from, to)}
          removerMeta={removerMeta}
          impressao={impressao}
        />
      )}
      {visao === "by-colaborador" && <PorColaboradorMontarMetas {...visaoProps} atualizar={atualizar} premio={premioDe} editarPremio={editarPremio} />}
      {visao === "by-meta" && <DataTable
        scroll="page"
        columns={colunasMetas}
        rows={montagem?.metas ?? []}
        getRowId={(m) => m.id}
        loading={!montagem}
        title="Metas do Período"
        emptyMessage={
          montagem?.somenteLeitura
            ? "Este Período fechou sem Metas."
            : "Nenhuma Meta. Use Adicionar Meta para escolher os Tipos de Meta deste Período."
        }
        search={{ placeholder: "Buscar Meta" }}
        rowActions={(m) =>
          montagem && (
            <AcoesDaMeta
              meta={m}
              somenteLeitura={montagem.somenteLeitura}
              periodoNome={periodo?.name ?? ""}
              recarregar={() => void carregar()}
            />
          )
        }
        renderExpanded={(m) =>
          montagem && (
            <MetaDoPeriodo
              meta={m}
              colaboradores={colaboradores}
              somenteLeitura={montagem.somenteLeitura}
              estado={estadoDe}
              editar={editar}
              atualizar={atualizar}
            />
          )
        }
      />}
    </Stack>
  );
}
