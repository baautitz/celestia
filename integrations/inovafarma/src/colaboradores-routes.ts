import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import type { ModuleContext } from "@platform/core/module";
import { ator, Codigo, CodigoEmTexto, ERP_INDISPONIVEL, recusaDeValidacao, SEM_CONEXAO, versaoDesatualizada, type AuthContext, type ErpQuery } from "./metas-comum.js";
import { INOVAFARMA_PERMISSIONS } from "./permissions.js";
import { LOJAS_SQL, paraLoja, type LinhaLoja, type LojaOpcao } from "./pre-vencidos-comum.js";
import { VINCULO_ACTION, VINCULO_PLUGIN, VINCULO_TARGET, type AuditService } from "./vinculo-audit.js";
import { sugerirUsuarios } from "./sugestao-usuario.js";
import { UsuarioJaVinculadoError, VersaoDesatualizadaError, mesmasLojas, vinculoDesfeito, type VinculoColaborador, type VinculoStore } from "./vinculo-store.js";

/** Forma do serviço `users` do Module `iam`; o Plugin não importa `@platform/server` (ADR 0002). */
export interface UsuarioResumo {
  id: string;
  fullname: string;
  username: string;
  status: string;
}
export interface UsersService {
  list(): Promise<UsuarioResumo[]>;
}

interface ColaboradorErp {
  codigoColaborador: number;
  nome: string;
  ativo: boolean;
  codigoLoja: number;
}

export interface ColaboradoresRoutesDeps {
  routes: ModuleContext["routes"];
  permissions: ModuleContext["permissions"];
  auth: MiddlewareHandler;
  /** A conexão é resolvida a cada requisição: o ERP pode ser configurado com o servidor no ar. */
  erpClient: () => ErpQuery | undefined;
  store: VinculoStore;
  users: UsersService;
  audit: AuditService;
}

// Os dois conflitos pedem reações diferentes da tela, que decide pelo `code`.
const VERSAO_DESATUALIZADA = versaoDesatualizada("O vínculo foi alterado por outra pessoa. A linha foi recarregada.");
const USUARIO_JA_VINCULADO = { error: "Este Usuário já está vinculado a outro Colaborador.", code: "usuario_ja_vinculado" };

const Gravacao = z.object({ usuarioId: z.string().min(1).nullable(), lojas: z.array(Codigo), version: z.number().int().min(0) });
/** O código do Colaborador vem na rota; o resto, no corpo. */
const Requisicao = Gravacao.extend({ codigo: CodigoEmTexto });

// Ativo vem só de Funcionario.Ativo: DataDesligamento está preenchida em poucos inativos.
export const COLABORADORES_SQL = `
  SELECT f.CodigoFuncionario AS codigoColaborador, c.Nome AS nome, f.Ativo AS ativo, c.CodigoEmpresa AS codigoEmpresa
  FROM Funcionario f
  JOIN Cadastro c ON c.CodigoCadastro = f.CodigoCadastro
  WHERE c.Eliminado = 0
    AND f.CodigoFuncionario <> 0 -- 0 é o "CONSUMIDOR" (venda sem vendedor), não uma pessoa
`;

type LinhaErp = { codigoColaborador: number; nome: string | null; ativo: boolean | number | null; codigoEmpresa: number | null };
const toColaborador = (r: LinhaErp): ColaboradorErp => ({
  codigoColaborador: Number(r.codigoColaborador),
  nome: (r.nome || "").trim(),
  ativo: Boolean(r.ativo),
  codigoLoja: Number(r.codigoEmpresa),
});

/** Campos do vínculo em cada linha da tabela; um vínculo desfeito é Pendente, mas mantém a `version`. */
function camposDoVinculo(vinculo: VinculoColaborador | null, usuarios: ReadonlyMap<string, UsuarioResumo>) {
  const usuarioId = vinculo?.usuarioId ?? null;
  return {
    confirmado: vinculo !== null && !vinculoDesfeito(vinculo),
    usuarioId,
    usuario: usuarioId === null ? null : (usuarios.get(usuarioId) ?? null),
    lojas: vinculo?.lojas ?? [],
    version: vinculo?.version ?? 0,
    // Só a listagem calcula sugestões; ao desfazer um vínculo a linha fica vazia até recarregar.
    sugestao: null as { usuarioId: string | null; lojas: number[] } | null,
  };
}

type TipoAviso = "usuario_desativado" | "inativo_no_erp" | "loja_nao_encontrada" | "colaborador_nao_encontrado";
interface Aviso {
  tipo: TipoAviso;
  mensagem: string;
}

/** O que mudou fora da tela desde a gravação do vínculo; o vínculo é mantido e a pessoa decide o que fazer. */
function avisosDoVinculo(vinculo: VinculoColaborador | null, colaborador: ColaboradorErp | undefined, usuarios: ReadonlyMap<string, UsuarioResumo>, lojas: LojaOpcao[]): Aviso[] {
  if (!vinculo || vinculoDesfeito(vinculo)) return [];
  const avisos: Aviso[] = [];
  if (!colaborador) avisos.push({ tipo: "colaborador_nao_encontrado", mensagem: "Não encontrado no ERP" });
  else if (!colaborador.ativo) avisos.push({ tipo: "inativo_no_erp", mensagem: "Inativo no ERP" });
  const usuario = vinculo.usuarioId === null ? undefined : usuarios.get(vinculo.usuarioId);
  if (usuario && usuario.status !== "active") avisos.push({ tipo: "usuario_desativado", mensagem: "Usuário desativado" });
  for (const codigo of vinculo.lojas) {
    if (!lojas.some((l) => l.codigo === codigo)) avisos.push({ tipo: "loja_nao_encontrada", mensagem: `Filial não encontrada (cód. ${codigo})` });
  }
  return avisos;
}

/** Rotas de Colaboradores: listagem com o vínculo de cada um e gravação do vínculo por linha. */
export function registerColaboradoresRoutes({ routes, permissions, auth, erpClient, store, users, audit }: ColaboradoresRoutesDeps): void {
  // Colaboradores ativos sem vínculo confirmado: o número do badge no menu.
  routes.get("/colaboradores/pendentes", auth, async (c: AuthContext) => {
    const colaboradoresView = INOVAFARMA_PERMISSIONS.ref("colaboradores:view");
    if (!permissions.has(c.get("user")?.permissions, colaboradoresView.key)) {
      return c.json({ error: colaboradoresView.deniedMessage }, 403);
    }
    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    let colaboradores: ColaboradorErp[];
    try {
      colaboradores = (await client.query<LinhaErp>(COLABORADORES_SQL)).map(toColaborador);
    } catch {
      return c.json({ error: ERP_INDISPONIVEL }, 503);
    }
    const confirmados = new Set((await store.list()).filter((v) => !vinculoDesfeito(v)).map((v) => v.codigoColaborador));
    return c.json({ total: colaboradores.filter((col) => col.ativo && !confirmados.has(col.codigoColaborador)).length });
  });

  routes.get("/colaboradores", auth, async (c: AuthContext) => {
    const colaboradoresView = INOVAFARMA_PERMISSIONS.ref("colaboradores:view");
    if (!permissions.has(c.get("user")?.permissions, colaboradoresView.key)) {
      return c.json({ error: colaboradoresView.deniedMessage }, 403);
    }

    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);

    let colaboradores: ColaboradorErp[];
    let lojas: LojaOpcao[];
    try {
      const [linhas, linhasLojas] = await Promise.all([client.query<LinhaErp>(`${COLABORADORES_SQL} ORDER BY c.Nome`), client.query<LinhaLoja>(LOJAS_SQL)]);
      colaboradores = linhas.map(toColaborador);
      lojas = linhasLojas.map(paraLoja);
    } catch {
      return c.json({ error: ERP_INDISPONIVEL }, 503);
    }

    const [vinculos, listaUsuarios] = await Promise.all([store.list(), users.list()]);
    const usuarios = new Map(listaUsuarios.map((u) => [u.id, u]));
    const porCodigo = new Map(vinculos.map((v) => [v.codigoColaborador, v]));
    const estaConfirmado = (codigo: number) => {
      const vinculo = porCodigo.get(codigo);
      return vinculo !== undefined && !vinculoDesfeito(vinculo);
    };
    const noErp = new Set(colaboradores.map((col) => col.codigoColaborador));
    const vinculados = new Set(vinculos.map((v) => v.usuarioId));
    // Só os ativos disputam a sugestão: um ex-funcionário homônimo não pode tirá-la de quem está ativo.
    const pendentes = colaboradores.filter((col) => col.ativo && !estaConfirmado(col.codigoColaborador));
    const usuarioSugerido = sugerirUsuarios(pendentes, listaUsuarios.filter((u) => u.status === "active" && !vinculados.has(u.id)));
    const linhasDoErp = colaboradores.map((col) => {
      const { codigoLoja, ...dados } = col;
      const vinculo = porCodigo.get(col.codigoColaborador) ?? null;
      const sugestao = estaConfirmado(col.codigoColaborador)
        ? null
        : { usuarioId: usuarioSugerido.get(col.codigoColaborador) ?? null, lojas: lojas.some((l) => l.codigo === codigoLoja) ? [codigoLoja] : [] };
      return { ...dados, ...camposDoVinculo(vinculo, usuarios), sugestao, avisos: avisosDoVinculo(vinculo, col, usuarios, lojas) };
    });
    // O ERP não informa mais o nome de quem sumiu, e o vínculo não o guarda.
    const sumidos = vinculos
      .filter((v) => !noErp.has(v.codigoColaborador) && !vinculoDesfeito(v))
      .map((v) => ({
        codigoColaborador: v.codigoColaborador,
        nome: `Colaborador ${v.codigoColaborador}`,
        ativo: false,
        ...camposDoVinculo(v, usuarios),
        avisos: avisosDoVinculo(v, undefined, usuarios, lojas),
      }));
    // Ordem fixada no servidor: a linha não salta na tela ao ser confirmada.
    const todas = [...linhasDoErp, ...sumidos].sort((a, b) => Number(a.confirmado) - Number(b.confirmado));
    const permissoes = c.get("user")?.permissions;
    return c.json({
      colaboradores: todas,
      // A criação usa as rotas do IAM, que exigem as duas Permissions.
      podeCriarUsuario: permissions.has(permissoes, "system:users:create") && permissions.has(permissoes, "system:roles:read"),
      usuarios: listaUsuarios
        .filter((u) => u.status === "active")
        .map(({ id, fullname, username }) => ({ id, fullname, username }))
        .sort((a, b) => a.fullname.localeCompare(b.fullname, "pt-BR")),
      lojas,
    });
  });

  routes.put("/colaboradores/:codigo/vinculo", auth, async (c: AuthContext) => {
    const update = INOVAFARMA_PERMISSIONS.ref("colaboradores:update");
    const user = c.get("user");
    if (!permissions.has(user?.permissions, update.key)) return c.json({ error: update.deniedMessage }, 403);

    const corpo = await c.req.json().catch(() => null);
    const requisicao = Requisicao.safeParse({ ...(typeof corpo === "object" ? corpo : null), codigo: c.req.param("codigo") });
    if (!requisicao.success) return recusaDeValidacao(c, requisicao.error);
    const { codigo: codigoColaborador, usuarioId, version } = requisicao.data;
    const lojas = [...new Set(requisicao.data.lojas)].sort((a, b) => a - b);
    const vazio = usuarioId === null && lojas.length === 0;

    const client = erpClient();
    if (!client) return c.json({ error: SEM_CONEXAO }, 503);
    let colaborador: ColaboradorErp | undefined;
    let lojasErp: LojaOpcao[];
    try {
      const [rows, linhasLojas] = await Promise.all([
        client.query<LinhaErp>(`${COLABORADORES_SQL} AND f.CodigoFuncionario = @codigo`, { codigo: codigoColaborador }),
        client.query<LinhaLoja>(LOJAS_SQL),
      ]);
      colaborador = rows[0] && toColaborador(rows[0]);
      lojasErp = linhasLojas.map(paraLoja);
    } catch {
      return c.json({ error: ERP_INDISPONIVEL }, 503);
    }

    const atual = await store.get(codigoColaborador);
    // Sem o Colaborador no ERP só se pode desfazer um vínculo já gravado, para liberar o Usuário.
    if (!colaborador && (!atual || vinculoDesfeito(atual) || !vazio)) return c.json({ error: "Colaborador não encontrado no ERP." }, 404);
    if ((atual?.version ?? 0) !== version) return c.json(VERSAO_DESATUALIZADA, 409);

    const listaUsuarios = await users.list();
    const usuarios = new Map(listaUsuarios.map((u) => [u.id, u]));
    const responder = (vinculo: VinculoColaborador | null) => c.json({ codigoColaborador, ...camposDoVinculo(vinculo, usuarios), avisos: avisosDoVinculo(vinculo, colaborador, usuarios, lojasErp) });

    // Sem mudança não é alteração: nada a gravar nem a auditar.
    const lojasAnteriores = atual?.lojas ?? [];
    if ((atual?.usuarioId ?? null) === usuarioId && mesmasLojas(lojas, lojasAnteriores)) return responder(atual);

    // Um Usuário já gravado pode ter sido desativado e continua aceito; só um novo precisa estar ativo.
    const novo = usuarioId === null ? undefined : usuarios.get(usuarioId);
    if (usuarioId !== null && usuarioId !== atual?.usuarioId && novo?.status !== "active") return c.json({ error: "Usuário não encontrado ou inativo." }, 400);

    // Uma Filial já gravada pode ter saído do ERP e continua aceita; só uma nova precisa existir lá.
    const lojaValida = (codigo: number) => lojasAnteriores.includes(codigo) || lojasErp.some((l) => l.codigo === codigo);
    if (!lojas.every(lojaValida)) return c.json({ error: "Filial não encontrada no ERP." }, 400);

    let gravado: VinculoColaborador;
    try {
      if (vazio) gravado = await store.desfazer(codigoColaborador, version, user?.sub ?? "");
      else gravado = await store.gravar({ codigoColaborador, usuarioId, lojas, atualizadoPor: user?.sub ?? "" }, version);
    } catch (err: unknown) {
      if (err instanceof VersaoDesatualizadaError) return c.json(VERSAO_DESATUALIZADA, 409);
      if (err instanceof UsuarioJaVinculadoError) return c.json(USUARIO_JA_VINCULADO, 409);
      throw err;
    }

    const auditado = (id: string | null | undefined) => (id ? { id, fullname: usuarios.get(id)?.fullname ?? null } : null);
    const lojasAuditadas = (codigos: number[]) => codigos.map((codigo) => ({ codigo, nome: lojasErp.find((l) => l.codigo === codigo)?.nome ?? null }));
    await audit.record({
      plugin: VINCULO_PLUGIN,
      action: VINCULO_ACTION,
      actor: ator(c),
      target: { type: VINCULO_TARGET, id: String(codigoColaborador) },
      attributes: {
        codigoColaborador,
        nomeColaborador: colaborador?.nome ?? null,
        anterior: { usuario: auditado(atual?.usuarioId), lojas: lojasAuditadas(lojasAnteriores) },
        novo: { usuario: auditado(usuarioId), lojas: lojasAuditadas(lojas) },
      },
    });
    return responder(gravado);
  });
}
