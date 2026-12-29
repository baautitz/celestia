import { useCallback, useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@platform/ui/components/button";
import { FieldGroup } from "@platform/ui/components/field";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@platform/ui/components/form";
import { Input } from "@platform/ui/components/input";
import { Stack } from "@platform/ui/components/layout";
import { HeaderActions } from "@platform/ui/context/header-actions";
import { DataTable, type DataTableColumn } from "@platform/ui/data-table/data-table";
import { useUi } from "@platform/ui/imperative/provider";
import { WindowActions, WindowCancelButton, useWindow } from "@platform/ui/imperative/use-window";
import { apiFetch } from "@platform/ui/lib/api";
import { API, json } from "./inovafarma-api";
import { useLatestFetch } from "./use-latest-fetch";

export const TIPOS_AVALIACAO_URL = `${API}/avaliacoes/tipos`;

export interface TipoAvaliacaoVista {
  id: string;
  nome: string;
  excluido: boolean;
  version: number;
  /** Nomes dos Tipos de Meta que descontam as Avaliações deste Tipo. */
  tiposMeta: string[];
}

const schema = z.object({ nome: z.string().trim().min(1, "Informe o nome do Tipo de Avaliação.").max(80, "O nome deve ter no máximo 80 caracteres.") });
type Valores = z.infer<typeof schema>;

/** Janela para cadastrar ou renomear um Tipo de Avaliação; resolve quando salva. */
function TipoAvaliacaoWindow({ tipo }: { tipo?: TipoAvaliacaoVista }) {
  const { resolve } = useWindow<true>();
  const { feedback } = useUi();
  const form = useForm<Valores>({ resolver: zodResolver(schema), defaultValues: { nome: tipo?.nome ?? "" } });
  const onSubmit = async ({ nome }: Valores) => {
    try {
      await apiFetch(tipo ? `${TIPOS_AVALIACAO_URL}/${tipo.id}` : TIPOS_AVALIACAO_URL, tipo ? json("PUT", { nome, version: tipo.version }) : json("POST", { nome }));
      feedback.notify({ type: "success", title: tipo ? "Tipo de Avaliação renomeado." : "Tipo de Avaliação cadastrado." });
      resolve(true);
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao salvar o Tipo de Avaliação."));
    }
  };
  return (
    <>
      <Form {...form}>
        <form id="tipo-avaliacao-form" noValidate onSubmit={form.handleSubmit(onSubmit)}>
          <FieldGroup>
            <FormField
              control={form.control}
              name="nome"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome</FormLabel>
                  <FormControl>
                    <Input autoFocus maxLength={80} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FieldGroup>
        </form>
      </Form>
      <WindowActions>
        <WindowCancelButton />
        <Button type="submit" form="tipo-avaliacao-form" disabled={form.formState.isSubmitting}>
          Salvar
        </Button>
      </WindowActions>
    </>
  );
}

/** Aba Tipos de Avaliação: cada Tipo é um grupo com as próprias Avaliações. `onMudou` recarrega as opções das outras abas. */
export function TiposDeAvaliacao({ onMudou }: { onMudou: () => void }) {
  const { feedback, windows } = useUi();
  const [tipos, setTipos] = useState<TipoAvaliacaoVista[] | null>(null);
  const novaConsulta = useLatestFetch();

  const carregar = useCallback(async () => {
    const vale = novaConsulta();
    try {
      const lista = await apiFetch<TipoAvaliacaoVista[]>(TIPOS_AVALIACAO_URL);
      if (vale()) setTipos(lista.filter((t) => !t.excluido));
    } catch (err: unknown) {
      if (!vale()) return;
      setTipos((atuais) => atuais ?? []);
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar os Tipos de Avaliação."));
    }
  }, [feedback, novaConsulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const recarregar = () => {
    void carregar();
    onMudou();
  };

  const abrir = async (tipo?: TipoAvaliacaoVista) => {
    await windows.open<true>({
      surface: "dialog",
      size: "small",
      title: tipo ? "Renomear Tipo de Avaliação" : "Novo Tipo de Avaliação",
      description: "Cada Tipo é um grupo com as próprias Avaliações.",
      content: () => <TipoAvaliacaoWindow tipo={tipo} />,
    });
    recarregar();
  };

  const excluir = async (tipo: TipoAvaliacaoVista) => {
    const ok = await windows.confirm({
      title: "Excluir Tipo de Avaliação",
      description: `Excluir o Tipo de Avaliação "${tipo.nome}"? As Avaliações já lançadas continuam valendo.${tipo.tiposMeta.length > 0 ? ` Usado em: ${tipo.tiposMeta.join(", ")}. A Meta continua, mas não recebe novas Avaliações até você escolher outro Tipo.` : ""}`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${TIPOS_AVALIACAO_URL}/${tipo.id}?version=${tipo.version}`, { method: "DELETE" });
      feedback.notify({ type: "success", title: "Tipo de Avaliação excluído." });
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao excluir o Tipo de Avaliação."));
    }
    recarregar();
  };

  const colunas: DataTableColumn<TipoAvaliacaoVista>[] = [
    { key: "nome", label: "Tipo de Avaliação", value: (t) => t.nome, searchable: true, sortable: true, mobileRole: "primary" },
    { key: "tiposMeta", label: "Tipos de Meta que descontam", value: (t) => t.tiposMeta.join(", ") || "Nenhum" },
  ];

  return (
    <Stack gap="section">
      <HeaderActions>
        <Button onClick={() => void abrir()}>
          <Plus />
          Novo Tipo
        </Button>
      </HeaderActions>
      <DataTable
        scroll="page"
        columns={colunas}
        rows={tipos ?? []}
        getRowId={(t) => t.id}
        loading={tipos === null}
        title="Tipos de Avaliação"
        emptyMessage="Nenhum Tipo de Avaliação."
        rowActions={(t) => (
          <Stack direction="row" gap="tight">
            <Button size="icon" variant="outline" aria-label={`Renomear o Tipo de Avaliação ${t.nome}`} onClick={() => void abrir(t)}>
              <Pencil />
            </Button>
            <Button size="icon" variant="outline" tone="destructive" aria-label={`Excluir o Tipo de Avaliação ${t.nome}`} onClick={() => void excluir(t)}>
              <Trash2 />
            </Button>
          </Stack>
        )}
      />
    </Stack>
  );
}
