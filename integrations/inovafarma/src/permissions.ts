import { definePermissions } from "@platform/core/permissions";

/** Permissions do Plugin InovaFarma (chaves `inovafarma:<recurso>:<acao>`). */
export const INOVAFARMA_PERMISSIONS = definePermissions("inovafarma", {
  "integration:view": {
    label: "Visualizar módulo InovaFarma",
    description: "Permite abrir a tela e consultar dados integrados do InovaFarma.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para visualizar o InovaFarma.",
  },
  "vendas-geral:view": {
    label: "Desempenho de Vendas: Visualização Geral",
    description: "Permite ver o Desempenho de Vendas de todas as Filiais e de todos os Colaboradores.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Geral do Desempenho de Vendas.",
  },
  "vendas-loja:view": {
    label: "Desempenho de Vendas: Visualização Filial",
    description: "Permite ver o Desempenho de Vendas das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Filial do Desempenho de Vendas.",
  },
  "vendas-individual:view": {
    label: "Desempenho de Vendas: Visualização Individual",
    description: "Permite ver o Desempenho de Vendas do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Individual do Desempenho de Vendas.",
  },
  "colaboradores:view": {
    label: "Visualizar Colaboradores",
    description: "Permite abrir a página Colaboradores e consultar os Colaboradores do InovaFarma.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para visualizar os Colaboradores do InovaFarma.",
  },
  "colaboradores:update": {
    label: "Alterar vínculos de Colaboradores",
    description: "Permite vincular, alterar e desfazer o vínculo de um Colaborador do InovaFarma.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para alterar os vínculos dos Colaboradores do InovaFarma.",
  },
  "pre-vencidos-estoque:manage": {
    label: "Pré-vencidos: Gerir o Estoque",
    description: "Permite incluir, editar e excluir Itens de Pré-vencido no Estoque das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir o Estoque de Pré-vencidos.",
  },
  "pre-vencidos-baixas:manage": {
    label: "Pré-vencidos: Gerir as Baixas",
    description: "Permite fazer Correções de Baixa nas Filiais do Colaborador vinculado ao Usuário e incluir Itens com data de abrangência retroativa. Ver as Baixas depende das Visualizações.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir as Baixas de Pré-vencidos.",
  },
  "pre-vencidos-baixas-geral:view": {
    label: "Baixas de Pré-vencido: Visualização Geral",
    description: "Permite ver as Baixas de Pré-vencido de todas as Filiais e de todos os Colaboradores.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Geral das Baixas de Pré-vencido.",
  },
  "pre-vencidos-baixas-loja:view": {
    label: "Baixas de Pré-vencido: Visualização Filial",
    description: "Permite ver as Baixas de Pré-vencido das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Filial das Baixas de Pré-vencido.",
  },
  "pre-vencidos-baixas-individual:view": {
    label: "Baixas de Pré-vencido: Visualização Individual",
    description: "Permite ver as Baixas de Pré-vencido do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para a Visualização Individual das Baixas de Pré-vencido.",
  },
  "avaliacoes-individual:view": {
    label: "Avaliações: Visualização Individual",
    description: "Permite ver as Avaliações recebidas pelo Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver as próprias Avaliações.",
  },
  "avaliacoes-loja:manage": {
    label: "Avaliações: Gerenciar por Filial",
    description: "Permite lançar, editar, excluir e ver as Avaliações dos Colaboradores das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar as Avaliações da Filial.",
  },
  "avaliacoes-geral:manage": {
    label: "Avaliações: Gerenciar todas",
    description: "Permite lançar, editar, excluir e ver as Avaliações dos Colaboradores de todas as Filiais, e cadastrar os Tipos de Avaliação.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar as Avaliações de todas as Filiais.",
  },
  "ferias-individual:view": {
    label: "Férias: Visualização Individual",
    description: "Permite ver as Férias registradas para o Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver as próprias Férias.",
  },
  "ferias-loja:manage": {
    label: "Férias: Gerenciar por Filial",
    description: "Permite lançar, editar, excluir e ver as Férias dos Colaboradores das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar as Férias da Filial.",
  },
  "ferias-geral:manage": {
    label: "Férias: Gerenciar todas",
    description: "Permite lançar, editar, excluir e ver as Férias dos Colaboradores de todas as Filiais.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar as Férias de todas as Filiais.",
  },
  "pontualidade-individual:view": {
    label: "Pontualidade: Visualização Individual",
    description: "Permite ver as ocorrências de Pontualidade registradas para o Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver a própria Pontualidade.",
  },
  "pontualidade-loja:manage": {
    label: "Pontualidade: Gerenciar por Filial",
    description: "Permite lançar, editar, excluir e ver a Pontualidade dos Colaboradores das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar a Pontualidade da Filial.",
  },
  "pontualidade-geral:manage": {
    label: "Pontualidade: Gerenciar todas",
    description: "Permite lançar, editar, excluir e ver a Pontualidade dos Colaboradores de todas as Filiais.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar a Pontualidade de todas as Filiais.",
  },
  "furo-estoque-loja:manage": {
    label: "Furo de Estoque: Justificar por Filial",
    description: "Permite ver e justificar os Ajustes de Estoque das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para justificar os Ajustes de Estoque da Filial.",
  },
  "furo-estoque-geral:manage": {
    label: "Furo de Estoque: Justificar todas e gerenciar Motivos",
    description: "Permite ver e justificar os Ajustes de Estoque de todas as Filiais e cadastrar os Motivos do Ajuste.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para justificar os Ajustes de Estoque de todas as Filiais.",
  },
  "colunas-desempenho:manage": {
    label: "Desempenho de Vendas: Gerenciar colunas",
    description: "Permite criar, alterar e remover as colunas personalizadas do Desempenho de Vendas (o que cada uma soma: Produtos, Grupos, Seções e Laboratórios).",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar as colunas do Desempenho de Vendas.",
  },
  "tipos-meta:manage": {
    label: "Metas: Gerenciar Tipos de Meta",
    description: "Permite cadastrar, alterar, ativar, desativar e remover os Tipos de Meta e aplicar o Alvo padrão às Metas dos Períodos abertos.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerenciar os Tipos de Meta.",
  },
  "metas:manage": {
    label: "Metas: Montar Metas",
    description: "Permite montar as Metas de cada Período de Fechamento: Tipos, Participantes, Alvos e Lista de Produtos.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para montar as Metas.",
  },
  "metas-geral:view": {
    label: "Metas: Acompanhamento de todas as Filiais",
    description: "Permite ver o Acompanhamento das Metas de todos os Colaboradores: Realizado, % Atingido e Prêmio.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver o Acompanhamento das Metas de todas as Filiais.",
  },
  "metas-loja:view": {
    label: "Metas: Acompanhamento por Filial",
    description: "Permite ver o Acompanhamento das Metas dos Colaboradores das Filiais do Colaborador vinculado ao Usuário.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver o Acompanhamento das Metas da Filial.",
  },
  "metas-individual:view": {
    label: "Metas: Minhas Metas",
    description: "Permite ver as Metas do Colaborador vinculado ao Usuário, na Exibição escolhida no Tipo de Meta.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver as próprias Metas.",
  },
  "pedidos-lancamento:ver": {
    label: "Pedidos: Lançamento",
    description: "Permite abrir o Lançamento de Pedidos e ver as vendas, o estoque e as compras dos produtos por Filial.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver o Lançamento de Pedidos.",
  },
  "pedidos-pedidos:gerir": {
    label: "Pedidos: Gerir Pedidos",
    description: "Permite gerar Pedidos a partir dos produtos marcados no Lançamento, editar Pedidos ainda não confirmados, cancelar e finalizar Pedidos, cotar com fornecedores e conferir o recebimento pela NF.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir os Pedidos.",
  },
  "pedidos-pedidos:confirmar": {
    label: "Pedidos: Confirmar Pedidos",
    description: "Permite escolher o fornecedor de cada produto, confirmar o Pedido cotado e gerar o PDF por fornecedor.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para confirmar Pedidos.",
  },
  "pedidos-todas-lojas:gerir": {
    label: "Pedidos: Todas as Filiais",
    description: "Permite gerar e alterar Pedidos de qualquer Filial. Sem ela, o Usuário só mexe nos Pedidos das Filiais do Colaborador vinculado.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir Pedidos de todas as Filiais.",
  },
  "pedidos-minimos:editar": {
    label: "Pedidos: Editar estoque mínimo e máximo",
    description: "Permite editar o estoque mínimo e máximo dos produtos por Filial na grade do Lançamento de Pedidos.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para editar o estoque mínimo e máximo.",
  },
  "pedidos-limites:ver": {
    label: "Pedidos: Ver Limites de Compras",
    description: "Permite ver as Regras e os Valores do Limite de Compras e o consumo de cada um.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para ver os Limites de Compras.",
  },
  "pedidos-limites:gerir": {
    label: "Pedidos: Gerir Limites de Compras",
    description: "Permite criar, alterar e excluir as Regras e os Valores do Limite de Compras.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir os Limites de Compras.",
  },
  "pedidos-falteiro:gerir": {
    label: "Pedidos: Gerir Falteiro",
    description: "Permite registrar, editar e remover produtos em falta no Falteiro (nas Filiais do Colaborador vinculado, ou em todas as Filiais com Pedidos: Todas as Filiais) e marcá-los direto no Lançamento.",
    deniedMessage: "Acesso negado: o usuário não possui permissão para gerir o Falteiro.",
  },
});
