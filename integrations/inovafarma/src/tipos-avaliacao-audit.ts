import { z } from "zod";
import type { AuditService } from "./vinculo-audit.js";

export const TIPO_AVALIACAO_PLUGIN = "inovafarma";
export const TIPO_AVALIACAO_TARGET = "tipo_avaliacao";
export const TIPO_AVALIACAO_ACTIONS = { criar: "tipo_avaliacao_create", editar: "tipo_avaliacao_update", excluir: "tipo_avaliacao_delete" } as const;

/** `anterior`: o nome antes da alteração. */
const Atributos = z.object({ nome: z.string(), anterior: z.string().nullable() });

export function declareTiposAvaliacaoAudit(audit: AuditService): void {
  const base = { plugin: TIPO_AVALIACAO_PLUGIN, schemaVersion: 1, schema: Atributos };
  audit.declareAction({ ...base, action: TIPO_AVALIACAO_ACTIONS.criar, summary: (a) => `Cadastrou o Tipo de Avaliação "${a.nome}".` });
  audit.declareAction({ ...base, action: TIPO_AVALIACAO_ACTIONS.editar, summary: (a) => `Renomeou o Tipo de Avaliação "${a.anterior}" para "${a.nome}".` });
  audit.declareAction({ ...base, action: TIPO_AVALIACAO_ACTIONS.excluir, summary: (a) => `Excluiu o Tipo de Avaliação "${a.nome}".` });
}
