ALTER TABLE "inovafarma"."tipos_meta" ADD COLUMN "excluido" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DROP INDEX "inovafarma"."tipos_meta_nome_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "tipos_meta_nome_unique" ON "inovafarma"."tipos_meta" (lower("nome")) WHERE NOT "excluido";