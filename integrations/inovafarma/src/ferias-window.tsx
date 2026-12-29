import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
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

const BASE = `${API}/ferias`;
const MAX_OBSERVACAO = 500;

export interface FeriasRegistro {
  id: string;
  codigoColaborador: number;
  nomeColaborador: string;
  codigoLoja: number;
  dataInicio: string;
  dataFim: string;
  observacao: string | null;
  version: number;
  criadoEm: string;
  lancadoPor?: string;
}

const schema = z
  .object({
    codigoColaborador: z.string().min(1, "Selecione o Colaborador."),
    codigoLoja: z.string().min(1, "Selecione a Filial."),
    dataInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de início."),
    dataFim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de fim."),
    observacao: z.string().max(MAX_OBSERVACAO, `A observação deve ter no máximo ${MAX_OBSERVACAO} caracteres.`),
  })
  .refine((v) => v.dataFim >= v.dataInicio, {
    path: ["dataFim"],
    message: "A data de fim deve ser igual ou posterior à data de início.",
  });

type Valores = z.input<typeof schema>;

interface Props {
  lojas: LojaOpcao[];
  ferias?: FeriasRegistro;
}

/** Janela de Férias do Colaborador (lançar ou editar); resolve com o registro salvo. */
export function FeriasWindow({ lojas, ferias }: Props) {
  const { resolve } = useWindow<FeriasRegistro>();
  const { feedback } = useUi();
  const [colaboradores, setColaboradores] = useState<ColaboradorOpcao[]>([]);
  const [escolhido, setEscolhido] = useState<ColaboradorOpcao | null>(null);
  const form = useForm<Valores>({
    resolver: zodResolver(schema),
    defaultValues: {
      codigoColaborador: ferias ? String(ferias.codigoColaborador) : "",
      codigoLoja: ferias ? String(ferias.codigoLoja) : "",
      dataInicio: ferias?.dataInicio ?? "",
      dataFim: ferias?.dataFim ?? "",
      observacao: ferias?.observacao ?? "",
    },
  });

  useEffect(() => {
    if (ferias) return;
    apiFetch<ColaboradorOpcao[]>(`${BASE}/colaboradores`)
      .then(setColaboradores)
      .catch((err: unknown) => feedback.notifyError(err instanceof Error ? err : new Error("Erro ao carregar os Colaboradores.")));
  }, [ferias, feedback]);

  const lojasDoEscolhido = escolhido?.lojas.length === 0 ? lojas : lojas.filter((l) => escolhido?.lojas.includes(l.codigo));

  const escolher = (colaborador: ColaboradorOpcao | null) => {
    setEscolhido(colaborador);
    const validar = { shouldValidate: form.formState.isSubmitted };
    form.setValue("codigoColaborador", colaborador ? String(colaborador.codigoColaborador) : "", validar);
    form.setValue("codigoLoja", colaborador?.lojas.length === 1 ? String(colaborador.lojas[0]) : "", validar);
  };

  const onSubmit = async (valores: Valores) => {
    const obs = valores.observacao.trim();
    const corpo = {
      dataInicio: valores.dataInicio,
      dataFim: valores.dataFim,
      observacao: obs.length > 0 ? obs : null,
    };
    try {
      const salva = ferias
        ? await apiFetch<FeriasRegistro>(`${BASE}/${ferias.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...corpo, version: ferias.version }),
          })
        : await apiFetch<FeriasRegistro>(BASE, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...corpo, codigoColaborador: Number(valores.codigoColaborador), codigoLoja: Number(valores.codigoLoja) }),
          });
      feedback.notify({ type: "success", title: ferias ? "Férias alteradas." : "Férias lançadas." });
      resolve(salva);
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao salvar as Férias."));
    }
  };

  return (
    <>
      <Form {...form}>
        <form id="ferias-form" noValidate onSubmit={form.handleSubmit(onSubmit)}>
          <FieldGroup>
            {ferias ? (
              <Field>
                <Label htmlFor="ferias-colaborador-atual">Colaborador</Label>
                <Input id="ferias-colaborador-atual" readOnly value={ferias.nomeColaborador} />
              </Field>
            ) : (
              <>
                <FormField
                  control={form.control}
                  name="codigoColaborador"
                  render={() => (
                    <FormItem>
                      <Label htmlFor="ferias-colaborador">Colaborador</Label>
                      <Combobox
                        autoHighlight
                        items={colaboradores}
                        value={escolhido}
                        onValueChange={(c: ColaboradorOpcao | null) => escolher(c)}
                        itemToStringLabel={rotuloColaborador}
                        itemToStringValue={(c: ColaboradorOpcao) => String(c.codigoColaborador)}
                        isItemEqualToValue={(a: ColaboradorOpcao, b: ColaboradorOpcao) => a.codigoColaborador === b.codigoColaborador}
                      >
                        <ComboboxInput id="ferias-colaborador" autoFocus placeholder="Nome, código ou usuário" />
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
              name="dataInicio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Data de início</FormLabel>
                  <FormControl>
                    <DatePicker value={paraDia(field.value)} onChange={(d) => field.onChange(paraIso(d))} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="dataFim"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Data de fim</FormLabel>
                  <FormControl>
                    <DatePicker value={paraDia(field.value)} onChange={(d) => field.onChange(paraIso(d))} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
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
        <Button type="submit" form="ferias-form" disabled={form.formState.isSubmitting}>
          {ferias ? "Salvar" : "Lançar"}
        </Button>
      </WindowActions>
    </>
  );
}
