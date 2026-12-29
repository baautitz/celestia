// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as renderTela, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, Link, RouterProvider } from "react-router-dom";
import { confirmLeave } from "@platform/ui/adapters/leave-guard";
import { HeaderActionsProvider, useHeaderActions } from "@platform/ui/context/header-actions";
import { ApiError } from "@platform/ui/lib/api";
import { ColaboradoresPage } from "./colaboradores-page";
import { defined } from "./test/defined";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@platform/ui/lib/api", async (original) => ({ ...(await original<typeof import("@platform/ui/lib/api")>()), apiFetch }));

const feedback = vi.hoisted(() => ({ notify: vi.fn(), notifyError: vi.fn() }));
const windows = vi.hoisted(() => ({ confirm: vi.fn(), open: vi.fn() }));
vi.mock("@platform/ui/imperative/provider", () => ({ useUi: () => ({ feedback, windows }) }));
/** O dialog das Filiais aberto por `windows.open`: `resolver` fecha a janela com o valor escolhido. */
const dialogo = vi.hoisted(() => ({ resolver: (_resultado: { status: "confirmed"; value: unknown }) => {} }));
vi.mock("@platform/ui/imperative/use-window", () => ({
  useWindow: () => ({ resolve: (value: unknown) => dialogo.resolver({ status: "confirmed", value }) }),
  WindowActions: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  WindowCancelButton: () => <button type="button">Cancelar</button>,
}));
const usuariosIam = vi.hoisted(() => ({ openCreate: vi.fn() }));
vi.mock("@platform/ui/contracts/web-services", () => ({ useWebService: () => usuariosIam }));

/** Onde o AppLayout mostraria as ações da página. */
const CabecalhoSlot = () => <>{useHeaderActions().actions}</>;

/** Monta a tela num roteador de dados, com um link para outra tela, como no app. */
function render(tela: ReactElement) {
  // O roteador de dados cria um Request com o AbortSignal do jsdom, que o Request do Node recusa.
  vi.stubGlobal("Request", class { method = "GET"; constructor(readonly url: string, init?: RequestInit) { Object.assign(this, init); } });
  const router = createMemoryRouter([
    { path: "/", element: <HeaderActionsProvider><Link to="/outra">Ir para outra tela</Link><CabecalhoSlot />{tela}</HeaderActionsProvider> },
    { path: "/outra", element: "Outra tela" },
  ]);
  return renderTela(<RouterProvider router={router} />);
}

const pendente = { confirmado: false, usuarioId: null, usuario: null, lojas: [] as number[], version: 0, avisos: [] as { tipo: string; mensagem: string }[], sugestao: null };
const ana = { id: "ana", fullname: "Ana Souza", username: "ana.souza" };
const bia = { id: "bia", fullname: "Bia Lima", username: "bia.lima" };
const lista = {
  colaboradores: [
    { codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente },
    { codigoColaborador: 9, nome: "BRUNO LIMA", ativo: false, ...pendente },
  ],
  usuarios: [ana, bia],
  lojas: [
    { codigo: 1, nome: "Centro" },
    { codigo: 2, nome: "Bairro" },
    { codigo: 3, nome: "Shopping" },
  ],
};
/** A lista como o servidor a devolve ao revalidar, depois de gravar. */
const revalidada = (colaboradores: object[]) => ({ ...lista, colaboradores });
const vinculadoAna = { confirmado: true, usuarioId: "ana", usuario: { ...ana, status: "active" }, lojas: [] as number[], version: 3, avisos: [] as { tipo: string; mensagem: string }[], sugestao: null };
const listaComVinculo = {
  ...lista,
  colaboradores: [{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna }],
};

/** A linha pelo texto do nome: consultar `row` por nome acessível percorre a tabela inteira e é lento no jsdom. */
async function linha(nome: string) {
  const linha = (await screen.findByText(nome)).closest("tr");
  if (!linha) throw new Error(`Linha de ${nome} não encontrada.`);
  return linha;
}

async function escolherUsuario(row: HTMLElement, nome: string) {
  const campo = within(row).getByRole("combobox", { name: /^Usuário de / });
  fireEvent.input(campo, { target: { value: nome.slice(0, 3) }, inputType: "insertText" });
  const opcao = await screen.findByRole("option", { name: nome });
  fireEvent.mouseMove(opcao);
  fireEvent.click(opcao);
  await waitFor(() => expect((campo as HTMLInputElement).value).toBe(nome));
}

async function escolherLoja(row: HTMLElement, nome: string) {
  let fechar = () => {};
  windows.open.mockImplementationOnce(
    ({ content }: { content: () => ReactElement }) =>
      new Promise((resolve) => {
        const montado = renderTela(content());
        fechar = montado.unmount;
        dialogo.resolver = (resultado) => {
          fechar();
          resolve(resultado);
        };
      }),
  );
  fireEvent.click(within(row).getByRole("button", { name: /^Filiais de / }));
  fireEvent.click(await screen.findByRole("switch", { name: nome }));
  fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
  await waitFor(() => expect(screen.queryByRole("switch", { name: nome })).toBeNull());
  // O vínculo só recebe as Filiais quando a promessa da janela resolve.
  await act(async () => {});
}

const botao = (row: HTMLElement, nome: string) => within(row).getByRole("button", { name: nome }) as HTMLButtonElement;
/** O botão único de salvar, no cabeçalho da página. */
const salvarTudo = () => screen.getByRole("button", { name: /^Salvar \(/ }) as HTMLButtonElement;

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }),
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ColaboradoresPage", () => {
  it("abre só nos ativos, com Cód. e nome", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    expect(await screen.findByText("ANA SOUZA")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.queryByText("BRUNO LIMA")).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/api/m/inovafarma/colaboradores");
  });

  it("mostra todos pelo filtro de situação", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    await screen.findByText("ANA SOUZA");
    fireEvent.click(screen.getByRole("combobox", { name: "Situação" }));
    const todos = await screen.findByRole("option", { name: "Todos" });
    // O Select só aceita o clique em um item destacado, e o destaque vem do movimento do mouse.
    fireEvent.mouseMove(todos);
    fireEvent.click(todos);
    expect(await screen.findByText("BRUNO LIMA")).toBeTruthy();
    expect(screen.getByText("ANA SOUZA")).toBeTruthy();
  });

  it("mostra o erro em vez de lista vazia e recarrega com Tentar novamente", async () => {
    apiFetch.mockRejectedValueOnce(new Error("ERP InovaFarma indisponível."));
    render(<ColaboradoresPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("ERP InovaFarma indisponível.");
    expect(screen.queryByText("Nenhum Colaborador encontrado.")).toBeNull();

    apiFetch.mockResolvedValueOnce(lista);
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("ANA SOUZA")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("mostra Pendente e Confirmar desabilitado até escolher um Usuário, sem gravar antes de confirmar", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    expect(within(row).getByText("Pendente")).toBeTruthy();
    const confirmar = salvarTudo();
    expect(confirmar.disabled).toBe(true);

    await escolherUsuario(row, "Bia Lima");
    expect(confirmar.disabled).toBe(false);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("o select pesquisa entre os Usuários oferecidos", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    const campo = within(await linha("ANA SOUZA")).getByRole("combobox", { name: "Usuário de ANA SOUZA" });
    fireEvent.input(campo, { target: { value: "Bia" }, inputType: "insertText" });
    expect(await screen.findByRole("option", { name: "Bia Lima" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Ana Souza" })).toBeNull();
  });

  it("Confirmar grava o vínculo com a version e a linha passa a Confirmado, com Salvar", async () => {
    apiFetch.mockResolvedValueOnce(lista);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    await escolherUsuario(row, "Bia Lima");

    apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 1 });
    apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 1 }]));
    fireEvent.click(salvarTudo());

    expect(await within(row).findByText("Confirmado")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/m/inovafarma/colaboradores/7/vinculo", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuarioId: "bia", lojas: [], version: 0 }),
    });
    await waitFor(() => expect(salvarTudo().disabled).toBe(true));
  });

  it("depois de gravar, revalida a tabela com o servidor e mostra o que mudou nas outras linhas", async () => {
    const duasAtivas = { ...lista, colaboradores: lista.colaboradores.map((c) => ({ ...c, ativo: true })) };
    apiFetch.mockResolvedValueOnce(duasAtivas);
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");

    apiFetch.mockResolvedValueOnce({ ...vinculadoAna, version: 1 });
    // Enquanto isso, outra pessoa vinculou o Bruno: só a revalidação traz isso para a tela.
    apiFetch.mockResolvedValueOnce({
      ...duasAtivas,
      colaboradores: [
        { codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, version: 1 },
        { codigoColaborador: 9, nome: "BRUNO LIMA", ativo: true, ...vinculadoAna, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 1 },
      ],
    });
    fireEvent.click(salvarTudo());

    expect(await within(await linha("BRUNO LIMA")).findByText("Confirmado")).toBeTruthy();
    expect(apiFetch.mock.calls.slice(1).map(([url]) => url)).toEqual(["/api/m/inovafarma/colaboradores/7/vinculo", "/api/m/inovafarma/colaboradores"]);
  });

  it("mover um Usuário de um Colaborador para outro grava primeiro quem o libera, qualquer que seja a ordem da tabela", async () => {
    const bruno = { codigoColaborador: 9, nome: "BRUNO LIMA", ativo: true, ...vinculadoAna, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 2 };
    const ana7 = { codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente };
    apiFetch.mockResolvedValueOnce(revalidada([ana7, bruno]));
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Bia Lima");
    fireEvent.click(within(await linha("BRUNO LIMA")).getByRole("button", { name: "Limpar Usuário" }));

    apiFetch.mockResolvedValueOnce({ codigoColaborador: 9, ...pendente, version: 3 });
    apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, lojas: [], version: 1, avisos: [], sugestao: null });
    apiFetch.mockResolvedValueOnce(revalidada([{ ...ana7, confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 1 }, { ...bruno, ...pendente, version: 3 }]));
    fireEvent.click(salvarTudo());

    await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "2 vínculos salvos" })));
    // O Colaborador 9 (que libera a Usuária Bia) vai antes do 7 (que a recebe), embora o 7 venha antes na tabela.
    expect(apiFetch.mock.calls.slice(1).map(([url]) => url)).toEqual([
      "/api/m/inovafarma/colaboradores/9/vinculo",
      "/api/m/inovafarma/colaboradores/7/vinculo",
      "/api/m/inovafarma/colaboradores",
    ]);
  });

  it("limpar o campo e salvar desfaz o vínculo e devolve a Pendente", async () => {
    apiFetch.mockResolvedValueOnce(listaComVinculo);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    expect(within(row).getByText("Confirmado")).toBeTruthy();
    expect((within(row).getByRole("combobox", { name: "Usuário de ANA SOUZA" }) as HTMLInputElement).value).toBe("Ana Souza");

    fireEvent.click(within(row).getByRole("button", { name: "Limpar Usuário" }));
    apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, ...pendente });
    apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente, version: 4 }]));
    const salvar = salvarTudo();
    await waitFor(() => expect(salvar.disabled).toBe(false));
    fireEvent.click(salvar);

    expect(await within(row).findByText("Pendente")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(
      "/api/m/inovafarma/colaboradores/7/vinculo",
      expect.objectContaining({ body: JSON.stringify({ usuarioId: null, lojas: [], version: 3 }) }),
    );
  });

  it("no 409 avisa, recarrega a linha e descarta a edição dela", async () => {
    apiFetch.mockResolvedValueOnce(lista);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    await escolherUsuario(row, "Bia Lima");

    apiFetch.mockRejectedValueOnce(new ApiError("O vínculo foi alterado por outra pessoa. A linha foi recarregada.", 409, "versao_desatualizada"));
    apiFetch.mockResolvedValueOnce(listaComVinculo);
    fireEvent.click(salvarTudo());

    expect(await screen.findByText("Confirmado")).toBeTruthy();
    expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "0 salvos, 1 não salvos", description: "ANA SOUZA: O vínculo foi alterado por outra pessoa. A linha foi recarregada.", type: "warning" }));
    expect((screen.getByRole("combobox", { name: "Usuário de ANA SOUZA" }) as HTMLInputElement).value).toBe("Ana Souza");
  });

  it("no 409 de Usuário já vinculado mostra a mensagem, revalida a tabela e mantém o rascunho inteiro", async () => {
    apiFetch.mockResolvedValueOnce(lista);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    await escolherUsuario(row, "Bia Lima");
    await escolherLoja(row, "Shopping");

    const jaVinculado = new ApiError("Este Usuário já está vinculado a outro Colaborador.", 409, "usuario_ja_vinculado");
    apiFetch.mockRejectedValueOnce(jaVinculado);
    apiFetch.mockResolvedValueOnce(lista);
    fireEvent.click(salvarTudo());

    await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ description: "ANA SOUZA: Este Usuário já está vinculado a outro Colaborador." })));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3));
    expect(within(row).getByText("Não salvo")).toBeTruthy();
    expect((within(row).getByRole("combobox", { name: "Usuário de ANA SOUZA" }) as HTMLInputElement).value).toBe("Bia Lima");
    expect(within(row).getByText("Shopping")).toBeTruthy();
    await waitFor(() => expect(salvarTudo().disabled).toBe(false));
  });

  it("em outra falha avisa, revalida a tabela e mantém a edição", async () => {
    apiFetch.mockResolvedValueOnce(lista);
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    await escolherUsuario(row, "Bia Lima");

    const negado = new ApiError("Acesso negado.", 403);
    apiFetch.mockRejectedValueOnce(negado);
    apiFetch.mockResolvedValueOnce(lista);
    fireEvent.click(salvarTudo());

    await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "0 salvos, 1 não salvos", description: "ANA SOUZA: Acesso negado." })));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3));
    expect((within(row).getByRole("combobox", { name: "Usuário de ANA SOUZA" }) as HTMLInputElement).value).toBe("Bia Lima");
  });

  describe("Filiais", () => {
    const comLojas = (lojas: number[]) => ({ ...lista, colaboradores: [{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, lojas }] });

    it("grava só as Filiais, várias, sem Usuário", async () => {
      apiFetch.mockResolvedValueOnce(lista);
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherLoja(row, "Bairro");
      await escolherLoja(row, "Centro");

      apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, ...pendente, confirmado: true, lojas: [1, 2], version: 1 });
      apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente, confirmado: true, lojas: [1, 2], version: 1 }]));
      fireEvent.click(salvarTudo());

      expect(await within(row).findByText("Confirmado")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledWith(
        "/api/m/inovafarma/colaboradores/7/vinculo",
        expect.objectContaining({ body: JSON.stringify({ usuarioId: null, lojas: [1, 2], version: 0 }) }),
      );
      await waitFor(() => expect(salvarTudo().disabled).toBe(true));
    });

    it("grava Usuário e Filiais juntos", async () => {
      apiFetch.mockResolvedValueOnce(lista);
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherUsuario(row, "Bia Lima");
      await escolherLoja(row, "Shopping");

      apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, lojas: [3], version: 1 });
      apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, usuarioId: "bia", usuario: { ...bia, status: "active" }, lojas: [3], version: 1 }]));
      fireEvent.click(salvarTudo());

      expect(await within(row).findByText("Confirmado")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ body: JSON.stringify({ usuarioId: "bia", lojas: [3], version: 0 }) }),
      );
    });

    it("limpar Usuário e Filiais desfaz o vínculo", async () => {
      apiFetch.mockResolvedValueOnce(comLojas([1]));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(within(row).getByText("Centro")).toBeTruthy();

      fireEvent.click(botao(row, "Limpar Usuário"));
      await escolherLoja(row, "Centro");
      await waitFor(() => expect(within(row).queryByText("Centro")).toBeNull());

      apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, ...pendente });
      apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente, version: 4 }]));
      fireEvent.click(salvarTudo());

      expect(await within(row).findByText("Pendente")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ body: JSON.stringify({ usuarioId: null, lojas: [], version: 3 }) }),
      );
    });

    it("voltar à mesma escolha não é alteração", async () => {
      apiFetch.mockResolvedValueOnce(comLojas([1, 2]));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherLoja(row, "Centro");
      await waitFor(() => expect(salvarTudo().disabled).toBe(false));
      await escolherLoja(row, "Centro");
      await waitFor(() => expect(salvarTudo().disabled).toBe(true));
    });

    it("mantém visível uma Filial gravada que saiu do ERP", async () => {
      apiFetch.mockResolvedValueOnce(comLojas([99]));
      render(<ColaboradoresPage />);
      expect(within(await linha("ANA SOUZA")).getByText("Filial não encontrada (cód. 99)")).toBeTruthy();
    });

    it("resume as Filiais selecionadas no botão", async () => {
      apiFetch.mockResolvedValueOnce(comLojas([1, 2, 3]));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(within(row).getByRole("button", { name: /^Filiais de / }).textContent).toBe("3 Filiais");
    });
  });

  describe("Sugestões", () => {
    const sugerida = (sugestao: { usuarioId: string | null; lojas: number[] }) => ({
      ...lista,
      colaboradores: [{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente, sugestao }],
    });
    const campoUsuario = (row: HTMLElement) => within(row).getByRole("combobox", { name: /^Usuário de / }) as HTMLInputElement;
    const seloUsuario = (row: HTMLElement) => within(defined(within(row).getAllByRole("cell")[2], "the user cell")).queryByText("Sugestão");
    const seloLojas = (row: HTMLElement) => within(defined(within(row).getAllByRole("cell")[3], "the stores cell")).queryByText("Sugestão");

    it("pré-preenche Usuário e Filial com o selo Sugestão, sem gravar ao carregar", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(campoUsuario(row).value).toBe("Ana Souza");
      expect(within(row).getByText("Bairro")).toBeTruthy();
      expect(seloUsuario(row)).toBeTruthy();
      expect(seloLojas(row)).toBeTruthy();
      expect(within(row).getByText("Pendente")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });

    it("o Salvar geral não grava uma sugestão que ninguém editou", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(salvarTudo().textContent).toBe("Salvar (0)");
      await waitFor(() => expect(salvarTudo().disabled).toBe(true));
      expect(within(row).getByText("Pendente")).toBeTruthy();
    });

    it("Aceitar a sugestão da linha a põe no Salvar sem precisar editar nada", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      fireEvent.click(within(row).getByRole("button", { name: "Aceitar a sugestão de ANA SOUZA" }));
      await waitFor(() => expect(salvarTudo().textContent).toBe("Salvar (1)"));
      expect(within(row).queryByRole("button", { name: /^Aceitar a sugestão/ })).toBeNull();

      apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, confirmado: true, usuarioId: "ana", usuario: { ...ana, status: "active" }, lojas: [2], version: 1, avisos: [], sugestao: null });
      apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, lojas: [2], version: 1 }]));
      fireEvent.click(salvarTudo());
      expect(await within(row).findByText("Confirmado")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ usuarioId: "ana", lojas: [2], version: 0 }) }));
    });

    it("destaca a linha com alteração pendente, e só ela", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(row.getAttribute("data-highlight")).toBeNull();
      fireEvent.click(within(row).getByRole("button", { name: "Aceitar a sugestão de ANA SOUZA" }));
      await waitFor(() => expect(row.getAttribute("data-highlight")).toBe("true"));
    });

    it("Desfazer descarta a alteração da linha e Descartar alterações, a de todas", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      fireEvent.click(within(row).getByRole("button", { name: "Aceitar a sugestão de ANA SOUZA" }));
      fireEvent.click(await within(row).findByRole("button", { name: "Desfazer as alterações de ANA SOUZA" }));
      await waitFor(() => expect(salvarTudo().textContent).toBe("Salvar (0)"));
      expect(row.getAttribute("data-highlight")).toBeNull();

      fireEvent.click(within(row).getByRole("button", { name: "Aceitar a sugestão de ANA SOUZA" }));
      fireEvent.click(await screen.findByRole("button", { name: "Descartar alterações" }));
      await waitFor(() => expect(salvarTudo().textContent).toBe("Salvar (0)"));
    });

    it("Aceitar sugestões põe todas as linhas sugeridas no Salvar", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      await linha("ANA SOUZA");
      fireEvent.click(await screen.findByRole("button", { name: "Aceitar sugestões (1)" }));
      await waitFor(() => expect(salvarTudo().textContent).toBe("Salvar (1)"));
      expect(screen.queryByRole("button", { name: /^Aceitar sugestões/ })).toBeNull();
    });

    it("editar a sugestão e salvar confirma o vínculo e o selo some", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherLoja(row, "Shopping");
      await waitFor(() => expect(salvarTudo().disabled).toBe(false));

      apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, confirmado: true, usuarioId: "ana", usuario: { ...ana, status: "active" }, lojas: [2, 3], version: 1, avisos: [], sugestao: null });
      apiFetch.mockResolvedValueOnce(revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, lojas: [2, 3], version: 1 }]));
      fireEvent.click(salvarTudo());

      expect(await within(row).findByText("Confirmado")).toBeTruthy();
      expect(apiFetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ usuarioId: "ana", lojas: [2, 3], version: 0 }) }));
      expect(seloUsuario(row)).toBeNull();
      expect(seloLojas(row)).toBeNull();
    });

    it("sem sugestão de Usuário o campo fica vazio e sem selo, e só a Filial traz selo", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: null, lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(campoUsuario(row).value).toBe("");
      expect(seloUsuario(row)).toBeNull();
      expect(seloLojas(row)).toBeTruthy();
    });

    it("alterar um campo tira só o selo dele", async () => {
      apiFetch.mockResolvedValueOnce(sugerida({ usuarioId: "ana", lojas: [2] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherUsuario(row, "Bia Lima");
      expect(seloUsuario(row)).toBeNull();
      expect(seloLojas(row)).toBeTruthy();
      await escolherLoja(row, "Bairro");
      await waitFor(() => expect(seloLojas(row)).toBeNull());
    });

    it("linha confirmada não mostra selo", async () => {
      apiFetch.mockResolvedValueOnce(listaComVinculo);
      render(<ColaboradoresPage />);
      expect(within(await linha("ANA SOUZA")).queryByText("Sugestão")).toBeNull();
    });
  });

  it("filtra por Pendentes e Confirmados", async () => {
    apiFetch.mockResolvedValueOnce({
      ...lista,
      colaboradores: [
        { codigoColaborador: 8, nome: "CARLA DIAS", ativo: true, ...pendente },
        { codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna },
      ],
    });
    render(<ColaboradoresPage />);
    await screen.findByText("CARLA DIAS");
    expect(screen.getByText("ANA SOUZA")).toBeTruthy();

    const filtrar = async (nome: string) => {
      fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
      const opcao = await screen.findByRole("option", { name: nome });
      fireEvent.mouseMove(opcao);
      fireEvent.click(opcao);
    };
    await filtrar("Pendentes");
    await waitFor(() => expect(screen.queryByText("ANA SOUZA")).toBeNull());
    expect(screen.getByText("CARLA DIAS")).toBeTruthy();

    await filtrar("Confirmados");
    expect(await screen.findByText("ANA SOUZA")).toBeTruthy();
    expect(screen.queryByText("CARLA DIAS")).toBeNull();
  });

  describe("Avisos", () => {
    const comAvisos = (avisos: { tipo: string; mensagem: string }[], campos: Record<string, unknown> = {}) => ({
      ...lista,
      colaboradores: [{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna, avisos, ...campos }],
    });

    it("mostra Usuário desativado na linha, mantendo o vínculo", async () => {
      apiFetch.mockResolvedValueOnce(comAvisos([{ tipo: "usuario_desativado", mensagem: "Usuário desativado" }]));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      expect(within(row).getByText("Usuário desativado")).toBeTruthy();
      expect(within(row).getByText("Confirmado")).toBeTruthy();
    });

    it("mostra Inativo no ERP no filtro Todos", async () => {
      apiFetch.mockResolvedValueOnce(comAvisos([{ tipo: "inativo_no_erp", mensagem: "Inativo no ERP" }], { ativo: false }));
      render(<ColaboradoresPage />);
      await waitFor(() => expect(apiFetch).toHaveBeenCalled());
      fireEvent.click(await screen.findByRole("combobox", { name: "Situação" }));
      const todos = await screen.findByRole("option", { name: "Todos" });
      fireEvent.mouseMove(todos);
      fireEvent.click(todos);
      expect(within(await linha("ANA SOUZA")).getByText("Inativo no ERP")).toBeTruthy();
    });

    it("mostra no Status cada Filial não encontrada", async () => {
      const avisos = [98, 99].map((codigo) => ({ tipo: "loja_nao_encontrada", mensagem: `Filial não encontrada (cód. ${codigo})` }));
      apiFetch.mockResolvedValueOnce(comAvisos(avisos, { lojas: [98, 99] }));
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      const status = defined(within(row).getAllByRole("cell")[4], "the status cell");
      expect(within(status).getByText("Filial não encontrada (cód. 98)")).toBeTruthy();
      expect(within(status).getByText("Filial não encontrada (cód. 99)")).toBeTruthy();
    });

    describe("Colaborador que sumiu do ERP", () => {
      const orfao = () => comAvisos([{ tipo: "colaborador_nao_encontrado", mensagem: "Não encontrado no ERP" }], { ativo: false });

      it("aparece mesmo com o filtro só nos ativos", async () => {
        apiFetch.mockResolvedValueOnce(orfao());
        render(<ColaboradoresPage />);
        expect(within(await linha("ANA SOUZA")).getByText("Não encontrado no ERP")).toBeTruthy();
      });

      it("desfazer o vínculo grava e tira a linha da tabela", async () => {
        apiFetch.mockResolvedValueOnce(orfao());
        render(<ColaboradoresPage />);
        const row = await linha("ANA SOUZA");
        fireEvent.click(botao(row, "Limpar Usuário"));
        await waitFor(() => expect(salvarTudo().disabled).toBe(false));

        apiFetch.mockResolvedValueOnce({ codigoColaborador: 7, ...pendente });
        apiFetch.mockResolvedValueOnce(revalidada([]));
        fireEvent.click(salvarTudo());

        await waitFor(() => expect(screen.queryByText("ANA SOUZA")).toBeNull());
        expect(apiFetch).toHaveBeenCalledWith(
          "/api/m/inovafarma/colaboradores/7/vinculo",
          expect.objectContaining({ body: JSON.stringify({ usuarioId: null, lojas: [], version: 3 }) }),
        );
      });

      it("só permite salvar quando o vínculo fica vazio", async () => {
        apiFetch.mockResolvedValueOnce(orfao());
        render(<ColaboradoresPage />);
        const row = await linha("ANA SOUZA");
        await escolherUsuario(row, "Bia Lima");
        await waitFor(() => expect(salvarTudo().disabled).toBe(true));
      });

      it("o Salvar geral avisa quando pula uma linha bloqueada e grava as demais", async () => {
        const outra = { codigoColaborador: 8, nome: "CARLA DIAS", ativo: true, ...pendente };
        const { colaboradores, ...resto } = orfao();
        apiFetch.mockResolvedValueOnce({ ...resto, colaboradores: [...colaboradores, outra] });
        render(<ColaboradoresPage />);
        await escolherUsuario(await linha("ANA SOUZA"), "Bia Lima");
        await escolherUsuario(await linha("CARLA DIAS"), "Ana Souza");
        expect(salvarTudo().textContent).toBe("Salvar (1)");

        apiFetch.mockResolvedValueOnce({ confirmado: true, usuarioId: "ana", usuario: { ...ana, status: "active" }, lojas: [], version: 1, avisos: [], sugestao: null });
        apiFetch.mockResolvedValueOnce({ ...resto, colaboradores: [...colaboradores, { ...outra, ...vinculadoAna, version: 1 }] });
        fireEvent.click(salvarTudo());

        await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "1 vínculo salvo", type: "warning", description: expect.stringContaining("1 sem o Colaborador no ERP") })));
        await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3));
      });
    });
  });
});

describe("rascunhos não salvos", () => {
  const sair = () => fireEvent.click(screen.getByRole("link", { name: "Ir para outra tela" }));
  const campoUsuario = (row: HTMLElement) => within(row).getByRole("combobox", { name: /^Usuário de / }) as HTMLInputElement;

  async function abrirComRascunho() {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");
  }

  it("mantém o rascunho ao mudar o filtro", async () => {
    await abrirComRascunho();
    fireEvent.click(screen.getByRole("combobox", { name: "Situação" }));
    const todos = await screen.findByRole("option", { name: "Todos" });
    fireEvent.mouseMove(todos);
    fireEvent.click(todos);
    await screen.findByText("BRUNO LIMA");
    expect(campoUsuario(await linha("ANA SOUZA")).value).toBe("Ana Souza");
  });

  it("salvar grava de uma vez todas as linhas editadas, filtradas ou não", async () => {
    const duasAtivas = { ...lista, colaboradores: lista.colaboradores.map((c) => ({ ...c, ativo: true })) };
    apiFetch.mockResolvedValueOnce(duasAtivas);
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");
    await escolherUsuario(await linha("BRUNO LIMA"), "Bia Lima");
    expect(salvarTudo().textContent).toBe("Salvar (2)");

    // Com Confirmados no filtro as duas linhas somem da tabela, mas os rascunhos continuam valendo.
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    const confirmados = await screen.findByRole("option", { name: "Confirmados" });
    fireEvent.mouseMove(confirmados);
    fireEvent.click(confirmados);
    await waitFor(() => expect(screen.queryByText("ANA SOUZA")).toBeNull());
    expect(salvarTudo().textContent).toBe("Salvar (2)");

    apiFetch.mockResolvedValueOnce({ ...vinculadoAna, version: 1 });
    apiFetch.mockResolvedValueOnce({ confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, lojas: [], version: 1, avisos: [], sugestao: null });
    apiFetch.mockResolvedValueOnce({ ...duasAtivas, colaboradores: duasAtivas.colaboradores.map((c) => ({ ...c, ...vinculadoAna, version: 1 })) });
    fireEvent.click(salvarTudo());

    await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "2 vínculos salvos", type: "success" })));
    // As duas gravações, uma a uma, e depois a lista revalidada com o servidor.
    expect(apiFetch.mock.calls.slice(1).map(([url]) => url)).toEqual([
      "/api/m/inovafarma/colaboradores/7/vinculo",
      "/api/m/inovafarma/colaboradores/9/vinculo",
      "/api/m/inovafarma/colaboradores",
    ]);
    await waitFor(() => expect(salvarTudo().textContent).toBe("Salvar (0)"));
  });

  it("numa falha parcial grava as outras, marca a que falhou e mantém o rascunho dela", async () => {
    const duasAtivas = { ...lista, colaboradores: lista.colaboradores.map((c) => ({ ...c, ativo: true })) };
    apiFetch.mockResolvedValueOnce(duasAtivas);
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");
    await escolherUsuario(await linha("BRUNO LIMA"), "Bia Lima");

    apiFetch.mockRejectedValueOnce(new ApiError("Acesso negado.", 403));
    apiFetch.mockResolvedValueOnce({ confirmado: true, usuarioId: "bia", usuario: { ...bia, status: "active" }, lojas: [], version: 1, avisos: [], sugestao: null });
    apiFetch.mockResolvedValueOnce({ ...duasAtivas, colaboradores: [duasAtivas.colaboradores[0], { ...duasAtivas.colaboradores[1], ...vinculadoAna, usuarioId: "bia", usuario: { ...bia, status: "active" }, version: 1 }] });
    fireEvent.click(salvarTudo());

    await waitFor(() => expect(feedback.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "1 salvos, 1 não salvos", description: "ANA SOUZA: Acesso negado." })));
    expect(within(await linha("ANA SOUZA")).getByText("Não salvo")).toBeTruthy();
    expect(campoUsuario(await linha("ANA SOUZA")).value).toBe("Ana Souza");
    expect(within(await linha("BRUNO LIMA")).getByText("Confirmado")).toBeTruthy();
    expect(salvarTudo().textContent).toBe("Salvar (1)");
  });

  it("sem alterações, sai sem pedir confirmação", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    await screen.findByText("ANA SOUZA");
    sair();
    await screen.findByText("Outra tela");
    expect(windows.confirm).not.toHaveBeenCalled();
  });

  describe("com sugestão", () => {
    const sugerida = { ...lista, colaboradores: [{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...pendente, sugestao: { usuarioId: "ana", lojas: [2] } }] };

    it("só a sugestão não pede confirmação ao sair", async () => {
      apiFetch.mockResolvedValue(sugerida);
      render(<ColaboradoresPage />);
      await screen.findByText("ANA SOUZA");
      sair();
      await screen.findByText("Outra tela");
      expect(windows.confirm).not.toHaveBeenCalled();
    });

    it("alterar a sugestão pede confirmação, e voltar a ela não", async () => {
      apiFetch.mockResolvedValue(sugerida);
      render(<ColaboradoresPage />);
      const row = await linha("ANA SOUZA");
      await escolherUsuario(row, "Bia Lima");
      windows.confirm.mockResolvedValue(false);
      await expect(confirmLeave()).resolves.toBe(false);
      expect(windows.confirm).toHaveBeenCalledTimes(1);

      await escolherUsuario(row, "Ana Souza");
      await expect(confirmLeave()).resolves.toBe(true);
      expect(windows.confirm).toHaveBeenCalledTimes(1);
    });
  });

  it("um rascunho guarda a version de quando começou: recarregar por conflito em outra linha não a atualiza", async () => {
    const ativas = lista.colaboradores.map((c) => ({ ...c, ativo: true }));
    apiFetch.mockResolvedValueOnce({ ...lista, colaboradores: ativas });
    render(<ColaboradoresPage />);
    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");
    await escolherUsuario(await linha("BRUNO LIMA"), "Bia Lima");

    apiFetch.mockRejectedValueOnce(new ApiError("Alterado.", 409, "versao_desatualizada"));
    apiFetch.mockRejectedValueOnce(new ApiError("Acesso negado.", 403));
    apiFetch.mockResolvedValueOnce({ ...lista, colaboradores: ativas.map((c) => ({ ...c, version: 5 })) });
    fireEvent.click(salvarTudo());
    await waitFor(() => expect(feedback.notify).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(campoUsuario(await linha("ANA SOUZA")).value).toBe(""));
    expect(campoUsuario(await linha("BRUNO LIMA")).value).toBe("Bia Lima");

    apiFetch.mockRejectedValueOnce(new ApiError("Acesso negado.", 403));
    apiFetch.mockResolvedValueOnce({ ...lista, colaboradores: ativas.map((c) => ({ ...c, version: 5 })) });
    fireEvent.click(salvarTudo());
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/api/m/inovafarma/colaboradores/9/vinculo",
      expect.objectContaining({ body: JSON.stringify({ usuarioId: "bia", lojas: [], version: 0 }) }),
    ));
    await waitFor(() => expect(feedback.notify).toHaveBeenCalledTimes(2));
  });

  it("um rascunho desfeito não pede confirmação", async () => {
    await abrirComRascunho();
    fireEvent.click(within(await linha("ANA SOUZA")).getByRole("button", { name: "Limpar Usuário" }));
    await waitFor(async () => expect(campoUsuario(await linha("ANA SOUZA")).value).toBe(""));
    sair();
    await screen.findByText("Outra tela");
    expect(windows.confirm).not.toHaveBeenCalled();
  });

  it("com alterações, confirmar a saída descarta o rascunho e sai", async () => {
    await abrirComRascunho();
    windows.confirm.mockResolvedValue(true);
    sair();
    await screen.findByText("Outra tela");
    expect(windows.confirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("ANA SOUZA")).toBeNull();
  });

  it("com alterações, cancelar a saída fica na tela com o rascunho", async () => {
    await abrirComRascunho();
    windows.confirm.mockResolvedValue(false);
    sair();
    await waitFor(() => expect(windows.confirm).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.queryByText("Outra tela")).toBeNull();
    expect(campoUsuario(await linha("ANA SOUZA")).value).toBe("Ana Souza");
  });

  it("depois de gravar, sai sem pedir confirmação", async () => {
    await abrirComRascunho();
    apiFetch.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? vinculadoAna : revalidada([{ codigoColaborador: 7, nome: "ANA SOUZA", ativo: true, ...vinculadoAna }])));
    fireEvent.click(salvarTudo());
    await within(await linha("ANA SOUZA")).findByText("Confirmado");
    sair();
    await screen.findByText("Outra tela");
    expect(windows.confirm).not.toHaveBeenCalled();
  });

  it("avisa o navegador ao fechar ou recarregar só com alterações", async () => {
    const fechar = () => {
      const evento = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(evento);
      return evento.defaultPrevented;
    };
    await abrirComRascunho();
    expect(fechar()).toBe(true);
    cleanup();
    expect(fechar()).toBe(false);
  });

  it("encerrar a sessão pergunta antes só se houver alterações", async () => {
    apiFetch.mockResolvedValue(lista);
    render(<ColaboradoresPage />);
    await screen.findByText("ANA SOUZA");
    await expect(confirmLeave()).resolves.toBe(true);
    expect(windows.confirm).not.toHaveBeenCalled();

    await escolherUsuario(await linha("ANA SOUZA"), "Ana Souza");
    windows.confirm.mockResolvedValue(false);
    await expect(confirmLeave()).resolves.toBe(false);
    expect(windows.confirm).toHaveBeenCalledTimes(1);
  });
});

describe("criar Usuário pela tela", () => {
  const nome = "Criar Usuário para ANA SOUZA";

  it("sem as Permissions de criação, não mostra o botão", async () => {
    apiFetch.mockResolvedValue({ ...lista, podeCriarUsuario: false });
    render(<ColaboradoresPage />);
    expect(within(await linha("ANA SOUZA")).queryByRole("button", { name: nome })).toBeNull();
  });

  it("o Usuário criado entra como rascunho e só grava ao confirmar", async () => {
    apiFetch.mockResolvedValue({ ...lista, podeCriarUsuario: true });
    usuariosIam.openCreate.mockResolvedValue({ id: "novo", fullname: "Novo Usuário", username: "novo" });
    render(<ColaboradoresPage />);
    const row = await linha("ANA SOUZA");
    fireEvent.click(within(row).getByRole("button", { name: nome }));
    // O cadastro é o do IAM, com o nome do Colaborador e a sugestão de username.
    expect(usuariosIam.openCreate).toHaveBeenCalledWith(windows, expect.objectContaining({ fullname: "ANA SOUZA", suggestUsername: expect.any(Function) }));
    await waitFor(() => expect(within(row).getByRole<HTMLInputElement>("combobox", { name: /^Usuário de / }).value).toBe("Novo Usuário"));
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("/vinculo"), expect.anything());
  });
});

describe("pesquisa de Colaboradores", () => {
  it("encontra pelo nome e pelo código", async () => {
    const nome = "CARLA DIAS";
    const codigoColaborador = 12;
    apiFetch.mockResolvedValue({ ...lista, colaboradores: [...lista.colaboradores, { codigoColaborador, nome, ativo: true, ...pendente }] });
    render(<ColaboradoresPage />);
    await linha("ANA SOUZA");
    const busca = screen.getByPlaceholderText("Buscar por nome, código ou usuário...");
    fireEvent.change(busca, { target: { value: "ana sou" } });
    await waitFor(() => expect(screen.queryByText(nome)).toBeNull());
    expect(screen.getByText("ANA SOUZA")).toBeTruthy();
    fireEvent.change(busca, { target: { value: String(codigoColaborador) } });
    expect(await screen.findByText(nome)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("ANA SOUZA")).toBeNull());
  });

  it("encontra pelo Usuário vinculado", async () => {
    apiFetch.mockResolvedValue({
      ...lista,
      colaboradores: [
        { codigoColaborador: 7, nome: "DAVI REIS", ativo: true, ...pendente },
        { codigoColaborador: 12, nome: "CARLA DIAS", ativo: true, ...vinculadoAna },
      ],
    });
    render(<ColaboradoresPage />);
    await linha("DAVI REIS");
    fireEvent.change(screen.getByPlaceholderText("Buscar por nome, código ou usuário..."), { target: { value: "ana souza" } });
    await waitFor(() => expect(screen.queryByText("DAVI REIS")).toBeNull());
    expect(screen.getByText("CARLA DIAS")).toBeTruthy();
  });
});
