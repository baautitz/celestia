CREATE TABLE "inovafarma"."tipos_avaliacao" (
	"id" text PRIMARY KEY,
	"nome" text NOT NULL,
	"excluido" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"criado_em" timestamp DEFAULT now() NOT NULL,
	"atualizado_em" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "inovafarma"."tipos_avaliacao" ("id", "nome") VALUES ('tav_padrao', 'Padrão');--> statement-breakpoint
ALTER TABLE "inovafarma"."avaliacoes" ADD COLUMN "tipo_avaliacao_id" text;--> statement-breakpoint
UPDATE "inovafarma"."avaliacoes" SET "tipo_avaliacao_id" = 'tav_padrao';--> statement-breakpoint
ALTER TABLE "inovafarma"."avaliacoes" ALTER COLUMN "tipo_avaliacao_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "inovafarma"."tipos_meta" ADD COLUMN "tipo_avaliacao_id" text;--> statement-breakpoint
UPDATE "inovafarma"."tipos_meta" SET "tipo_avaliacao_id" = 'tav_padrao' WHERE "indicador" = 'avaliacoes';--> statement-breakpoint
CREATE UNIQUE INDEX "tipos_avaliacao_nome_unique" ON "inovafarma"."tipos_avaliacao" (lower("nome")) WHERE NOT "excluido";--> statement-breakpoint
ALTER TABLE "inovafarma"."avaliacoes" ADD CONSTRAINT "avaliacoes_tipo_avaliacao_id_tipos_avaliacao_id_fkey" FOREIGN KEY ("tipo_avaliacao_id") REFERENCES "inovafarma"."tipos_avaliacao"("id");--> statement-breakpoint
ALTER TABLE "inovafarma"."tipos_meta" ADD CONSTRAINT "tipos_meta_tipo_avaliacao_id_tipos_avaliacao_id_fkey" FOREIGN KEY ("tipo_avaliacao_id") REFERENCES "inovafarma"."tipos_avaliacao"("id");