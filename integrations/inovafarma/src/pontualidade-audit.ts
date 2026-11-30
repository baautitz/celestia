import { z } from "zod";
import type { AuditService } from "./vinculo-audit.js";

export const PONTUALIDADE_PLUGIN = "inovafarma";
export const PONTUALIDADE_TARGET = "pontualidade";
export const PONTUALIDADE_ACTIONS = { criar: "pontualidade_create", editar: "pontualidade_update", excluir: "pontualidade_delete" } as const;

const Snapshot = z.object({
  tipo: z.enum(["atraso", "falta"]),
  data: z.string(),
  minutos: z.number().int().nullable(),
  observacao: z.string().nullable(),
});

const Atributos = z.object({
  periodo: z.string(),
  codigoColaborador: z.number().int(),
  nomeColaborador: z.string(),
  codigoLoja: z.number().int(),
  tipo: z.enum(["atraso", "falta"]),
  data: z.string(),
  minutos: z.number().int().nullable(),
  observacao: z.string().nullable(),
  anterior: Snapshot.nullable(),
});
export type AtributosPontualidade = z.infer<typeof Atributos>;

const dataBR = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const detalhe = (a: z.infer<typeof Snapshot>) => {
  const rotulo = a.tipo === "atraso" ? "Atraso" : "Falta";
  const mins = a.tipo === "atraso" && a.minutos ? ` (${a.minutos} min)` : "";
  const obs = a.observacao ? `: "${a.observacao}"` : "";
  return `${rotulo} em ${dataBR(a.data)}${mins}${obs}`;
};

export function declarePontualidadeAudit(audit: AuditService): void {
  const base = { plugin: PONTUALIDADE_PLUGIN, schemaVersion: 1, schema: Atributos };
  audit.declareAction({
    ...base,
    action: PONTUALIDADE_ACTIONS.criar,
    summary: (a) => `Lançou ${detalhe(a)} para ${a.nomeColaborador} no período "${a.periodo}".`,
  });
  audit.declareAction({
    ...base,
    action: PONTUALIDADE_ACTIONS.editar,
    summary: (a) =>
      `Alterou a pontualidade de ${a.nomeColaborador} no período "${a.periodo}" de ${detalhe(a.anterior ?? a)} para ${detalhe(a)}.`,
  });
  audit.declareAction({
    ...base,
    action: PONTUALIDADE_ACTIONS.excluir,
    summary: (a) => `Excluiu ${detalhe(a)} de ${a.nomeColaborador} no período "${a.periodo}".`,
  });
}
