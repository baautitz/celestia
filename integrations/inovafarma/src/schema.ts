import { sql } from "drizzle-orm";
import type { Escolhas } from "./pedidos.js";
import { boolean, doublePrecision, foreignKey, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import type { IndicadorId } from "./indicadores.js";
import type { ComissoesPorColaborador, MetaApurada } from "./apuracao-store.js";
import type { BaixaDoPeriodo } from "./baixas-do-periodo.js";
import type { ItemCongelado } from "./baixas-congeladas-store.js";
import type { MedidaColuna } from "./colunas-desempenho.js";
import type { ItemPedido } from "./pedidos.js";
import type { Distribuicao } from "./pedidos-limites.js";
import type { ModoFalteiro } from "./pedidos-visoes.js";
import type { AjusteFerias, EntradaLista, Exibicao, ListaTipo, RegraPremio } from "./tipos-meta.js";

/** Um schema Postgres por Module. */
export const inovafarmaSchema = pgSchema("inovafarma");

export const vinculosColaborador = inovafarmaSchema.table("vinculos_colaborador", {
  codigoColaborador: integer("codigo_colaborador").primaryKey(),
  /** Referência lógica a `iam.users`, sem FK entre Modules. Um Usuário fica em no máximo um vínculo. */
  usuarioId: text("usuario_id").unique("vinculos_colaborador_usuario_id_unique"),
  /** Códigos das Filiais no ERP, sem FK: uma Filial que some do ERP continua no vínculo. */
  lojas: integer("lojas").array().notNull().default(sql`'{}'::integer[]`),
  version: integer("version").notNull().default(1),
  atualizadoPor: text("atualizado_por").notNull(),
  atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
});

/** Itens de Pré-vencido do Estoque de cada Filial: contínuo, sem Closing Period. */
export const preVencidosItens = inovafarmaSchema.table(
  "pre_vencidos_itens",
  {
    id: text("id").primaryKey(),
    /** Código da Filial no ERP, sem FK. */
    codigoLoja: integer("codigo_loja").notNull(),
    /** Identificador opaco do produto (`Produto.rowguid`): é o que a API expõe. */
    produtoId: text("produto_id").notNull(),
    /** Código do produto no ERP: o ERP bloqueia a exibição dele, então fica só no servidor. */
    codigoProduto: integer("codigo_produto").notNull(),
    nomeProduto: text("nome_produto").notNull(),
    codigoBarra: text("codigo_barra"),
    /** Mês e ano da validade, `AAAA-MM`. */
    validade: text("validade").notNull(),
    quantidade: integer("quantidade").notNull(),
    /** Só as vendas a partir da data de abrangência gastam o Item. */
    abrangenciaEm: timestamp("abrangencia_em").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("pre_vencidos_itens_loja_idx").on(t.codigoLoja, t.abrangenciaEm)],
);

/** Grupo de Avaliações: cada Meta de Avaliações desconta só as do seu Tipo. A migration cria o "Padrão". */
export const tiposAvaliacao = inovafarmaSchema.table(
  "tipos_avaliacao",
  {
    id: text("id").primaryKey(),
    nome: text("nome").notNull(),
    /** Excluído do cadastro, mas guardado: as Avaliações dele continuam valendo. */
    excluido: boolean("excluido").notNull().default(false),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tipos_avaliacao_nome_unique").on(sql`lower(${t.nome})`).where(sql`NOT ${t.excluido}`)],
);

export const avaliacoes = inovafarmaSchema.table(
  "avaliacoes",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    codigoColaborador: integer("codigo_colaborador").notNull(),
    nomeColaborador: text("nome_colaborador").notNull(),
    /** Filial do lançamento: a Avaliação não muda de Filial quando o Colaborador muda. */
    codigoLoja: integer("codigo_loja").notNull(),
    tipoAvaliacaoId: text("tipo_avaliacao_id")
      .notNull()
      .references(() => tiposAvaliacao.id),
    descricao: text("descricao").notNull(),
    /** Valor descontado em centavos, zero ou mais. */
    valorCentavos: integer("valor_centavos").notNull(),
    /** Referência lógica a `iam.users`: quem lançou. */
    criadoPor: text("criado_por").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("avaliacoes_periodo_idx").on(t.periodoId, t.codigoLoja)],
);

export const ferias = inovafarmaSchema.table(
  "ferias",
  {
    id: text("id").primaryKey(),
    codigoColaborador: integer("codigo_colaborador").notNull(),
    nomeColaborador: text("nome_colaborador").notNull(),
    codigoLoja: integer("codigo_loja").notNull(),
    /** Data de início das férias (`YYYY-MM-DD`). */
    dataInicio: text("data_inicio").notNull(),
    /** Data de fim das férias (`YYYY-MM-DD`, inclusiva). */
    dataFim: text("data_fim").notNull(),
    observacao: text("observacao"),
    /** Referência lógica a `iam.users`: quem lançou. */
    criadoPor: text("criado_por").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("ferias_colaborador_idx").on(t.codigoColaborador), index("ferias_loja_datas_idx").on(t.codigoLoja, t.dataInicio, t.dataFim)],
);

export const pontualidade = inovafarmaSchema.table(
  "pontualidade",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    codigoColaborador: integer("codigo_colaborador").notNull(),
    nomeColaborador: text("nome_colaborador").notNull(),
    codigoLoja: integer("codigo_loja").notNull(),
    /** `"atraso"` ou `"falta"`. */
    tipo: text("tipo").$type<"atraso" | "falta">().notNull(),
    /** Data da ocorrência (`YYYY-MM-DD`). */
    data: text("data").notNull(),
    /** Minutos de atraso (opcional, quando `tipo === "atraso"`). */
    minutos: integer("minutos"),
    observacao: text("observacao"),
    /** Referência lógica a `iam.users`: quem lançou. */
    criadoPor: text("criado_por").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("pontualidade_periodo_idx").on(t.periodoId, t.codigoLoja)],
);

export const motivosAjuste = inovafarmaSchema.table(
  "motivos_ajuste",
  {
    id: text("id").primaryKey(),
    nome: text("nome").notNull(),
    ativo: boolean("ativo").notNull().default(true),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("motivos_ajuste_nome_unique").on(sql`lower(${t.nome})`)],
);

export const justificativasAjuste = inovafarmaSchema.table(
  "justificativas_ajuste",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    /** `Estoque_Movimentacao.CodigoMovimento` no ERP: um Ajuste de Estoque tem no máximo uma Justificativa. */
    codigoMovimento: integer("codigo_movimento").notNull().unique("justificativas_ajuste_codigo_movimento_unique"),
    codigoLoja: integer("codigo_loja").notNull(),
    motivoId: text("motivo_id")
      .notNull()
      .references(() => motivosAjuste.id),
    observacao: text("observacao"),
    /** Referência lógica a `iam.users`: quem justificou. */
    criadoPor: text("criado_por").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("justificativas_ajuste_periodo_idx").on(t.periodoId)],
);

export const tiposMeta = inovafarmaSchema.table(
  "tipos_meta",
  {
    id: text("id").primaryKey(),
    nome: text("nome").notNull(),
    /** Id do Indicador fixo no código do Plugin (`indicadores.ts`). */
    indicador: text("indicador").$type<IndicadorId>().notNull(),
    exibicao: text("exibicao").$type<Exibicao>().notNull(),
    mostrarPremio: boolean("mostrar_premio").notNull(),
    semAlvo: boolean("sem_alvo").notNull(),
    /** Regra do Prêmio validada por `RegraPremio` (R$ em centavos). */
    regra: jsonb("regra").$type<RegraPremio>().notNull(),
    /** Na unidade do Indicador (R$ em centavos). */
    alvoPadrao: doublePrecision("alvo_padrao"),
    /** Lista de Produtos validada por `ListaTipo` (só no Indicador Lista de Produtos). */
    lista: jsonb("lista").$type<ListaTipo>(),
    /** Tipo de Avaliação que a Meta desconta (só no Indicador Avaliações, e obrigatório nele). */
    tipoAvaliacaoId: text("tipo_avaliacao_id").references(() => tiposAvaliacao.id),
    /** O que diminui na proporção dos dias de Férias do Colaborador no Período: nada, o Alvo ou o Prêmio. */
    emFerias: text("em_ferias").$type<AjusteFerias>().notNull().default("nenhum"),
    /** Removido do cadastro, mas guardado por ter Metas em Período fechado. */
    excluido: boolean("excluido").notNull().default(false),
    ativo: boolean("ativo").notNull().default(true),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tipos_meta_nome_unique").on(sql`lower(${t.nome})`).where(sql`NOT ${t.excluido}`)],
);

/** Colunas do Desempenho de Vendas que o cliente monta: o que soma (entradas e/ou união de outras colunas), sem contar um produto duas vezes. */
export const colunasDesempenho = inovafarmaSchema.table(
  "colunas_desempenho",
  {
    id: text("id").primaryKey(),
    nome: text("nome").notNull(),
    ordem: integer("ordem").notNull(),
    /** Entradas validadas por `EntradaLista`: ids do ERP, sem FK. */
    entradas: jsonb("entradas").$type<EntradaLista[]>().notNull().default(sql`'[]'::jsonb`),
    /** Ids de outras colunas cujas entradas esta também soma (ex.: Total Foco), unidas por OR. */
    uniao: jsonb("uniao").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** O que a coluna mostra na tabela (`MEDIDAS_COLUNA`). */
    medidas: jsonb("medidas").$type<MedidaColuna[]>().notNull().default(sql`'["quantidade","valor","participacaoPercent","cmvPercent","ticketMedio"]'::jsonb`),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("colunas_desempenho_nome_unique").on(sql`lower(${t.nome})`)],
);

export const metas = inovafarmaSchema.table(
  "metas",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    tipoId: text("tipo_id")
      .notNull()
      .references(() => tiposMeta.id),
    /** Colaboradores desmarcados da Meta, para a cópia automática não os incluir de novo. */
    excluidos: jsonb("excluidos").$type<number[]>().notNull().default([]),
    /** Ordem de exibição da Meta no Período (1, 2, ...); 0 = legado, desempata pelo nome do Tipo de Meta. */
    ordem: integer("ordem").notNull().default(0),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("metas_periodo_tipo_unique").on(t.periodoId, t.tipoId)],
);

export const metasParticipantes = inovafarmaSchema.table(
  "metas_participantes",
  {
    metaId: text("meta_id")
      .notNull()
      .references(() => metas.id, { onDelete: "cascade" }),
    codigoColaborador: integer("codigo_colaborador").notNull(),
    nome: text("nome").notNull(),
    /** Na unidade do Indicador do Tipo de Meta (R$ em centavos); null: pendente. */
    alvo: doublePrecision("alvo"),
    /** Prêmio próprio do Participante, no tipo de regra do Tipo de Meta; null: o do Tipo de Meta. */
    premio: jsonb("premio").$type<RegraPremio>(),
  },
  (t) => [primaryKey({ columns: [t.metaId, t.codigoColaborador] })],
);

/** Apuração das Metas gravada no fechamento do Closing Period (ADR 0007); a reabertura a apaga. */
export const apuracoesMetas = inovafarmaSchema.table("apuracoes_metas", {
  /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
  periodoId: text("periodo_id").primaryKey(),
  /** Metas com o Tipo de Meta e o resultado de cada Participante, como estavam no fechamento. */
  metas: jsonb("metas").$type<MetaApurada[]>().notNull(),
  /** Comissão e Incentivo de vendas de cada Colaborador no ERP, por `codigoColaborador`, como estavam no fechamento. */
  comissoes: jsonb("comissoes").$type<ComissoesPorColaborador>().notNull().default(sql`'{}'::jsonb`),
  apuradoEm: timestamp("apurado_em").notNull(),
});

/** Baixas de Pré-vencido de cada Filial gravadas no fechamento do Closing Period; a reabertura as apaga. */
export const preVencidosBaixasCongeladas = inovafarmaSchema.table(
  "pre_vencidos_baixas_congeladas",
  {
    /** Referência lógica a `closing_period.periods`, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    codigoLoja: integer("codigo_loja").notNull(),
    /** Fim do Período na hora do ERP (`AAAA-MM-DD HH:MM:SS`): as vendas até aqui já estão contadas. */
    ate: text("ate").notNull(),
    /** Baixas das vendas do Período, como estavam no fechamento. */
    baixas: jsonb("baixas").$type<BaixaDoPeriodo[]>().notNull(),
    /** Quantidade e Restante de cada Item no fim do Período, pelo id do Item. */
    itens: jsonb("itens").$type<Record<string, ItemCongelado>>().notNull(),
    congeladoEm: timestamp("congelado_em").notNull(),
  },
  (t) => [primaryKey({ columns: [t.periodoId, t.codigoLoja] }), index("pre_vencidos_baixas_congeladas_loja_idx").on(t.codigoLoja, t.ate)],
);

/** Correções de Baixa: quanto de uma linha de venda do ERP (venda + produto) foi de fato Pré-vencido. */
export const preVencidosCorrecoesBaixa = inovafarmaSchema.table(
  "pre_vencidos_correcoes_baixa",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `closing_period.periods`: o Período da venda, sem FK entre Modules. */
    periodoId: text("periodo_id").notNull(),
    codigoLoja: integer("codigo_loja").notNull(),
    /** `Venda.CodigoVenda` do ERP. */
    vendaId: integer("venda_id").notNull(),
    /** Identificador opaco do produto (`Produto.rowguid`). */
    produtoId: text("produto_id").notNull(),
    quantidade: integer("quantidade").notNull(),
    motivo: text("motivo").notNull(),
    /** Referência lógica a `iam.users`: quem corrigiu por último. */
    autorId: text("autor_id").notNull(),
    autorNome: text("autor_nome").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pre_vencidos_correcoes_baixa_linha_idx").on(t.codigoLoja, t.vendaId, t.produtoId)],
);

/** Pedidos de compra: uma entidade com estados; os itens (produto, nome e quantidade por Filial) ficam no próprio Pedido. */
export const pedidos = inovafarmaSchema.table(
  "pedidos",
  {
    id: text("id").primaryKey(),
    status: text("status").notNull(),
    itens: jsonb("itens").$type<ItemPedido[]>().notNull(),
    /** `produtoId` -> código do fornecedor escolhido na confirmação. */
    escolhas: jsonb("escolhas").$type<Escolhas>().notNull().default({}),
    confirmadoEm: timestamp("confirmado_em"),
    /** Referência lógica a `iam.users`, sem FK entre Modules. */
    criadoPorId: text("criado_por_id").notNull(),
    criadoPorNome: text("criado_por_nome").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [index("pedidos_status_idx").on(t.status, t.criadoEm)],
);

/** Cotação do Pedido: uma linha por fornecedor participante (só o código; o nome vem sempre do ERP). */
export const pedidosCotacoes = inovafarmaSchema.table(
  "pedidos_cotacoes",
  {
    /** Pedido da cotação (`pedidos.id`). */
    pedidoId: text("pedido_id").notNull(),
    /** Código do Fornecedor no ERP, sem FK. */
    codigoFornecedor: integer("codigo_fornecedor").notNull(),
    /** Preço por produto (`produtoId` -> preço; null = sem oferta); null enquanto a planilha não foi importada. */
    precos: jsonb("precos").$type<Record<string, number | null>>(),
    /** Quantidade que o fornecedor confirmou por produto na planilha (`produtoId` -> quantidade); só os produtos em que ela veio preenchida. */
    quantidades: jsonb("quantidades").$type<Record<string, number>>(),
    /** Posição em que o fornecedor foi escolhido. */
    ordem: integer("ordem").notNull(),
    importadoEm: timestamp("importado_em"),
    version: integer("version").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.pedidoId, t.codigoFornecedor] })],
);

/** Estoque Mínimo e máximo por produto e Filial (valores do Celestia, nunca do ERP). */
export const pedidosMinimos = inovafarmaSchema.table(
  "pedidos_minimos",
  {
    /** Identificador opaco do produto (`Produto.rowguid`), sem FK. */
    produtoId: text("produto_id").notNull(),
    /** Código da Filial no ERP, sem FK. */
    codigoLoja: integer("codigo_loja").notNull(),
    minimo: doublePrecision("minimo").notNull(),
    maximo: doublePrecision("maximo"),
    version: integer("version").notNull().default(1),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.produtoId, t.codigoLoja] })],
);

/** Visões salvas do Lançamento de Pedidos: privadas por Usuário e sem a data. */
export const pedidosVisoes = inovafarmaSchema.table(
  "pedidos_visoes",
  {
    id: text("id").primaryKey(),
    /** Referência lógica a `iam.users`, sem FK entre Modules. */
    usuarioId: text("usuario_id").notNull(),
    nome: text("nome").notNull(),
    lojas: integer("lojas").array().notNull().default(sql`'{}'::integer[]`),
    /** O "Filtro de produtos": entradas validadas por `EntradaLista`, ids do ERP, sem FK. */
    entradas: jsonb("entradas").$type<EntradaLista[]>().notNull().default(sql`'[]'::jsonb`),
    apenasComMinimo: boolean("apenas_com_minimo").notNull().default(false),
    falteiro: text("falteiro").$type<ModoFalteiro>().notNull().default("incluir"),
    incluirSemVenda: boolean("incluir_sem_venda").notNull().default(false),
    padrao: boolean("padrao").notNull().default(false),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    uniqueIndex("pedidos_visoes_usuario_nome_unique").on(t.usuarioId, sql`lower(${t.nome})`),
    uniqueIndex("pedidos_visoes_usuario_padrao_unique").on(t.usuarioId).where(sql`${t.padrao}`),
  ],
);

/** Regras de Limite de Compras: o que se controla (Lista de Produtos e distribuidoras). */
export const limitesRegras = inovafarmaSchema.table(
  "limites_regras",
  {
    id: text("id").primaryKey(),
    nome: text("nome").notNull(),
    /** A Lista de Produtos, validada por `EntradaLista`: ids do ERP, sem FK. */
    entradas: jsonb("entradas").$type<EntradaLista[]>().notNull(),
    /** Códigos das distribuidoras no ERP, sem FK; vazio: todas. */
    fornecedores: integer("fornecedores").array().notNull().default(sql`'{}'::integer[]`),
    version: integer("version").notNull().default(1),
  },
  (t) => [uniqueIndex("limites_regras_nome_unique").on(sql`lower(${t.nome})`)],
);

/** Valores do Limite: quanto se pode comprar de uma Regra em uma vigência, no total ou por Filial. */
export const limitesValores = inovafarmaSchema.table(
  "limites_valores",
  {
    id: text("id").primaryKey(),
    regraId: text("regra_id").notNull(),
    /** Primeiro e último dia da vigência, `AAAA-MM-DD`. */
    inicio: text("inicio").notNull(),
    fim: text("fim").notNull(),
    /** Validada por `Distribuicao` (R$ em centavos). */
    distribuicao: jsonb("distribuicao").$type<Distribuicao>().notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => [foreignKey({ name: "limites_valores_regra_fk", columns: [t.regraId], foreignColumns: [limitesRegras.id] }), index("limites_valores_regra_idx").on(t.regraId)],
);

/** Falteiro de Pedidos: produtos em falta registrados por Filial ou para todas as Filiais (`codigoLoja = null`). */
export const pedidosFalteiro = inovafarmaSchema.table(
  "pedidos_falteiro",
  {
    id: text("id").primaryKey(),
    /** Identificador opaco do produto (`Produto.rowguid`), sem FK. */
    produtoId: text("produto_id").notNull(),
    /** Código da Filial no ERP, sem FK; null quando a falta vale para todas as Filiais. */
    codigoLoja: integer("codigo_loja"),
    quantidade: integer("quantidade"),
    observacao: text("observacao"),
    /** Referência lógica a `iam.users`, sem FK entre Modules. */
    criadoPorId: text("criado_por_id").notNull(),
    criadoPorNome: text("criado_por_nome").notNull(),
    version: integer("version").notNull().default(1),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em").notNull().defaultNow(),
  },
  (t) => [unique("pedidos_falteiro_produto_loja_unique").on(t.produtoId, t.codigoLoja).nullsNotDistinct()],
);
