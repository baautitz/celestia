import { z } from "zod";
import type { AuditService } from "./vinculo-audit.js";

export const FERIAS_PLUGIN = "inovafarma";
export const FERIAS_TARGET = "ferias";
export const FERIAS_ACTIONS = { criar: "ferias_create", editar: "ferias_update", excluir: "ferias_delete" } as const;

const Atributos = z.object({
  codigoColaborador: z.number().int(),
  nomeColaborador: z.string(),
  codigoLoja: z.number().int(),
  dataInicio: z.string(),
  dataFim: z.string(),
  observacao: z.string().nullable(),
  anterior: z.object({ dataInicio: z.string(), dataFim: z.string(), observacao: z.string().nullable() }).nullable(),
});
export type AtributosFerias = z.infer<typeof Atributos>;

const dataBR = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const periodo = (a: Pick<AtributosFerias, "dataInicio" | "dataFim">) => `${dataBR(a.dataInicio)} a ${dataBR(a.dataFim)}`;

export function declareFeriasAudit(audit: AuditService): void {
  const base = { plugin: FERIAS_PLUGIN, schemaVersion: 1, schema: Atributos };
  audit.declareAction({ ...base, action: FERIAS_ACTIONS.criar, summary: (a) => `Lançou férias de ${a.nomeColaborador} (${periodo(a)}).` });
  audit.declareAction({
    ...base,
    action: FERIAS_ACTIONS.editar,
    summary: (a) => `Alterou as férias de ${a.nomeColaborador} de ${periodo(a.anterior ?? a)} para ${periodo(a)}.`,
  });
  audit.declareAction({ ...base, action: FERIAS_ACTIONS.excluir, summary: (a) => `Excluiu as férias de ${a.nomeColaborador} (${periodo(a)}).` });
}
