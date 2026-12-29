import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { AVALIACAO_ACTIONS, AVALIACAO_PLUGIN, AVALIACAO_TARGET, type AtributosAvaliacao } from "./avaliacoes-audit.js";
import type { Avaliacao, AvaliacaoStore } from "./avaliacoes-store.js";
import { COLABORADORES_SQL, type UsersService } from "./colaboradores-routes.js";
import { ator, Codigo, CodigoEmTexto, ERP_INDISPONIVEL, PERIODO_NAO_ENCONTRADO, periodoAindaAberto, recusaDeValidacao, Version, versaoDaQuery, versaoDesatualizada, vinculoDoUsuario, type AuthContext, type ErpQuery } from "./metas-comum.js";
import { lojasDoErp } from "./pre-vencidos-comum.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import type { PeriodoResumo, PeriodsService } from "./pre-vencidos-routes.js";
import type { TipoAvaliacao, TipoAvaliacaoStore } from "./tipos-avaliacao-store.js";
import type { AuditService } from "./vinculo-audit.js";
import type { VinculoStore } from "./vinculo-store.js";

export interface AvaliacoesRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: ModuleContext["permissions"];
  auth: MiddlewareHandler;
  erpClient: () => ErpQuery | undefined;
  store: AvaliacaoStore;
  tipos: TipoAvaliacaoStore;
  vinculos: VinculoStore;
  users: UsersService;
  periods: PeriodsService;
  audit: AuditService;
}

interface LinhaColaborador {
  codigoColaborador: number;
  nome: string | null;
  ativo: boolean | number;
  codigoEmpresa: number;
}

/** Colaborador que pode receber Avaliação, com as Filiais que contam para quem gerencia. */
interface Elegivel {
  codigoColaborador: number;
  nome: string;
  lojas: number[];
}

const VERSAO_DESATUALIZADA = versaoDesatualizada("A Avaliação foi alterada por outra pessoa. A lista foi recarregada.");
const PERIODO_FECHADO = "O Período de Fechamento está fechado: não é possível lançar, alterar nem excluir.";
const NAO_ENCONTRADA = "Avaliação não encontrada.";
const TIPO_INVALIDO = "Escolha um Tipo de Avaliação do cadastro.";
const LOJA_FORA = "A Filial informada não está entre as Filiais que você gerencia.";

const Descricao = z.string().trim().min(1, "Informe a descrição.").max(500, "A descrição deve ter no máximo 500 caracteres.");
// Em reais, com até 2 casas: 0,001 viraria 0 centavos. Zero continua aceito (uma Avaliação sem desconto).
const Valor = z
  .number({ error: "Informe o valor descontado." })
  .min(0, "O valor descontado não pode ser negativo.")
  .max(1_000_000, "Valor descontado muito alto.")
  .multipleOf(0.01, "O valor descontado deve ter no máximo 2 casas decimais.");
const TipoId = z.string({ error: "Escolha o Tipo de Avaliação." }).min(1, "Escolha o Tipo de Avaliação.");
const Nova = z.object({ periodoId: z.string().min(1), codigoColaborador: Codigo, codigoLoja: Codigo, tipoAvaliacaoId: TipoId, descricao: Descricao, valor: Valor });
const Edicao = z.object({ tipoAvaliacaoId: TipoId, descricao: Descricao, valor: Valor, version: Version });
const PeriodoId = z.string({ error: "Parâmetro 'periodoId' é obrigatório." }).min(1, "Parâmetro 'periodoId' é obrigatório.");
/** Filtros da listagem de quem gerencia; `""` é o mesmo que ausente. */
const Filtro = z.object({ periodoId: PeriodoId, codigoLoja: CodigoEmTexto.optional(), codigoColaborador: CodigoEmTexto.optional(), tipoAvaliacaoId: z.string().optional() });

const centavos = (valor: number) => Math.round(valor * 100);

const nomeDoTipo = (tipos: TipoAvaliacao[], id: string) => tipos.find((t) => t.id === id)?.nome ?? "";

/** O que a API devolve: valor em reais, o nome do Tipo e sem o id de quem lançou. */
const publico = ({ valorCentavos, criadoPor: _criadoPor, ...resto }: Avaliacao, tipos: TipoAvaliacao[]) => ({ ...resto, tipo: nomeDoTipo(tipos, resto.tipoAvaliacaoId), valor: valorCentavos / 100 });

export function registerAvaliacoesRoutes({ routes, permissions, auth, erpClient, store, tipos, vinculos, users, periods, audit }: AvaliacoesRoutesDeps): void {
  const individual = INOVAFARMA_PERMISSIONS.ref("avaliacoes-individual:view");
  const porLoja = INOVAFARMA_PERMISSIONS.ref("avaliacoes-loja:manage");
  const geral = INOVAFARMA_PERMISSIONS.ref("avaliacoes-geral:manage");
  const pode = (c: AuthContext, ref: { key: string }) => permissions.has(c.get("user")?.permissions, ref.key);
  const podeGerenciar = (c: AuthContext) => pode(c, geral) || pode(c, porLoja);

  const vinculoDe = async (c: AuthContext) => {
    const sub = c.get("user")?.sub;
    return sub ? vinculoDoUsuario(vinculos, sub) : null;
  };

  /** Filiais que o Usuário gerencia: todas (undefined) com a Permission geral, senão as do seu Vínculo. */
  const lojasGerenciadas = async (c: AuthContext): Promise<number[] | undefined> => (pode(c, geral) ? undefined : ((await vinculoDe(c))?.lojas ?? []));
  const gerencia = (lojas: number[] | undefined, codigoLoja: number) => lojas === undefined || lojas.includes(codigoLoja);

  /**
   * Colaboradores que o Usuário pode avaliar, menos ele mesmo: os de uma Filial que ele gerencia.
   * As Filiais são só as confirmadas no Vínculo; quem não tem Filial confirmada só aparece para quem vê todas as Filiais.
   * `null` quando o ERP não responde.
   */
  const elegiveis = async (c: AuthContext, lojas: number[] | undefined): Promise<Elegivel[] | null> => {
    let erp: LinhaColaborador[] = [];
    const client = erpClient();
    if (client) {
      try {
        erp = await client.query<LinhaColaborador>(COLABORADORES_SQL);
      } catch {
        return null;
      }
    }
    const salvos = new Map((await vinculos.list()).filter((v) => v.lojas.length > 0).map((v) => [v.codigoColaborador, v]));
    // Só os ativos no ERP recebem Avaliação.
    const doErp = erp.filter((r) => Boolean(r.ativo)).map((r) => {
      const codigoColaborador = Number(r.codigoColaborador);
      const nome = (r.nome || "").trim();
      const salvo = salvos.get(codigoColaborador);
      return { codigoColaborador, nome, lojas: salvo ? salvo.lojas : [] };
    });
    const noErp = new Set(erp.map((r) => Number(r.codigoColaborador)));
    // Quem tem Vínculo mas não está no ERP só entra sem ERP configurado: com ERP, não está ativo.
    const sumidos = client ? [] : [...salvos.values()].filter((v) => !noErp.has(v.codigoColaborador)).map((v) => ({ codigoColaborador: v.codigoColaborador, nome: "", lojas: v.lojas }));
    const proprio = (await vinculoDe(c))?.codigoColaborador;
    return [...doErp, ...sumidos].filter((e) => e.codigoColaborador !== proprio && (lojas === undefined || e.lojas.some((l) => gerencia(lojas, l))));
  };

  const registrar = (c: AuthContext, action: string, alvo: Avaliacao, lista: TipoAvaliacao[], periodo: PeriodoResumo | undefined, anterior: AtributosAvaliacao["anterior"] = null) => {
    const atributos: AtributosAvaliacao = {
      periodo: periodo?.name ?? alvo.periodoId,
      codigoColaborador: alvo.codigoColaborador,
      nomeColaborador: alvo.nomeColaborador,
      codigoLoja: alvo.codigoLoja,
      tipo: nomeDoTipo(lista, alvo.tipoAvaliacaoId),
      descricao: alvo.descricao,
      valorCentavos: alvo.valorCentavos,
      anterior,
    };
    return audit.record({
      plugin: AVALIACAO_PLUGIN,
      action,
      actor: ator(c),
      target: { type: AVALIACAO_TARGET, id: alvo.id },
      attributes: atributos,
    });
  };

  const periodosOrdenados = async () => (await periods.list()).sort((a, b) => b.startDate.localeCompare(a.startDate));

  // O que a tela precisa para abrir: Closing Periods, Filiais e as abas que a Permission libera.
  routes.get("/avaliacoes/contexto", auth, async (c: AuthContext) => {
    const podeVer = pode(c, individual);
    const gerenciar = podeGerenciar(c);
    if (!podeVer && !gerenciar) return c.json({ error: individual.deniedMessage }, 403);
    const vinculo = await vinculoDe(c);
    const lojasErp = await lojasDoErp(erpClient());
    const lojas = gerenciar ? await lojasGerenciadas(c) : [];
    return c.json({
      podeVer,
      podeGerenciar: gerenciar,
      todasAsLojas: pode(c, geral),
      vinculado: vinculo?.usuarioId != null,
      periodos: await periodosOrdenados(),
      // Os Tipos de Avaliação que recebem lançamento.
      tipos: (await tipos.listar()).filter((t) => !t.excluido).map(({ id, nome }) => ({ id, nome })),
      // Nomes de todas as Filiais, para exibir; `lojasGerenciadas` são as do filtro e do formulário.
      lojas: lojasErp,
      lojasGerenciadas: lojas === undefined ? lojasErp : lojas.map((codigo) => ({ codigo, nome: lojasErp.find((l) => l.codigo === codigo)?.nome ?? "" })),
    });
  });

  routes.get("/avaliacoes/minhas", auth, async (c: AuthContext) => {
    if (!pode(c, individual)) return c.json({ error: individual.deniedMessage }, 403);
    const periodoId = PeriodoId.safeParse(c.req.query("periodoId"));
    if (!periodoId.success) return recusaDeValidacao(c, periodoId.error);
    const vinculo = await vinculoDe(c);
    if (!vinculo?.usuarioId) return c.json([]);
    const lista = await tipos.listar();
    return c.json((await store.listar({ periodoId: periodoId.data, codigoColaborador: vinculo.codigoColaborador, tipoAvaliacaoId: c.req.query("tipoAvaliacaoId") || undefined })).map((a) => publico(a, lista)));
  });

  routes.get("/avaliacoes/colaboradores", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const lojas = await lojasGerenciadas(c);
    const lista = await elegiveis(c, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    const [usuarios, todos] = await Promise.all([users.list(), vinculos.list()]);
    const vinculoPorCodigo = new Map(todos.map((v) => [v.codigoColaborador, v]));
    const usernames = new Map(usuarios.map((u) => [u.id, u.username]));
    return c.json(
      lista
        .map((v) => ({
          codigoColaborador: v.codigoColaborador,
          nome: v.nome || `Colaborador cód. ${v.codigoColaborador}`,
          usuario: usernames.get(vinculoPorCodigo.get(v.codigoColaborador)?.usuarioId ?? "") ?? null,
          lojas: v.lojas.filter((l) => gerencia(lojas, l)),
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome)),
    );
  });

  routes.get("/avaliacoes", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    // `codigoColaborador`: só as de um Colaborador, o atalho (olho) das Metas de Avaliações.
    const consulta = Filtro.safeParse({ periodoId: c.req.query("periodoId"), codigoLoja: c.req.query("codigoLoja") || undefined, codigoColaborador: c.req.query("codigoColaborador") || undefined, tipoAvaliacaoId: c.req.query("tipoAvaliacaoId") || undefined });
    if (!consulta.success) return recusaDeValidacao(c, consulta.error);
    const { periodoId, codigoLoja, codigoColaborador, tipoAvaliacaoId } = consulta.data;
    const lojas = await lojasGerenciadas(c);
    const filtro = codigoLoja === undefined ? lojas : gerencia(lojas, codigoLoja) ? [codigoLoja] : [];
    // Quem lançou só aparece para quem gerencia; o Colaborador avaliado não vê.
    const nomes = new Map((await users.list()).map((u) => [u.id, u.fullname]));
    const lista = await tipos.listar();
    return c.json((await store.listar({ periodoId, lojas: filtro, codigoColaborador, tipoAvaliacaoId })).map((a) => ({ ...publico(a, lista), lancadoPor: nomes.get(a.criadoPor) ?? "" })));
  });

  routes.post("/avaliacoes", auth, async (c: AuthContext) => {
    if (!podeGerenciar(c)) return c.json({ error: porLoja.deniedMessage }, 403);
    const parsed = Nova.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { periodoId, codigoColaborador, codigoLoja, tipoAvaliacaoId, descricao, valor } = parsed.data;

    const lojas = await lojasGerenciadas(c);
    if (!gerencia(lojas, codigoLoja)) return c.json({ error: LOJA_FORA }, 403);
    if ((await vinculoDe(c))?.codigoColaborador === codigoColaborador) return c.json({ error: "Você não pode lançar uma Avaliação para si mesmo." }, 403);
    const lista = await elegiveis(c, lojas);
    if (lista === null) return c.json({ error: ERP_INDISPONIVEL }, 503);
    const colaborador = lista.find((v) => v.codigoColaborador === codigoColaborador);
    // Sem Filial confirmada, quem vê todas as Filiais escolhe a Filial da Avaliação.
    if (!colaborador || (colaborador.lojas.length > 0 && !colaborador.lojas.includes(codigoLoja))) return c.json({ error: "O Colaborador não é da Filial informada." }, 403);

    const cadastro = await tipos.listar();
    if (!cadastro.some((t) => t.id === tipoAvaliacaoId && !t.excluido)) return c.json({ error: TIPO_INVALIDO }, 400);
    const periodo = (await periods.list()).find((p) => p.id === periodoId);
    if (!periodo) return c.json({ error: PERIODO_NAO_ENCONTRADO }, 404);
    if (periodo.status !== "open") return c.json({ error: PERIODO_FECHADO }, 409);
    // O Período pode ter fechado durante as conferências acima: confere de novo logo antes de gravar.
    if (!(await periodoAindaAberto(periods, periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);

    const criada = await store.criar({
      periodoId,
      codigoColaborador,
      nomeColaborador: colaborador.nome || `Colaborador cód. ${codigoColaborador}`,
      codigoLoja,
      tipoAvaliacaoId,
      descricao,
      valorCentavos: centavos(valor),
      criadoPor: c.get("user")?.sub ?? "",
    });
    await registrar(c, AVALIACAO_ACTIONS.criar, criada, cadastro, periodo);
    return c.json(publico(criada, cadastro), 201);
  });

  /** Avaliação de uma Filial que o Usuário gerencia, em Closing Period aberto; senão devolve a resposta de recusa. */
  const gerenciavelEmPeriodoAberto = async (c: AuthContext) => {
    if (!podeGerenciar(c)) return { recusa: c.json({ error: porLoja.deniedMessage }, 403) } as const;
    const avaliacao = await store.get(c.req.param("id") ?? "");
    if (!avaliacao || !gerencia(await lojasGerenciadas(c), avaliacao.codigoLoja)) return { recusa: c.json({ error: NAO_ENCONTRADA }, 404) } as const;
    const periodo = (await periods.list()).find((p) => p.id === avaliacao.periodoId);
    if (!periodo) return { recusa: c.json({ error: PERIODO_NAO_ENCONTRADO }, 404) } as const;
    if (periodo.status !== "open") return { recusa: c.json({ error: PERIODO_FECHADO }, 409) } as const;
    return { avaliacao, periodo } as const;
  };

  routes.put("/avaliacoes/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavelEmPeriodoAberto(c);
    if ("recusa" in alvo) return alvo.recusa;
    const parsed = Edicao.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return recusaDeValidacao(c, parsed.error);
    const { version, tipoAvaliacaoId, descricao, valor } = parsed.data;
    // O Tipo atual vale mesmo excluído do cadastro; trocar, só por um do cadastro.
    const cadastro = await tipos.listar();
    if (tipoAvaliacaoId !== alvo.avaliacao.tipoAvaliacaoId && !cadastro.some((t) => t.id === tipoAvaliacaoId && !t.excluido)) return c.json({ error: TIPO_INVALIDO }, 400);
    if (!(await periodoAindaAberto(periods, alvo.avaliacao.periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);
    const atualizada = await store.atualizar(alvo.avaliacao.id, { tipoAvaliacaoId, descricao, valorCentavos: centavos(valor) }, version);
    if (!atualizada) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, AVALIACAO_ACTIONS.editar, atualizada, cadastro, alvo.periodo, { tipo: nomeDoTipo(cadastro, alvo.avaliacao.tipoAvaliacaoId), descricao: alvo.avaliacao.descricao, valorCentavos: alvo.avaliacao.valorCentavos });
    return c.json(publico(atualizada, cadastro));
  });

  routes.delete("/avaliacoes/:id", auth, async (c: AuthContext) => {
    const alvo = await gerenciavelEmPeriodoAberto(c);
    if ("recusa" in alvo) return alvo.recusa;
    const lida = versaoDaQuery(c);
    if ("recusa" in lida) return lida.recusa;
    if (!(await periodoAindaAberto(periods, alvo.avaliacao.periodoId))) return c.json({ error: PERIODO_FECHADO }, 409);
    if (!(await store.excluir(alvo.avaliacao.id, lida.version))) return c.json(VERSAO_DESATUALIZADA, 409);
    await registrar(c, AVALIACAO_ACTIONS.excluir, alvo.avaliacao, await tipos.listar(), alvo.periodo);
    return c.json({ success: true });
  });
}
