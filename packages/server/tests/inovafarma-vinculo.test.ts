import { describe, expect, it } from "vitest";
import type { User } from "@platform/shared";
import { TestUserStore } from "./helpers/fixtures.js";
import { createPlatform } from "../src/index.js";
import { PasswordService } from "../src/iam/password-service.js";
import type { ErpClient } from "../src/erp/erp-client.js";
import { defined } from "./helpers/defined.js";

const VIEW = "inovafarma:colaboradores:view";
const UPDATE = "inovafarma:colaboradores:update";
const COLABORADORES = [
  { codigoColaborador: 7, nome: "ANA SOUZA", ativo: true },
  { codigoColaborador: 9, nome: "BRUNO LIMA", ativo: false },
];

const LOJAS = [
  { codigoEmpresa: 1, nome: " Centro " },
  { codigoEmpresa: 2, nome: "Bairro" },
  { codigoEmpresa: 3, nome: "Shopping" },
];

const erp: ErpClient = {
  query: async <TRow>(sql: string, params?: Record<string, unknown>) =>
    sql.includes("Config") ? (LOJAS as TRow[]) : (params?.codigo === undefined ? COLABORADORES : COLABORADORES.filter((c) => c.codigoColaborador === params.codigo)) as TRow[],
};

const passwordHash = PasswordService.hash("Senha@123");
const usuario = (id: string, fullname: string, status: User["status"], roleId = "r"): User => ({
  id,
  username: id,
  fullname,
  passwordHash,
  roleId,
  status,
  createdAt: new Date().toISOString(),
});

async function boot(permissions: string[] = [VIEW, UPDATE], erpClients: Record<string, ErpClient> = { inovafarma: erp }, extras: User[] = []) {
  const userStore = new TestUserStore({
    roles: [{ id: "r", name: "R", permissions }, { id: "audit", name: "Auditoria", permissions: ["system:audit:read"] }],
    users: [
      usuario("autor", "Autor Teste", "active"),
      usuario("auditor", "Auditor", "active", "audit"),
      usuario("ana", "Ana Souza", "active"),
      usuario("bia", "Bia Lima", "active"),
      usuario("caio", "Caio Inativo", "inactive"),
      ...extras,
    ],
  });
  const platform = createPlatform({ userStore, erpClients });
  await platform.start();
  const login = async (username: string) => {
    const res = await platform.app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "Senha@123" }),
    });
    const { accessToken } = (await res.json()) as { accessToken: string };
    return { authorization: `Bearer ${accessToken}` };
  };
  const headers = await login("autor");
  const salvar = (codigo: number | string, body: unknown) =>
    platform.app.request(`/api/m/inovafarma/colaboradores/${codigo}/vinculo`, {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const listar = async () => {
    const res = await platform.app.request("/api/m/inovafarma/colaboradores", { headers });
    expect(res.status).toBe(200);
    return (await res.json()) as {
      colaboradores: { codigoColaborador: number; confirmado: boolean; usuarioId: string | null; lojas: number[]; version: number; usuario: Record<string, unknown> | null; avisos: { tipo: string; mensagem: string }[]; nome: string; ativo: boolean; sugestao: { usuarioId: string | null; lojas: number[] } | null }[];
      usuarios: Record<string, unknown>[];
      podeCriarUsuario: boolean;
      lojas: unknown[];
    };
  };
  const auditoria = async () => {
    const res = await platform.app.request("/api/audit?plugin=inovafarma", { headers: await login("auditor") });
    expect(res.status).toBe(200);
    return (await res.json()) as { action: string; actorId: string; targetType: string; targetId: string; attributes: unknown; summary: string }[];
  };
  return { platform, userStore, headers, salvar, listar, auditoria };
}

describe("Vínculo do Colaborador com Usuário", () => {
  it("o Plugin depende de iam e audit", async () => {
    const { platform } = await boot();
    expect(platform.modules.find((m) => m.id === "inovafarma")?.dependsOn).toEqual(["iam", "audit", "closing_period"]);
  });

  it("lista Pendente sem vínculo e oferece só Usuários ativos, sem dados além dos expostos pelo iam", async () => {
    const { listar } = await boot();
    const { colaboradores, usuarios } = await listar();
    expect(colaboradores[0]).toEqual({ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, confirmado: false, usuarioId: null, usuario: null, lojas: [], version: 0, avisos: [], sugestao: { usuarioId: "ana", lojas: [] } });
    expect(usuarios.map((u) => u.id)).toEqual(expect.arrayContaining(["ana", "bia"]));
    expect(usuarios.map((u) => u.id)).not.toContain("caio");
    expect(Object.keys(defined(usuarios[0], "the first user")).sort()).toEqual(["fullname", "id", "username"]);
  });

  it("grava o vínculo, passa a Confirmado e altera com a nova version", async () => {
    const { salvar, listar } = await boot();
    const criado = await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    expect(criado.status).toBe(200);
    expect(await criado.json()).toMatchObject({ codigoColaborador: 7, confirmado: true, usuarioId: "ana", version: 1 });
    expect((await listar()).colaboradores.find((c) => c.codigoColaborador === 7)).toMatchObject({
      confirmado: true,
      usuario: { id: "ana", fullname: "Ana Souza", username: "ana", status: "active" },
    });

    const alterado = await salvar(7, { usuarioId: "bia", lojas: [], version: 1 });
    expect(await alterado.json()).toMatchObject({ usuarioId: "bia", version: 2 });
  });

  it("limpar o Usuário desfaz o vínculo, devolve a Pendente e libera o Usuário", async () => {
    const { salvar, listar } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    const limpo = await salvar(7, { usuarioId: null, lojas: [], version: 1 });
    expect(limpo.status).toBe(200);
    expect((await listar()).colaboradores[0]).toMatchObject({ confirmado: false, usuarioId: null, version: 2 });
    expect((await salvar(9, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(200);
  });

  it("a version sobrevive ao desfazer: quem ficou para trás recebe 409 depois de outro recriar o vínculo", async () => {
    const { salvar } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    await salvar(7, { usuarioId: null, lojas: [], version: 1 });
    expect((await salvar(7, { usuarioId: "bia", lojas: [], version: 2 })).status).toBe(200);
    expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 1 })).status).toBe(409);
    expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(409);
  });

  it("um vínculo desfeito volta a receber sugestões, e confirmá-lo usa a version listada", async () => {
    const { salvar, listar, auditoria } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    await salvar(7, { usuarioId: null, lojas: [], version: 1 });
    const pendente = defined((await listar()).colaboradores.find((c) => c.codigoColaborador === 7), "the Colaborador 7");
    expect(pendente).toMatchObject({ confirmado: false, version: 2, avisos: [], sugestao: { usuarioId: "ana", lojas: [] } });

    expect(await (await salvar(7, { usuarioId: "ana", lojas: [], version: pendente.version })).json()).toMatchObject({ confirmado: true, version: 3 });
    expect((await auditoria()).map((e) => e.summary)).toContain('Vinculou o Colaborador "ANA SOUZA" (cód. 7) ao Usuário "Ana Souza".');
  });

  it("desfazer de novo um vínculo já desfeito não é alteração", async () => {
    const { salvar, auditoria } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    await salvar(7, { usuarioId: null, lojas: [], version: 1 });
    expect(await (await salvar(7, { usuarioId: null, lojas: [], version: 2 })).json()).toMatchObject({ confirmado: false, version: 2 });
    expect(await auditoria()).toHaveLength(2);
  });

  it("nega a gravação sem a Permission, com deniedMessage em PT-BR", async () => {
    const { salvar } = await boot([VIEW]);
    const res = await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Acesso negado: o usuário não possui permissão para alterar os vínculos dos Colaboradores do InovaFarma." });
  });

  it("recusa com 409 o Usuário já vinculado a outro Colaborador", async () => {
    const { salvar } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    const res = await salvar(9, { usuarioId: "ana", lojas: [], version: 0 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Este Usuário já está vinculado a outro Colaborador.", code: "usuario_ja_vinculado" });
  });

  it("recusa com 409 a version desatualizada, com mensagem distinta", async () => {
    const { salvar } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    const res = await salvar(7, { usuarioId: "bia", lojas: [], version: 0 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "O vínculo foi alterado por outra pessoa. A linha foi recarregada.", code: "versao_desatualizada" });
  });

  it("recusa com o corpo de validação da plataforma o corpo inválido e o código que não é inteiro positivo, juntando os dois", async () => {
    const { salvar } = await boot();
    const semVersion = await salvar(7, { usuarioId: "ana", lojas: [] });
    expect(semVersion.status).toBe(400);
    const campos = async (res: Response) => ((await res.json()) as { error: { issues: { path: (string | number)[] }[] } }).error.issues.map((i) => i.path);
    expect(await campos(semVersion)).toEqual([["version"]]);
    const codigoRuim = await salvar("1.5", { usuarioId: "ana", lojas: [0], version: 0 });
    expect(codigoRuim.status).toBe(400);
    expect(await campos(codigoRuim)).toEqual([["lojas", 0], ["codigo"]]);
  });

  it("recusa Usuário inexistente ou inativo e Colaborador fora do ERP", async () => {
    const { salvar } = await boot();
    expect((await salvar(7, { usuarioId: "caio", lojas: [], version: 0 })).status).toBe(400);
    expect((await salvar(7, { usuarioId: "nao-existe", lojas: [], version: 0 })).status).toBe(400);
    expect((await salvar(7, { usuarioId: "ana", lojas: [] })).status).toBe(400);
    expect((await salvar("abc", { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(400);
    expect((await salvar(123, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(404);
  });

  it("responde 503 sem conexão com o ERP", async () => {
    const { salvar } = await boot([VIEW, UPDATE], {});
    expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(503);
  });

  it("grava no Audit Log cada alteração, com valores anteriores, novos e resumo", async () => {
    const { salvar, auditoria } = await boot();
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    await salvar(7, { usuarioId: "bia", lojas: [], version: 1 });
    await salvar(7, { usuarioId: "bia", lojas: [], version: 2 }); // sem mudança: não é alteração
    await salvar(7, { usuarioId: null, lojas: [], version: 2 });

    const entradas = await auditoria();
    expect(entradas.map((e) => e.summary).sort()).toEqual([
      'Alterou o Usuário do Colaborador "ANA SOUZA" (cód. 7) de "Ana Souza" para "Bia Lima".',
      'Desfez o vínculo do Colaborador "ANA SOUZA" (cód. 7) com o Usuário "Bia Lima".',
      'Vinculou o Colaborador "ANA SOUZA" (cód. 7) ao Usuário "Ana Souza".',
    ]);
    const alteracao = entradas.find((e) => e.summary.startsWith("Alterou"));
    expect(alteracao).toMatchObject({
      action: "vinculo_update",
      actorId: "autor",
      targetType: "colaborador",
      targetId: "7",
      attributes: {
        codigoColaborador: 7,
        nomeColaborador: "ANA SOUZA",
        anterior: { usuario: { id: "ana", fullname: "Ana Souza" } },
        novo: { usuario: { id: "bia", fullname: "Bia Lima" } },
      },
    });
  });

  describe("Filiais", () => {
    it("oferece as Filiais do ERP e devolve as gravadas na listagem", async () => {
      const { salvar, listar } = await boot();
      const res = await salvar(7, { usuarioId: "ana", lojas: [2, 1], version: 0 });
      expect(await res.json()).toMatchObject({ confirmado: true, usuarioId: "ana", lojas: [1, 2], version: 1 });
      const lista = await listar();
      expect(lista.lojas).toEqual([
        { codigo: 1, nome: "Centro" },
        { codigo: 2, nome: "Bairro" },
        { codigo: 3, nome: "Shopping" },
      ]);
      expect(lista.colaboradores.find((c) => c.codigoColaborador === 7)).toMatchObject({ lojas: [1, 2] });
    });

    it("grava só as Filiais, sem Usuário, e o Usuário continua livre", async () => {
      const { salvar, listar } = await boot();
      const res = await salvar(7, { usuarioId: null, lojas: [3], version: 0 });
      expect(res.status).toBe(200);
      expect((await listar()).colaboradores.find((c) => c.codigoColaborador === 7)).toMatchObject({ confirmado: true, usuarioId: null, usuario: null, lojas: [3], version: 1 });
      expect((await salvar(9, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(200);
    });

    it("Usuário e Filiais são independentes: limpar um mantém o outro", async () => {
      const { salvar } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [1], version: 0 });
      expect(await (await salvar(7, { usuarioId: null, lojas: [1], version: 1 })).json()).toMatchObject({ confirmado: true, usuarioId: null, lojas: [1], version: 2 });
      expect(await (await salvar(7, { usuarioId: "bia", lojas: [], version: 2 })).json()).toMatchObject({ confirmado: true, usuarioId: "bia", lojas: [], version: 3 });
    });

    it("limpar Usuário e Filiais desfaz o vínculo e devolve a Pendente", async () => {
      const { salvar, listar } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [1, 2], version: 0 });
      expect(await (await salvar(7, { usuarioId: null, lojas: [], version: 1 })).json()).toMatchObject({ confirmado: false, usuarioId: null, lojas: [], version: 2 });
      expect((await listar()).colaboradores[0]).toMatchObject({ confirmado: false, lojas: [], version: 2 });
    });

    it("sem vínculo gravado, Usuário e Filiais vazios não criam vínculo", async () => {
      const { salvar, auditoria } = await boot();
      expect(await (await salvar(7, { usuarioId: null, lojas: [], version: 0 })).json()).toMatchObject({ confirmado: false, version: 0 });
      expect(await auditoria()).toEqual([]);
    });

    it("recusa Filial fora do ERP e corpo sem Filiais, mas mantém uma Filial já gravada que saiu do ERP", async () => {
      const { salvar } = await boot();
      expect((await salvar(7, { usuarioId: "ana", lojas: [99], version: 0 })).status).toBe(400);
      expect((await salvar(7, { usuarioId: "ana", version: 0 })).status).toBe(400);

      const saiu = defined(LOJAS[2], "LOJAS[2]");
      try {
        await salvar(7, { usuarioId: "ana", lojas: [saiu.codigoEmpresa], version: 0 });
        LOJAS.pop();
        const res = await salvar(7, { usuarioId: "bia", lojas: [saiu.codigoEmpresa, 1], version: 1 });
        expect(await res.json()).toMatchObject({ usuarioId: "bia", lojas: [1, 3], version: 2 });
      } finally {
        LOJAS.push(saiu);
      }
    });

    it("responde 503 quando as Filiais não podem ser lidas do ERP, sem esconder a falha", async () => {
      const semLojas: ErpClient = {
        query: async <TRow>(sql: string) => {
          if (sql.includes("Config")) throw new Error("fora do ar");
          return COLABORADORES as TRow[];
        },
      };
      const { salvar } = await boot([VIEW, UPDATE], { inovafarma: semLojas });
      expect((await salvar(7, { usuarioId: "ana", lojas: [1], version: 0 })).status).toBe(503);
    });

    it("registra no Audit Log as Filiais anteriores e novas, com nome e resumo", async () => {
      const { salvar, auditoria } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [1], version: 0 });
      await salvar(7, { usuarioId: "ana", lojas: [2, 3], version: 1 });
      await salvar(7, { usuarioId: "ana", lojas: [3, 2], version: 2 }); // mesma escolha: não é alteração
      await salvar(7, { usuarioId: null, lojas: [], version: 2 });

      const entradas = await auditoria();
      expect(entradas).toHaveLength(3);
      const alteracao = entradas.find((e) => e.summary.startsWith("Alterou"));
      expect(alteracao?.summary).toBe('Alterou as Filiais do Colaborador "ANA SOUZA" (cód. 7) de "Centro" para "Bairro", "Shopping".');
      expect(alteracao?.attributes).toMatchObject({
        anterior: { usuario: { id: "ana" }, lojas: [{ codigo: 1, nome: "Centro" }] },
        novo: { usuario: { id: "ana" }, lojas: [{ codigo: 2, nome: "Bairro" }, { codigo: 3, nome: "Shopping" }] },
      });
      expect(entradas.map((e) => e.summary)).toEqual(
        expect.arrayContaining([
          'Vinculou o Colaborador "ANA SOUZA" (cód. 7) ao Usuário "Ana Souza" e às Filiais "Centro".',
          'Desfez o vínculo do Colaborador "ANA SOUZA" (cód. 7) com o Usuário "Ana Souza" e as Filiais "Bairro", "Shopping".',
        ]),
      );
    });

    it("no resumo, alterar Usuário e Filiais juntos cita os dois", async () => {
      const { salvar, auditoria } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [1], version: 0 });
      await salvar(7, { usuarioId: "bia", lojas: [], version: 1 });
      expect((await auditoria()).map((e) => e.summary)).toContain(
        'Alterou o Usuário do Colaborador "ANA SOUZA" (cód. 7) de "Ana Souza" para "Bia Lima" e as Filiais de "Centro" para nenhuma.',
      );
    });
  });

  describe("Avisos de vínculos desatualizados", () => {
    const linha = (lista: Awaited<ReturnType<Awaited<ReturnType<typeof boot>>["listar"]>>, codigo: number) => lista.colaboradores.find((c) => c.codigoColaborador === codigo);

    it("avisa Usuário desativado e mantém o vínculo", async () => {
      const { salvar, listar, userStore } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
      await userStore.updateUser("ana", { status: "inactive" });
      expect(linha(await listar(), 7)).toMatchObject({
        confirmado: true,
        usuarioId: "ana",
        avisos: [{ tipo: "usuario_desativado", mensagem: "Usuário desativado" }],
      });
    });

    it("um Usuário desativado que não mudou não impede salvar só as Filiais", async () => {
      const { salvar, userStore } = await boot();
      await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
      await userStore.updateUser("ana", { status: "inactive" });
      const res = await salvar(7, { usuarioId: "ana", lojas: [1], version: 1 });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ usuarioId: "ana", lojas: [1], version: 2 });
    });

    it("um Usuário desativado continua recusado em outro Colaborador", async () => {
      const { salvar } = await boot();
      expect((await salvar(9, { usuarioId: "caio", lojas: [], version: 0 })).status).toBe(400);
    });

    it("avisa Colaborador inativo só quando tem vínculo", async () => {
      const { salvar, listar } = await boot();
      expect(linha(await listar(), 9)?.avisos).toEqual([]);
      await salvar(9, { usuarioId: "ana", lojas: [], version: 0 });
      expect(linha(await listar(), 9)?.avisos).toEqual([{ tipo: "inativo_no_erp", mensagem: "Inativo no ERP" }]);
    });

    it("avisa cada Filial vinculada que saiu do ERP", async () => {
      const { salvar, listar } = await boot();
      const saiu = defined(LOJAS[2], "LOJAS[2]");
      await salvar(7, { usuarioId: null, lojas: [1, saiu.codigoEmpresa], version: 0 });
      LOJAS.pop();
      try {
        expect(linha(await listar(), 7)?.avisos).toEqual([{ tipo: "loja_nao_encontrada", mensagem: "Filial não encontrada (cód. 3)" }]);
      } finally {
        LOJAS.push(saiu);
      }
    });

    it("Colaborador vinculado que sumiu do ERP vira linha com aviso, e desfazer libera o Usuário", async () => {
      const { salvar, listar } = await boot();
      const sumiu = defined(COLABORADORES[1], "COLABORADORES[1]");
      await salvar(9, { usuarioId: "ana", lojas: [], version: 0 });
      COLABORADORES.pop();
      try {
        const orfao = linha(await listar(), 9);
        expect(orfao).toMatchObject({ confirmado: true, usuarioId: "ana", ativo: false, avisos: [{ tipo: "colaborador_nao_encontrado", mensagem: "Não encontrado no ERP" }] });
        expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(409);

        const desfeito = await salvar(9, { usuarioId: null, lojas: [], version: 1 });
        expect(await desfeito.json()).toMatchObject({ confirmado: false, avisos: [] });
        expect(linha(await listar(), 9)).toBeUndefined();
        expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(200);
      } finally {
        COLABORADORES.push(sumiu);
      }
    });

    it("um vínculo desfeito de quem sumiu do ERP não vira linha nem aceita nova gravação", async () => {
      const { salvar, listar } = await boot();
      const sumiu = defined(COLABORADORES[1], "COLABORADORES[1]");
      await salvar(9, { usuarioId: "ana", lojas: [], version: 0 });
      await salvar(9, { usuarioId: null, lojas: [], version: 1 });
      COLABORADORES.pop();
      try {
        expect(linha(await listar(), 9)).toBeUndefined();
        expect((await salvar(9, { usuarioId: null, lojas: [], version: 2 })).status).toBe(404);
      } finally {
        COLABORADORES.push(sumiu);
      }
    });

    it("a gravação devolve os avisos atualizados da linha", async () => {
      const { salvar } = await boot();
      const res = await salvar(9, { usuarioId: "ana", lojas: [], version: 0 });
      expect(await res.json()).toMatchObject({ avisos: [{ tipo: "inativo_no_erp" }] });
    });
  });
});

describe("Sugestões do Vínculo do Colaborador", () => {
  const erpCom = (colaboradores: Record<string, unknown>[]): Record<string, ErpClient> => ({
    inovafarma: {
      query: async <TRow>(sql: string, params?: Record<string, unknown>) =>
        (sql.includes("Config") ? LOJAS : params?.codigo === undefined ? colaboradores : colaboradores.filter((c) => c.codigoColaborador === params.codigo)) as TRow[],
    },
  });
  const colaborador = (codigoColaborador: number, nome: string, codigoEmpresa: number | null = null) => ({ codigoColaborador, nome, ativo: true, codigoEmpresa });
  const sugestaoDe = async (nome: string, extras: User[] = []) => {
    const { listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, nome)]), extras);
    return defined(defined((await listar()).colaboradores[0], "the first Colaborador").sugestao, "the suggestion").usuarioId;
  };

  it("sugere a Filial de Cadastro.CodigoEmpresa", async () => {
    const { listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "SEM PAR", 2)]));
    expect(defined((await listar()).colaboradores[0], "the first Colaborador").sugestao).toEqual({ usuarioId: null, lojas: [2] });
  });

  it("não sugere uma Filial que não existe entre as do ERP", async () => {
    const { listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "SEM PAR", 99)]));
    expect(defined((await listar()).colaboradores[0], "the first Colaborador").sugestao).toEqual({ usuarioId: null, lojas: [] });
  });

  it("ignora acentos e maiúsculas ao comparar os nomes", async () => {
    expect(await sugestaoDe("JOSÉ ANTÔNIO", [usuario("jose", "Jose Antonio", "active")])).toBe("jose");
    expect(await sugestaoDe("JOSE ANTONIO", [usuario("jose", "josé antônio", "active")])).toBe("jose");
  });

  it("aceita um nome contido no outro, com o mesmo primeiro nome", async () => {
    expect(await sugestaoDe("MARIA DE FATIMA COSTA", [usuario("maria", "Maria Costa", "active")])).toBe("maria");
  });

  it("não sugere por um único nome em comum nem com primeiro nome diferente", async () => {
    expect(await sugestaoDe("BRUNO LIMA")).toBeNull();
    expect(await sugestaoDe("MARIA COSTA", [usuario("maria", "Maria", "active")])).toBeNull();
  });

  it("deixa vazio no empate entre dois Usuários", async () => {
    expect(await sugestaoDe("ANA SOUZA", [usuario("ana2", "Ána Souza", "active")])).toBeNull();
    expect(await sugestaoDe("MARIA COSTA SILVA", [usuario("m1", "Maria Costa", "active"), usuario("m2", "Maria Silva", "active")])).toBeNull();
  });

  it("o nome idêntico vence um nome apenas contido", async () => {
    expect(await sugestaoDe("ANA SOUZA LIMA", [usuario("exato", "Ana Souza Lima", "active"), usuario("parcial", "Ana Lima", "active")])).toBe("exato");
  });

  it("deixa vazio quando o mesmo Usuário serviria a dois Colaboradores", async () => {
    const { listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "ANA SOUZA"), colaborador(8, "ANA SOUZA")]));
    expect((await listar()).colaboradores.map((c) => defined(c.sugestao, "the suggestion").usuarioId)).toEqual([null, null]);
  });

  it("um Colaborador inativo não disputa a sugestão com um ativo de mesmo nome", async () => {
    const { listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "ANA SOUZA"), { ...colaborador(8, "ANA SOUZA", 2), ativo: false }]));
    const { colaboradores } = await listar();
    expect(defined(defined(colaboradores.find((c) => c.codigoColaborador === 7), "the Colaborador 7").sugestao, "the suggestion").usuarioId).toBe("ana");
    expect(defined(colaboradores.find((c) => c.codigoColaborador === 8), "the Colaborador 8").sugestao).toEqual({ usuarioId: null, lojas: [2] });
  });

  it("considera só Usuários ativos", async () => {
    expect(await sugestaoDe("CAIO INATIVO")).toBeNull();
  });

  it("não sugere Usuário já vinculado, e a linha confirmada não traz sugestão", async () => {
    const { salvar, listar } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "ANA MARIA"), colaborador(8, "ANA SOUZA", 2)]));
    await salvar(7, { usuarioId: "ana", lojas: [], version: 0 });
    const { colaboradores } = await listar();
    expect(defined(colaboradores.find((c) => c.codigoColaborador === 7), "the Colaborador 7").sugestao).toBeNull();
    expect(defined(colaboradores.find((c) => c.codigoColaborador === 8), "the Colaborador 8").sugestao).toEqual({ usuarioId: null, lojas: [2] });
  });

  it("carregar a lista não grava nem audita nada", async () => {
    const { listar, auditoria } = await boot([VIEW, UPDATE], erpCom([colaborador(7, "ANA SOUZA", 1)]));
    await listar();
    const { colaboradores } = await listar();
    expect(colaboradores[0]).toMatchObject({ confirmado: false, usuarioId: null, lojas: [], version: 0 });
    expect(await auditoria()).toEqual([]);
  });

  it("lista os pendentes primeiro, mantendo a ordem do ERP em cada grupo", async () => {
    const { salvar, listar } = await boot([VIEW, UPDATE], erpCom([colaborador(1, "ALFA"), colaborador(2, "BETA"), colaborador(3, "GAMA")]));
    await salvar(1, { usuarioId: null, lojas: [1], version: 0 });
    expect((await listar()).colaboradores.map((c) => c.codigoColaborador)).toEqual([2, 3, 1]);
  });
});

describe("pendentes e criação de Usuário", () => {
  it("conta só os Colaboradores ativos sem vínculo confirmado e exige a Permission", async () => {
    const { platform, headers, salvar } = await boot();
    const total = async () => {
      const res = await platform.app.request("/api/m/inovafarma/colaboradores/pendentes", { headers });
      expect(res.status).toBe(200);
      return ((await res.json()) as { total: number }).total;
    };
    expect(await total()).toBe(1);
    expect((await salvar(7, { usuarioId: "ana", lojas: [], version: 0 })).status).toBe(200);
    expect(await total()).toBe(0);

    const semPermissao = await boot([]);
    const negado = await semPermissao.platform.app.request("/api/m/inovafarma/colaboradores/pendentes", { headers: semPermissao.headers });
    expect(negado.status).toBe(403);
  });

  it("informa à tela se a pessoa pode criar Usuários", async () => {
    const sem = await boot();
    expect((await sem.listar()).podeCriarUsuario).toBe(false);
    const com = await boot([VIEW, "system:users:create", "system:roles:read"]);
    expect((await com.listar()).podeCriarUsuario).toBe(true);
  });
});
