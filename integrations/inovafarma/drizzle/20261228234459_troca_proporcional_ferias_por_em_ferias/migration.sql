ALTER TABLE "inovafarma"."tipos_meta" ADD COLUMN "em_ferias" text DEFAULT 'nenhum' NOT NULL;--> statement-breakpoint
-- Quem reduzia o Alvo continua assim onde o Realizado acumula. Nas médias, nos % e nas Avaliações passa a reduzir o Prêmio,
-- salvo nas regras em que o Prêmio não é um valor próprio (Percentual e Descritivo).
UPDATE "inovafarma"."tipos_meta" SET "em_ferias" = CASE
	WHEN "indicador" IN ('venda-liquida', 'desconto-valor', 'vendas-cadastro-qtd', 'pre-vencidos', 'lista-produtos') THEN 'alvo'
	WHEN "regra"->>'tipo' IN ('percentual', 'descritivo') THEN 'nenhum'
	ELSE 'premio'
END WHERE "proporcional_ferias" AND NOT "sem_alvo";--> statement-breakpoint
ALTER TABLE "inovafarma"."tipos_meta" DROP COLUMN "proporcional_ferias";
