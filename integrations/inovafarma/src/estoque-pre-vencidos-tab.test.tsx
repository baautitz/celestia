// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UiProvider } from "@platform/ui/imperative/provider";
import { HeaderActionsProvider, useHeaderActions } from "@platform/ui/context/header-actions";
import { PreVencidosPage } from "./pre-vencidos-page";
import { defined } from "./test/defined";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@platform/ui/lib/api", async (original) => ({ ...(await original<typeof import("@platform/ui/lib/api")>()), apiFetch }));

const produto = { id: "guid-1", nome: "DIPIRONA 500MG", codigoBarra: "7891234567895" };
const item = (extra: Record<string, unknown> = {}) => ({
  id: "ipv_1",
  codigoLoja: 1,
  produtoId: produto.id,
  nomeProduto: produto.nome,
  codigoBarra: produto.codigoBarra,
  validade: "2027-06",
  quantidade: 3,
  restante: 3,
  abrangenciaEm: "2027-04-10T13:00:00.000Z",
  version: 1,
  ...extra,
});
let contexto: Record<string, unknown> = {};
const contextoEstoque = { podeEstoque: true, podeBaixas: false, periodos: [], lojas: [{ codigo: 1, nome: "Centro" }] };
let itens: Record<string, unknown>[] = [];

/** Dia local a `dias` de hoje, `AAAA-MM-DD`. */
const dia = (dias: number) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ddmmaaaa = (iso: string) => iso.split("-").reverse().join("");

beforeEach(() => {
  // Só o relógio: os timers reais seguem, para o waitFor do Testing Library.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-04-15T12:00:00"));
  itens = [item()];
  contexto = contextoEstoque;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }),
  });
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/contexto")) return contexto;
    if (url.includes("/produtos")) return [produto];
    if (init?.method === "POST") {
      const novo = item({ id: "ipv_2", quantidade: 5, restante: 5, validade: "2027-08" });
      itens = [...itens, novo];
      return novo;
    }
    if (init?.method === "PUT") {
      const editado = item({ quantidade: 7, restante: 7, version: 2 });
      itens = [editado];
      return editado;
    }
    return itens;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Destino das ações do cabeçalho, que no app é o shell. */
const HeaderSlot = () => <>{useHeaderActions().actions}</>;
const renderizar = () =>
  render(
    <UiProvider>
      <HeaderActionsProvider>
        <HeaderSlot />
        <PreVencidosPage />
      </HeaderActionsProvider>
    </UiProvider>,
    { wrapper: MemoryRouter },
  );

describe("aba Estoque", () => {
  it("lista os Itens da Filial do Vínculo com validade, quantidade e data de abrangência", async () => {
    renderizar();
    await screen.findByRole("tab", { name: "Estoque" });
    expect(screen.getByRole("combobox", { name: "Filial" }).textContent).toContain("Centro");
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    screen.getByRole("cell", { name: "06/2027" });
    screen.getByRole("cell", { name: "10/04/2027" });
    expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining("/pre-vencidos/estoque/itens?codigoLoja=1"));
  });

  it("mostra só as abas que a Permission libera", async () => {
    renderizar();
    await screen.findByRole("tab", { name: "Estoque" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Estoque"]);
  });

  it("mostra o Restante e traz os Itens zerados só pelo filtro", async () => {
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    screen.getByRole("columnheader", { name: /Restante/ });
    fireEvent.click(screen.getByRole("switch", { name: "Mostrar Itens zerados" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining("/pre-vencidos/estoque/itens?codigoLoja=1&zerados=true")));
  });

  it("abre a partir do mês atual e filtra os Itens pelos meses de validade", async () => {
    itens = [
      item({ id: "a", nomeProduto: "ANTIGO", validade: "2026-01" }),
      item({ id: "b", nomeProduto: "ATUAL", validade: "2027-04" }),
      item({ id: "c", nomeProduto: "FUTURO", validade: "2027-08" }),
    ];
    renderizar();
    await screen.findByRole("cell", { name: "ATUAL" });
    screen.getByRole("cell", { name: "FUTURO" });
    expect(screen.queryByRole("cell", { name: "ANTIGO" })).toBeNull();
    const de = screen.getByLabelText<HTMLInputElement>("Validade de");
    expect(de.value).toBe("04/2027");

    fireEvent.change(screen.getByLabelText("Validade até"), { target: { value: "042027" } });
    await waitFor(() => expect(screen.queryByRole("cell", { name: "FUTURO" })).toBeNull());
    screen.getByRole("cell", { name: "ATUAL" });

    fireEvent.change(de, { target: { value: "" } });
    await screen.findByRole("cell", { name: "ANTIGO" });

    fireEvent.change(de, { target: { value: "022026" } });
    fireEvent.change(screen.getByLabelText("Validade até"), { target: { value: "032026" } });
    await screen.findByText("Nenhum Item com validade nos meses escolhidos.");
  });

  it("inclui um Item em janela, enviando o identificador opaco do produto, e a lista volta do servidor", async () => {
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    fireEvent.click(screen.getAllByRole("button", { name: "Incluir Item" })[0]);
    const campo = (await screen.findByLabelText("Produto (bipe o código de barras ou digite o nome)")) as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "7891234567895" } });
    await waitFor(() => expect(campo.value).toContain("DIPIRONA 500MG"));
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "5" } });
    fireEvent.change(within(screen.getByRole("dialog")).getByPlaceholderText("mm/aaaa"), { target: { value: "082027" } });
    fireEvent.click(screen.getByRole("button", { name: "Incluir" }));
    await screen.findByRole("cell", { name: "08/2027" });
    const envio = apiFetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(defined(envio, "the call")[1].body)).toEqual({ codigoLoja: 1, produtoId: "guid-1", quantidade: 5, validade: "2027-08" });
  });

  it("edita quantidade e validade com a version do Item", async () => {
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    fireEvent.click(screen.getByRole("button", { name: "Editar DIPIRONA 500MG" }));
    const quantidade = await screen.findByLabelText("Quantidade");
    fireEvent.change(quantidade, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(apiFetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const envio = apiFetch.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(defined(envio, "the call")[0]).toContain("/pre-vencidos/estoque/itens/ipv_1");
    expect(JSON.parse(defined(envio, "the call")[1].body)).toEqual({ quantidade: 7, validade: "2027-06", version: 1 });
  });

  it("sem a Permission de Baixas, a janela de inclusão não tem data de abrangência", async () => {
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    fireEvent.click(screen.getAllByRole("button", { name: "Incluir Item" })[0]);
    await screen.findByLabelText("Quantidade");
    expect(within(screen.getByRole("dialog")).queryByText("Data de abrangência")).toBeNull();
  });

  it("com a Permission de Baixas, inclui com data de abrangência retroativa até o início do Closing Period aberto", async () => {
    contexto = { ...contextoEstoque, podeBaixas: true, inclusaoRetroativa: { inicio: dia(-5), hoje: dia(0) }, periodos: [{ id: "p1", name: "Atual", startDate: dia(-5), endDate: dia(10), status: "open" }] };
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    fireEvent.click(screen.getAllByRole("button", { name: "Incluir Item" })[0]);
    const campo = (await screen.findByLabelText("Produto (bipe o código de barras ou digite o nome)")) as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "7891234567895" } });
    await waitFor(() => expect(campo.value).toContain("DIPIRONA 500MG"));
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "5" } });
    fireEvent.change(within(screen.getByRole("dialog")).getByPlaceholderText("mm/aaaa"), { target: { value: "082027" } });
    within(screen.getByRole("dialog")).getByText("Data de abrangência");
    const data = screen.getByPlaceholderText("dd/mm/aaaa");

    fireEvent.change(data, { target: { value: ddmmaaaa(dia(-6)) } });
    fireEvent.click(screen.getByRole("button", { name: "Incluir" }));
    await screen.findByText(/não pode ser antes do início do Período aberto/);
    expect(apiFetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);

    fireEvent.change(data, { target: { value: ddmmaaaa(dia(-5)) } });
    fireEvent.click(screen.getByRole("button", { name: "Incluir" }));
    await waitFor(() => expect(apiFetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const envio = apiFetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(defined(envio, "the call")[1].body)).toEqual({ codigoLoja: 1, produtoId: "guid-1", quantidade: 5, validade: "2027-08", abrangenciaEm: dia(-5) });
  });

  it("com a Permission de Baixas, ajusta a data de abrangência na edição e só envia a data se ela mudou", async () => {
    contexto = { ...contextoEstoque, podeBaixas: true, inclusaoRetroativa: { inicio: dia(-5), hoje: dia(0) }, periodos: [{ id: "p1", name: "Atual", startDate: dia(-5), endDate: dia(10), status: "open" }] };
    itens = [item({ abrangenciaEm: new Date().toISOString() })];
    renderizar();
    await screen.findByRole("cell", { name: "DIPIRONA 500MG" });
    fireEvent.click(screen.getByRole("button", { name: "Editar DIPIRONA 500MG" }));
    const data = (await screen.findByPlaceholderText("dd/mm/aaaa")) as HTMLInputElement;
    expect(data.value).toBe(dia(0).split("-").reverse().join("/"));
    fireEvent.change(data, { target: { value: ddmmaaaa(dia(-3)) } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(apiFetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const envio = apiFetch.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(defined(envio, "the call")[1].body)).toEqual({ quantidade: 3, validade: "2027-06", abrangenciaEm: dia(-3), version: 1 });
  });
});
