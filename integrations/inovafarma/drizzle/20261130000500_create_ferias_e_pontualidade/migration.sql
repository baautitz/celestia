CREATE TABLE "inovafarma"."ferias" (
	"id" text PRIMARY KEY,
	"codigo_colaborador" integer NOT NULL,
	"nome_colaborador" text NOT NULL,
	"codigo_loja" integer NOT NULL,
	"data_inicio" text NOT NULL,
	"data_fim" text NOT NULL,
	"observacao" text,
	"criado_por" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"criado_em" timestamp DEFAULT now() NOT NULL,
	"atualizado_em" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ferias_colaborador_idx" ON "inovafarma"."ferias" ("codigo_colaborador");
--> statement-breakpoint
CREATE INDEX "ferias_loja_datas_idx" ON "inovafarma"."ferias" ("codigo_loja","data_inicio","data_fim");
--> statement-breakpoint
CREATE TABLE "inovafarma"."pontualidade" (
	"id" text PRIMARY KEY,
	"periodo_id" text NOT NULL,
	"codigo_colaborador" integer NOT NULL,
	"nome_colaborador" text NOT NULL,
	"codigo_loja" integer NOT NULL,
	"tipo" text NOT NULL,
	"data" text NOT NULL,
	"minutos" integer,
	"observacao" text,
	"criado_por" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"criado_em" timestamp DEFAULT now() NOT NULL,
	"atualizado_em" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pontualidade_periodo_idx" ON "inovafarma"."pontualidade" ("periodo_id","codigo_loja");
--> statement-breakpoint
ALTER TABLE "inovafarma"."tipos_meta" ADD COLUMN "proporcional_ferias" boolean DEFAULT false NOT NULL;