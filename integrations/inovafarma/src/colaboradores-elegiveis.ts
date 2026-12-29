import type { ErpQuery, AuthContext } from "./metas-comum.js";
import { COLABORADORES_SQL, type UsersService } from "./colaboradores-routes.js";
import { vinculoDoUsuario } from "./metas-comum.js";
import type { VinculoStore } from "./vinculo-store.js";

interface LinhaColaborador {
  codigoColaborador: number;
  nome: string | null;
  ativo: boolean | number;
}

export interface Elegivel {
  codigoColaborador: number;
  nome: string;
  lojas: number[];
}

export const gerenciaLoja = (lojas: number[] | undefined, codigoLoja: number): boolean =>
  lojas === undefined || lojas.includes(codigoLoja);

export async function lojasGerenciadasDoUsuario(
  c: AuthContext,
  vinculos: VinculoStore,
  todasAsLojas: boolean,
): Promise<number[] | undefined> {
  if (todasAsLojas) return undefined;
  const sub = c.get("user")?.sub;
  return sub ? ((await vinculoDoUsuario(vinculos, sub))?.lojas ?? []) : [];
}

/**
 * Colaboradores ativos elegíveis para lançamento nas Filiais gerenciadas, excluindo o próprio Usuário.
 * Devolve `null` quando o ERP não responde.
 */
export async function colaboradoresElegiveis(
  c: AuthContext,
  deps: { erpClient: () => ErpQuery | undefined; vinculos: VinculoStore },
  lojas: number[] | undefined,
): Promise<Elegivel[] | null> {
  let erp: LinhaColaborador[] = [];
  const client = deps.erpClient();
  if (client) {
    try {
      erp = await client.query<LinhaColaborador>(COLABORADORES_SQL);
    } catch {
      return null;
    }
  }
  const salvos = new Map((await deps.vinculos.list()).filter((v) => v.lojas.length > 0).map((v) => [v.codigoColaborador, v]));
  const doErp = erp
    .filter((r) => Boolean(r.ativo))
    .map((r) => {
      const codigoColaborador = Number(r.codigoColaborador);
      const nome = (r.nome || "").trim();
      const salvo = salvos.get(codigoColaborador);
      return { codigoColaborador, nome, lojas: salvo ? salvo.lojas : [] };
    });
  const noErp = new Set(erp.map((r) => Number(r.codigoColaborador)));
  const sumidos = client
    ? []
    : [...salvos.values()].filter((v) => !noErp.has(v.codigoColaborador)).map((v) => ({ codigoColaborador: v.codigoColaborador, nome: "", lojas: v.lojas }));
  const sub = c.get("user")?.sub;
  const proprio = sub ? (await vinculoDoUsuario(deps.vinculos, sub))?.codigoColaborador : undefined;
  return [...doErp, ...sumidos].filter(
    (e) => e.codigoColaborador !== proprio && (lojas === undefined || e.lojas.some((l) => gerenciaLoja(lojas, l))),
  );
}

export async function formatarColaboradoresElegiveis(
  lista: Elegivel[],
  lojas: number[] | undefined,
  deps: { users: UsersService; vinculos: VinculoStore },
) {
  const [usuarios, todos] = await Promise.all([deps.users.list(), deps.vinculos.list()]);
  const vinculoPorCodigo = new Map(todos.map((v) => [v.codigoColaborador, v]));
  const usernames = new Map(usuarios.map((u) => [u.id, u.username]));
  return lista
    .map((v) => ({
      codigoColaborador: v.codigoColaborador,
      nome: v.nome || `Colaborador cód. ${v.codigoColaborador}`,
      usuario: usernames.get(vinculoPorCodigo.get(v.codigoColaborador)?.usuarioId ?? "") ?? null,
      lojas: v.lojas.filter((l) => gerenciaLoja(lojas, l)),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
}
