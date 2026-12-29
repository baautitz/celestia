import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@platform/ui/components/button";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@platform/ui/components/combobox";
import { DatePicker } from "@platform/ui/components/date-picker";
import { Field, FieldGroup } from "@platform/ui/components/field";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@platform/ui/components/form";
import { Input } from "@platform/ui/components/input";
import { Label } from "@platform/ui/components/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@platform/ui/components/select";
import { Textarea } from "@platform/ui/components/textarea";
import { useUi } from "@platform/ui/imperative/provider";
import { WindowActions, WindowCancelButton, useWindow } from "@platform/ui/imperative/use-window";
import { apiFetch } from "@platform/ui/lib/api";
import { rotuloColaborador, type ColaboradorOpcao, type LojaOpcao } from "./avaliacao-window";
import { paraDia, paraIso } from "./datas";
import { API } from "./inovafarma-api";

const BASE = `${API}/pontualidade`;
const MAX_OBSERVACAO = 500;

export type TipoOcorrencia = "atraso" | "falta";
export const TIPO_OCORRENCIA_LABEL: Record<TipoOcorrencia, string> = { atraso: "Atraso", falta: "Falta" };

export interface PontualidadeRegistro {
  id: string;
  periodoId: string;
  codigoColaborador: number;
  nomeColaborador: string;
  codigoLoja: number;
  tipo: TipoOcorrencia;
  data: string;
  minutos: number | null;
  observacao: string | null;
  version: number;
  criadoEm: string;
  lancadoPor?: string;
}

const schema = z.object({
  codigoColaborador: z.string().min(1, "Selecione o Colaborador."),
  codigoLoja: z.string().min(1, "Selecione a Filial."),
  tipo: z.enum(["atraso", "falta"]),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da ocorrência."),
  minutos: z.string(),
  observacao: z.string().max(MAX_OBSERVACAO, `A observação deve ter no máximo ${MAX_OBSERVACAO} caracteres.`),
});

type Valores = z.input<typeof schema>;

interface Props {
  periodoId: string;
  lojas: LojaOpcao[];
  ocorrencia?: PontualidadeRegistro;
}

/** Janela de Pontualidade do Colaborador (lançar ou editar ocorrência); resolve com o registro salvo. */
export function PontualidadeWindow({ periodoId, lojas, ocorrencia }: Props) {
  const { resolve } = useWindow<PontualidadeRegistro>();
  const { feedback } = useUi();
  const [colaboradores, setColaboradores] = useState<ColaboradorOpcao[]>([]);
  const [escolhido, setEscolhido] = useState<ColaboradorOpcao | null>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(schema),
    defaultValues: {
      codigoColaborador: ocorrencia ? String(ocorrencia.codigoColaborador) : "",
      codigoLoja: ocorrencia ? String(ocorrencia.codigoLoja) : "",
      tipo: ocorrencia?.tipo ?? "atraso",
      data: ocorrencia?.data ?? "",
      minutos: ocorrencia?.minutos != null ? String(ocorrencia.minutos) : "",
      observacao: ocorrencia?.observacao ?? "",
    },
  });

  const tipoAtual = useWatch({ control: form.control, name: "tipo" });

  useEffect(() => {
    if (ocorrencia) return;
    apiFetch<ColaboradorOpcao[]>(`${BASE}/colaboradores`)
      .then(setColaboradores)
      .catch((err: unknown) => feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar os Colaboradores.")));
  }, [ocorrencia, feedback]);

  const lojasDoEscolhido = escolhido?.lojas.length === 0 ? lojas : lojas.filter((l) => escolhido?.lojas.includes(l.codigo));

  const escolher = (colaborador: ColaboradorOpcao | null) => {
    setEscolhido(colaborador);
    const validar = { shouldValidate: form.formState.isSubmitted };
    form.setValue("codigoColaborador", colaborador ? String(colaborador.codigoColaborador) : "", validar);
    form.setValue("codigoLoja", colaborador?.lojas.length === 1 ? String(colaborador.lojas[0]) : "", validar);
  };

  const onSubmit = async (valores: Valores) => {
    const minsTexto = valores.minutos.trim();
    const minutos = valores.tipo === "atraso" && minsTexto.length > 0 ? Number(minsTexto) : null;
    if (minutos !== null && (!Number.isInteger(minutos) || minutos < 1 || minutos > 1440)) {
      form.setError("minutos", { message: "Informe um número inteiro de minutos entre 1 e 1440." });
      return;
    }
    const obs = valores.observacao.trim();
    const corpo = {
      tipo: valores.tipo,
      data: valores.data,
      minutos,
      observacao: obs.length > 0 ? obs : null,
    };
    try {
      const salva = ocorrencia
        ? await apiFetch<PontualidadeRegistro>(`${BASE}/${ocorrencia.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...corpo, version: ocorrencia.version }),
          })
        : await apiFetch<PontualidadeRegistro>(BASE, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...corpo, periodoId, codigoColaborador: Number(valores.codigoColaborador), codigoLoja: Number(valores.codigoLoja) }),
          });
      feedback.notify({ type: "success", title: ocorrencia ? "Ocorrência alterada." : "Ocorrência lançada." });
      resolve(salva);
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao salvar a ocorrência."));
    }
  };

  return (
    <>
      <Form {...form}>
        <form id="pontualidade-form" noValidate onSubmit={form.handleSubmit(onSubmit)}>
          <FieldGroup>
            {ocorrencia ? (
              <Field>
                <Label htmlFor="pontualidade-colaborador-atual">Colaborador</Label>
                <Input id="pontualidade-colaborador-atual" readOnly value={ocorrencia.nomeColaborador} />
              </Field>
            ) : (
              <>
                <FormField
                  control={form.control}
                  name="codigoColaborador"
                  render={() => (
                    <FormItem>
                      <Label htmlFor="pontualidade-colaborador">Colaborador</Label>
                      <Combobox
                        autoHighlight
                        items={colaboradores}
                        value={escolhido}
                        onValueChange={(c: ColaboradorOpcao | null) => escolher(c)}
                        itemToStringLabel={rotuloColaborador}
                        itemToStringValue={(c: ColaboradorOpcao) => String(c.codigoColaborador)}
                        isItemEqualToValue={(a: ColaboradorOpcao, b: ColaboradorOpcao) => a.codigoColaborador === b.codigoColaborador}
                      >
                        <ComboboxInput id="pontualidade-colaborador" autoFocus placeholder="Nome, código ou usuário" />
                        <ComboboxContent>
                          <ComboboxEmpty>Nenhum Colaborador encontrado.</ComboboxEmpty>
                          <ComboboxList>
                            {(c: ColaboradorOpcao) => (
                              <ComboboxItem key={c.codigoColaborador} value={c}>
                                {rotuloColaborador(c)}
                              </ComboboxItem>
                            )}
                          </ComboboxList>
                        </ComboboxContent>
                      </Combobox>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="codigoLoja"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Filial</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange} disabled={!escolhido}>
                        <FormControl>
                          <SelectTrigger aria-label="Filial">
                            <SelectValue>{(codigo: string) => lojas.find((l) => String(l.codigo) === codigo)?.nome || (codigo ? `Filial ${codigo}` : "Selecione")}</SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {lojasDoEscolhido.map((l) => (
                            <SelectItem key={l.codigo} value={String(l.codigo)}>
                              {l.nome || `Filial ${l.codigo}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            )}
            <FormField
              control={form.control}
              name="tipo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo</FormLabel>
                  <Select value={field.value} onValueChange={(v) => v && field.onChange(v)}>
                    <FormControl>
                      <SelectTrigger aria-label="Tipo">
                        <SelectValue>{(t: TipoOcorrencia) => TIPO_OCORRENCIA_LABEL[t]}</SelectValue>
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="atraso">Atraso</SelectItem>
                      <SelectItem value="falta">Falta</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="data"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Data</FormLabel>
                  <FormControl>
                    <DatePicker value={paraDia(field.value)} onChange={(d) => field.onChange(paraIso(d))} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {tipoAtual === "atraso" && (
              <FormField
                control={form.control}
                name="minutos"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Minutos de atraso (opcional)</FormLabel>
                    <FormControl>
                      <Input type="number" min={1} max={1440} inputMode="numeric" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="observacao"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observação (opcional)</FormLabel>
                  <FormControl>
                    <Textarea maxLength={MAX_OBSERVACAO} rows={3} {...field} />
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
        <Button type="submit" form="pontualidade-form" disabled={form.formState.isSubmitting}>
          {ocorrencia ? "Salvar" : "Lançar"}
        </Button>
      </WindowActions>
    </>
  );
}
