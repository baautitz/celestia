import { resolve } from "node:path";
import type { MiddlewareHandler } from "hono";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { defineModule, type ModuleDef } from "@platform/core/module";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { createInovafarmaDriver } from "./driver.js";
import { registerColaboradoresRoutes, type UsersService } from "./colaboradores-routes.js";
import { declareColunasDesempenhoAudit } from "./colunas-desempenho-audit.js";
import { registerColunasDesempenhoRoutes } from "./colunas-desempenho-routes.js";
import { MemoryColunaDesempenhoStore } from "./colunas-desempenho-store.js";
import { PostgresColunaDesempenhoStore } from "./postgres-colunas-desempenho-store.js";
import { declarePedidosAudit } from "./pedidos-audit.js";
import { declareCotacaoAudit } from "./cotacao-audit.js";
import { registerCotacaoRoutes } from "./cotacao-routes.js";
import { MemoryCotacaoStore } from "./cotacao-store.js";
import { PostgresCotacaoStore } from "./postgres-cotacao-store.js";
import { declareConfirmacaoAudit } from "./pedidos-confirmacao-audit.js";
import { registerConfirmacaoRoutes } from "./pedidos-confirmacao-routes.js";
import { authDoPedido } from "./pedidos-escopo-lojas.js";
import { registerPedidosRoutes } from "./pedidos-routes.js";
import { MemoryPedidoStore } from "./pedidos-store.js";
import { PostgresPedidoStore } from "./postgres-pedidos-store.js";
import { declareLimitesAudit } from "./pedidos-limites-audit.js";
import { registerPedidosLimitesRoutes } from "./pedidos-limites-routes.js";
import { MemoryLimitesStore } from "./pedidos-limites-store.js";
import { PostgresLimitesStore } from "./postgres-pedidos-limites-store.js";
import { declareFalteiroAudit } from "./pedidos-falteiro-audit.js";
import { registerPedidosFalteiroRoutes } from "./pedidos-falteiro-routes.js";
import { MemoryFalteiroStore } from "./pedidos-falteiro-store.js";
import { PostgresFalteiroStore } from "./postgres-pedidos-falteiro-store.js";
import { declarePedidosMinimosAudit } from "./pedidos-minimos-audit.js";
import { MemoryMinimoMaximoStore } from "./pedidos-minimos-store.js";
import { PostgresMinimoMaximoStore } from "./postgres-pedidos-minimos-store.js";
import { registerPedidosEstudoRoutes } from "./pedidos-estudo-routes.js";
import { registerPedidosLancamentoRoutes } from "./pedidos-lancamento-routes.js";
import { registerPedidosVisoesRoutes } from "./pedidos-visoes-routes.js";
import { MemoryPedidosVisoesStore } from "./pedidos-visoes-store.js";
import { PostgresPedidosVisoesStore } from "./postgres-pedidos-visoes-store.js";
import { registerDesempenhoRoutes } from "./desempenho-routes.js";
import type { ErpQuery } from "./metas-comum.js";
import { PostgresVinculoStore } from "./postgres-vinculo-store.js";
import { declareAvaliacaoAudit } from "./avaliacoes-audit.js";
import { registerAvaliacoesRoutes } from "./avaliacoes-routes.js";
import { MemoryAvaliacaoStore } from "./avaliacoes-store.js";
import { declareTiposAvaliacaoAudit } from "./tipos-avaliacao-audit.js";
import { registerTiposAvaliacaoRoutes } from "./tipos-avaliacao-routes.js";
import { MemoryTipoAvaliacaoStore } from "./tipos-avaliacao-store.js";
import { PostgresTipoAvaliacaoStore } from "./postgres-tipos-avaliacao-store.js";
import { PostgresAvaliacaoStore } from "./postgres-avaliacao-store.js";
import { declareFeriasAudit } from "./ferias-audit.js";
import { registerFeriasRoutes } from "./ferias-routes.js";
import { MemoryFeriasStore } from "./ferias-store.js";
import { PostgresFeriasStore } from "./postgres-ferias-store.js";
import { declarePontualidadeAudit } from "./pontualidade-audit.js";
import { registerPontualidadeRoutes } from "./pontualidade-routes.js";
import { MemoryPontualidadeStore } from "./pontualidade-store.js";
import { PostgresPontualidadeStore } from "./postgres-pontualidade-store.js";
import { declareFuroEstoqueAudit } from "./furo-estoque-audit.js";
import { registerFuroEstoqueRoutes } from "./furo-estoque-routes.js";
import { MemoryFuroEstoqueStore } from "./furo-estoque-store.js";
import { PostgresFuroEstoqueStore } from "./postgres-furo-estoque-store.js";
import { declareTiposMetaAudit } from "./tipos-meta-audit.js";
import { declareMetasAudit } from "./metas-audit.js";
import { registerMetasRoutes } from "./metas-routes.js";
import { registerAcompanhamentoRoutes } from "./acompanhamento-routes.js";
import { MemoryApuracaoStore } from "./apuracao-store.js";
import { declareApuracaoAudit } from "./apuracao-audit.js";
import { PostgresApuracaoStore } from "./postgres-apuracao-store.js";
import { registerTiposMetaRoutes } from "./tipos-meta-routes.js";
import { MemoryTipoMetaStore } from "./tipos-meta-store.js";
import { MemoryMetaStore } from "./metas-store.js";
import { PostgresTipoMetaStore } from "./postgres-tipos-meta-store.js";
import { PostgresMetaStore } from "./postgres-meta-store.js";
import { registerPreVencidosRoutes, type PeriodsService } from "./pre-vencidos-routes.js";
import { declareItemPreVencidoAudit } from "./estoque-pre-vencidos-audit.js";
import { registerEstoquePreVencidosRoutes } from "./estoque-pre-vencidos-routes.js";
import { registerBaixasPreVencidosRoutes } from "./baixas-pre-vencidos-routes.js";
import { MemoryEstoquePreVencidoStore } from "./estoque-pre-vencidos-store.js";
import { MemoryBaixasCongeladasStore } from "./baixas-congeladas-store.js";
import { PostgresBaixasCongeladasStore } from "./postgres-baixas-congeladas-store.js";
import { registerCongelamentoBaixas, type BaixasDoPeriodoDeps } from "./baixas-do-periodo.js";
import { MemoryCorrecaoBaixaStore } from "./correcoes-baixa-store.js";
import { PostgresCorrecaoBaixaStore } from "./postgres-correcoes-baixa-store.js";
import { declareCorrecaoBaixaAudit } from "./correcoes-baixa-audit.js";
import { declareBaixasCongeladasAudit } from "./baixas-congeladas-audit.js";
import { PostgresEstoquePreVencidoStore } from "./postgres-estoque-pre-vencidos-store.js";
import { declareVinculoAudit, type AuditService } from "./vinculo-audit.js";
import { MemoryVinculoStore } from "./vinculo-store.js";

export { INOVAFARMA_PERMISSIONS, createInovafarmaDriver, PostgresVinculoStore, PostgresTipoMetaStore, PostgresFuroEstoqueStore };
export { NomeDuplicadoError } from "./erros-de-store.js";
export { UsuarioJaVinculadoError, VersaoDesatualizadaError } from "./vinculo-store.js";

/** Migrations do Plugin (schema Postgres "inovafarma"), na raiz do pacote: valem para `src` e para `dist`. */
export const INOVAFARMA_MIGRATIONS = { folder: resolve(import.meta.dirname, "../drizzle"), schema: "inovafarma" };

export interface InovafarmaPluginDeps {
  /** Middleware de autenticação injetado pelo servidor. */
  auth: MiddlewareHandler;
  /** Clientes de ERP ativos por ID; o InovaFarma utiliza a conexão com id `erpId`. */
  erpClients?: Record<string, ErpQuery | undefined>;
  /** ID do ERP configurado no módulo central de ERPs (padrão: "inovafarma"). */
  erpId?: string;
  /** Postgres do Celestia; sem ele os vínculos ficam em memória. */
  db?: NodePgDatabase;
}

/**
 * Plugin InovaFarma: módulo cliente que consome a conexão MSSQL gerenciada pela plataforma
 * e expõe rotas de consulta sobre os dados do ERP.
 */
export function createInovafarmaPlugin({ auth, erpClients = {}, erpId = "inovafarma", db }: InovafarmaPluginDeps): ModuleDef {
  return defineModule({
    id: "inovafarma",
    version: "1.0.0",
    dependsOn: ["iam", "audit", "closing_period"],
    permissions: INOVAFARMA_PERMISSIONS,
    migrations: INOVAFARMA_MIGRATIONS,
    register({ routes, permissions, services, events }) {
      const audit = services.use<AuditService>("audit", "log");
      declareVinculoAudit(audit);
      declareItemPreVencidoAudit(audit);
      declareCorrecaoBaixaAudit(audit);
      declareBaixasCongeladasAudit(audit);
      declareAvaliacaoAudit(audit);
      declareTiposAvaliacaoAudit(audit);
      declareFeriasAudit(audit);
      declarePontualidadeAudit(audit);
      declareFuroEstoqueAudit(audit);
      declareTiposMetaAudit(audit);
      declareColunasDesempenhoAudit(audit);
      declareMetasAudit(audit);
      declareApuracaoAudit(audit);
      declarePedidosAudit(audit);
      declareCotacaoAudit(audit);
      declareConfirmacaoAudit(audit);
      const store = db ? new PostgresVinculoStore(db) : new MemoryVinculoStore();
      const avaliacoes = db ? new PostgresAvaliacaoStore(db) : new MemoryAvaliacaoStore();
      const tiposAvaliacao = db ? new PostgresTipoAvaliacaoStore(db) : new MemoryTipoAvaliacaoStore();
      const ferias = db ? new PostgresFeriasStore(db) : new MemoryFeriasStore();
      const pontualidade = db ? new PostgresPontualidadeStore(db) : new MemoryPontualidadeStore();
      const users = services.use<UsersService>("iam", "users");
      const periods = services.use<PeriodsService>("closing_period", "periods");
      registerColaboradoresRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        store,
        users,
        audit,
      });
      registerPreVencidosRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        vinculos: store,
        periods,
      });
      const estoquePreVencidos = db ? new PostgresEstoquePreVencidoStore(db) : new MemoryEstoquePreVencidoStore();
      const baixasCongeladas = db ? new PostgresBaixasCongeladasStore(db) : new MemoryBaixasCongeladasStore();
      const correcoesBaixa = db ? new PostgresCorrecaoBaixaStore(db) : new MemoryCorrecaoBaixaStore();
      const baixasDeps: BaixasDoPeriodoDeps = { erpClient: () => erpClients[erpId], store: estoquePreVencidos, congeladas: baixasCongeladas, correcoes: correcoesBaixa };
      registerCongelamentoBaixas({ events, periods, audit, users, ...baixasDeps });
      registerEstoquePreVencidosRoutes({ routes, permissions, auth, ...baixasDeps, vinculos: store, periods, audit });
      registerBaixasPreVencidosRoutes({ routes, permissions, auth, ...baixasDeps, vinculos: store, periods, audit });
      registerAvaliacoesRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        store: avaliacoes,
        tipos: tiposAvaliacao,
        vinculos: store,
        users,
        periods,
        audit,
      });
      registerFeriasRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        store: ferias,
        vinculos: store,
        users,
        audit,
      });
      registerPontualidadeRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        store: pontualidade,
        vinculos: store,
        users,
        periods,
        audit,
      });
      registerFuroEstoqueRoutes({
        routes,
        permissions,
        auth,
        erpClient: () => erpClients[erpId],
        store: db ? new PostgresFuroEstoqueStore(db) : new MemoryFuroEstoqueStore(),
        vinculos: store,
        users,
        periods,
        audit,
      });
      registerPedidosVisoesRoutes({ routes, permissions, auth, store: db ? new PostgresPedidosVisoesStore(db) : new MemoryPedidosVisoesStore() });
      declarePedidosMinimosAudit(audit);
      declareFalteiroAudit(audit);
      const pedidos = db ? new PostgresPedidoStore(db) : new MemoryPedidoStore();
      const minimos = db ? new PostgresMinimoMaximoStore(db) : new MemoryMinimoMaximoStore();
      const limites = db ? new PostgresLimitesStore(db) : new MemoryLimitesStore();
      const falteiro = db ? new PostgresFalteiroStore(db) : new MemoryFalteiroStore();
      registerPedidosLancamentoRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], minimos, limites, audit, pedidos, falteiro, vinculos: store });
      registerPedidosFalteiroRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], falteiro, vinculos: store, audit });
      registerPedidosEstudoRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId] });
      // Gerar e alterar Pedido só nas Filiais do Vínculo do Usuário, salvo com a Permission de todas.
      const authPedido = authDoPedido({ permissions, auth, vinculos: store, pedidos });
      registerPedidosRoutes({ routes, permissions, auth: authPedido, store: pedidos, vinculos: store, audit });
      const cotacoes = db ? new PostgresCotacaoStore(db) : new MemoryCotacaoStore();
      registerCotacaoRoutes({ routes, permissions, auth: authPedido, erpClient: () => erpClients[erpId], pedidos, cotacoes, audit });
      registerConfirmacaoRoutes({ routes, permissions, auth: authPedido, erpClient: () => erpClients[erpId], pedidos, cotacoes, audit });
      declareLimitesAudit(audit);
      registerPedidosLimitesRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], limites, pedidos, cotacoes, minimos, audit });
      const tiposMeta = db ? new PostgresTipoMetaStore(db) : new MemoryTipoMetaStore();
      const metas = db ? new PostgresMetaStore(db) : new MemoryMetaStore();
      registerTiposMetaRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], store: tiposMeta, tiposAvaliacao, metas, periods, audit });
      registerTiposAvaliacaoRoutes({ routes, permissions, auth, store: tiposAvaliacao, tiposMeta, audit });
      registerMetasRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], tipos: tiposMeta, metas, vinculos: store, periods, audit });
      registerAcompanhamentoRoutes({
        routes,
        permissions,
        auth,
        events,
        erpClient: () => erpClients[erpId],
        tipos: tiposMeta,
        metas,
        vinculos: store,
        avaliacoes,
        tiposAvaliacao,
        ferias,
        pontualidade,
        estoque: estoquePreVencidos,
        congeladas: baixasCongeladas,
        correcoes: correcoesBaixa,
        apuracoes: db ? new PostgresApuracaoStore(db) : new MemoryApuracaoStore(),
        periods,
        audit,
        users,
      });
      const colunasDesempenho = db ? new PostgresColunaDesempenhoStore(db) : new MemoryColunaDesempenhoStore();
      registerColunasDesempenhoRoutes({ routes, permissions, auth, store: colunasDesempenho, audit });
      registerDesempenhoRoutes({ routes, permissions, auth, erpClient: () => erpClients[erpId], vinculos: store, periods, colunas: colunasDesempenho });
    },
  });
}
