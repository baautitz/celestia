// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api-client";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const fetchMock = vi.fn<(path: string) => Promise<Response>>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  api.setAccessToken("expirado");
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  api.onSessionExpired(null);
});

describe("respostas de erro", () => {
  it("expõe status, mensagem e o código que distingue o erro", async () => {
    fetchMock.mockImplementation(async () => json(409, { error: "Já vinculado.", code: "usuario_ja_vinculado" }));
    await expect(api.request("/api/x")).rejects.toMatchObject({ message: "Já vinculado.", status: 409, code: "usuario_ja_vinculado" });
  });
});

describe("corpo das respostas", () => {
  it("monta a mensagem de uma recusa de validação a partir dos issues", async () => {
    fetchMock.mockImplementation(async () => json(400, { error: { issues: [{ path: ["user", "name"], message: "obrigatório" }] } }));
    await expect(api.request("/api/x")).rejects.toMatchObject({ message: "user.name: obrigatório", status: 400 });
  });

  it("cai no texto do status quando `error` é um objeto sem issues", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { foo: 1 } }), { status: 422, statusText: "Unprocessable" }));
    await expect(api.request("/api/x")).rejects.toMatchObject({ message: "Unprocessable", status: 422 });
  });

  it("aceita resposta de sucesso sem corpo (204)", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
    await expect(api.request("/api/x", { method: "DELETE" })).resolves.toBeUndefined();
  });
});

describe("logout", () => {
  it("limpa o token mesmo quando a requisição falha", async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(api.auth.logout()).rejects.toThrow();
    expect(api.getAccessToken()).toBeNull();
  });
});

describe("sessão encerrada pelo servidor", () => {
  it("avisa quando a renovação é recusada (ex.: o Dispositivo foi revogado)", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    fetchMock.mockImplementation(async (path) => (path === "/api/auth/refresh" ? json(401, { error: "Dispositivo não autorizado." }) : json(401, { error: "Não autorizado" })));

    await expect(api.iam.listDevices()).rejects.toThrow();

    expect(expired).toHaveBeenCalledTimes(1);
    expect(api.getAccessToken()).toBeNull();
  });

  it("não avisa quando a renovação funciona, e repete a requisição", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    let first = true;
    fetchMock.mockImplementation(async (path) => {
      if (path === "/api/auth/refresh") return json(200, { accessToken: "novo" });
      if (first) {
        first = false;
        return json(401, { error: "expirou" });
      }
      return json(200, []);
    });

    expect(await api.iam.listDevices()).toEqual([]);
    expect(expired).not.toHaveBeenCalled();
    expect(api.getAccessToken()).toBe("novo");
  });

  it("avisa uma vez só quando várias requisições falham juntas", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    fetchMock.mockImplementation(async () => json(401, { error: "recusado" }));

    await Promise.allSettled([api.iam.listDevices(), api.iam.listUsers(), api.iam.listRoles()]);

    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("não avisa por falha de rede no meio da renovação", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    fetchMock.mockImplementation(async (path) => {
      if (path === "/api/auth/refresh") throw new TypeError("Failed to fetch");
      return json(401, { error: "expirou" });
    });

    await expect(api.iam.listDevices()).rejects.toThrow("Failed to fetch");

    expect(expired).not.toHaveBeenCalled();
    expect(api.getAccessToken()).toBe("expirado");
  });

  it("uma renovação recusada que chega depois de um login não apaga a sessão nova", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    api.setAccessToken(null);
    let refuse!: () => void;
    fetchMock.mockImplementation(async (path) => {
      if (path === "/api/auth/refresh") {
        await new Promise<void>((resolve) => (refuse = resolve));
        return json(401, { error: "Refresh token não fornecido." });
      }
      return json(401, { error: "Não autorizado" });
    });

    // Ao abrir a página, a restauração da sessão tenta renovar sem cookie...
    const restoring = api.iam.listDevices().catch(() => undefined);
    await vi.waitFor(() => expect(typeof refuse).toBe("function"));
    // ...e, enquanto espera, o usuário termina o login (volta da autoridade certificadora).
    api.setAccessToken("sessao-nova");
    refuse();
    await restoring;

    expect(api.getAccessToken()).toBe("sessao-nova");
    expect(expired).not.toHaveBeenCalled();
  });

  it("o login que termina enquanto a recusa ainda está sendo lida também não é desfeito", async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    api.setAccessToken(null);
    const refused = json(401, { error: "Refresh token não fornecido." });
    const clone = refused.clone.bind(refused);
    // O login termina exatamente durante a leitura do corpo da recusa.
    refused.clone = () => {
      const copy = clone();
      const read = copy.json.bind(copy);
      copy.json = async () => {
        api.setAccessToken("sessao-nova");
        return read();
      };
      return copy;
    };
    fetchMock.mockImplementation(async (path) => (path === "/api/auth/refresh" ? refused : json(401, { error: "Não autorizado" })));

    await api.iam.listDevices().catch(() => undefined);

    expect(api.getAccessToken()).toBe("sessao-nova");
    expect(expired).not.toHaveBeenCalled();
  });
});
