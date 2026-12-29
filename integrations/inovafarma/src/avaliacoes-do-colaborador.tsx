import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { Button } from "@platform/ui/components/button";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { useUi } from "@platform/ui/imperative/provider";
import { WindowActions, WindowCancelButton } from "@platform/ui/imperative/use-window";
import { apiFetch } from "@platform/ui/lib/api";
import type { LojaOpcao } from "./avaliacao-window";
import { API } from "./inovafarma-api";

/** Quem pode ler as Avaliações: quem gerencia (as das Filiais dele) ou o próprio Colaborador (as dele). */
export type AcessoAvaliacoes = "gerenciar" | "minhas";

interface AvaliacaoLida {
  id: string;
  codigoLoja: number;
  tipo: string;
  descricao: string;
  valor: number;
  criadoEm: string;
  lancadoPor?: string;
}

/** As Avaliações do Colaborador no Período, só para leitura: o atalho das Metas de Avaliações. */
function AvaliacoesDoColaboradorWindow({ periodoId, codigoColaborador, tipoAvaliacaoId, acesso }: { periodoId: string; codigoColaborador: number; tipoAvaliacaoId?: string; acesso: AcessoAvaliacoes }) {
  const { feedback } = useUi();
  const [linhas, setLinhas] = useState<AvaliacaoLida[] | null>(null);
  const [lojas, setLojas] = useState<LojaOpcao[]>([]);
  useEffect(() => {
    const doTipo = tipoAvaliacaoId ? `&tipoAvaliacaoId=${encodeURIComponent(tipoAvaliacaoId)}` : "";
    const url =
      acesso === "minhas"
        ? `${API}/avaliacoes/minhas?periodoId=${encodeURIComponent(periodoId)}${doTipo}`
        : `${API}/avaliacoes?periodoId=${encodeURIComponent(periodoId)}&codigoColaborador=${codigoColaborador}${doTipo}`;
    // Sem os nomes das Filiais a lista continua útil: mostra o código.
    const nomes = apiFetch<{ lojas: LojaOpcao[] }>(`${API}/avaliacoes/contexto`).then((c) => c.lojas, () => []);
    Promise.all([apiFetch<AvaliacaoLida[]>(url), nomes])
      .then(([avaliacoes, lojasDoErp]) => {
        setLojas(lojasDoErp);
        setLinhas(avaliacoes);
      })
      .catch((err: unknown) => {
        setLinhas([]);
        feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar as Avaliações."));
      });
  }, [periodoId, codigoColaborador, tipoAvaliacaoId, acesso, feedback]);

  const colunas: DataTableColumn<AvaliacaoLida>[] = [
    { key: "data", label: "Data", value: (a) => a.criadoEm, format: "date", sortable: true },
    { key: "loja", label: "Filial", value: (a) => lojas.find((l) => l.codigo === a.codigoLoja)?.nome || `Filial ${a.codigoLoja}`, cellClassName: "whitespace-normal" },
    { key: "tipo", label: "Tipo", value: (a) => a.tipo, cellClassName: "whitespace-normal" },
    { key: "descricao", label: "Descrição", value: (a) => a.descricao, cellClassName: "min-w-64 whitespace-normal", mobileRole: "primary" },
    { key: "valor", label: "Valor", value: (a) => a.valor, format: "currency", sortable: true },
    ...(acesso === "gerenciar" ? [{ key: "lancadoPor", label: "Lançado por", value: (a: AvaliacaoLida) => a.lancadoPor ?? "", cellClassName: "whitespace-normal" }] : []),
  ];
  return (
    <>
      <DataTable
        scroll="page"
        columns={colunas}
        rows={linhas ?? []}
        loading={linhas === null}
        getRowId={(a) => a.id}
        emptyMessage="Nenhuma Avaliação neste Período."
        totals={(rows) => ({ descricao: "Total descontado", valor: rows.reduce((acc, a) => acc + a.valor, 0) })}
      />
      <WindowActions>
        <WindowCancelButton>Fechar</WindowCancelButton>
      </WindowActions>
    </>
  );
}

/** Olho que abre as Avaliações do Colaborador; só aparece para quem já pode lê-las. */
export function OlhoAvaliacoes({ periodoId, codigoColaborador, tipoAvaliacaoId, tipoAvaliacao, nome, acesso }: { /** Nome do Tipo de Avaliação, para o título. */ tipoAvaliacao?: string; periodoId: string; codigoColaborador: number; /** O da Meta; ausente, todas (Apurações anteriores aos Tipos). */ tipoAvaliacaoId?: string; nome: string; acesso: AcessoAvaliacoes | null }) {
  const { windows } = useUi();
  if (!acesso) return null;
  const abrir = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    void windows.open({
      surface: "dialog",
      size: "full",
      title: tipoAvaliacao ? `Avaliações · ${tipoAvaliacao}` : "Avaliações",
      description: `${nome} · descontadas do valor inicial da Meta de Avaliações.`,
      content: () => <AvaliacoesDoColaboradorWindow periodoId={periodoId} codigoColaborador={codigoColaborador} tipoAvaliacaoId={tipoAvaliacaoId} acesso={acesso} />,
    });
  };
  const aria = `Ver as Avaliações de ${nome}`;
  return (
    <Button size="icon" variant="outline" aria-label={aria} onClick={abrir}>
      <Eye />
    </Button>
  );
}
