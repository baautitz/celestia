// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiProvider } from "@platform/ui/imperative/provider";
import { HeaderActionsProvider, useHeaderActions } from "@platform/ui/context/header-actions";
import { PontualidadePage } from "./pontualidade-page";
vi.mock("@platform/ui/contracts/web-services", async () => (await import("./periodo-teste")).servicosFalsos);

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@platform/ui/lib/api", async (original) => ({ ...(await original<typeof import("@platform/ui/lib/api")>()), apiFetch }));

const periodo = { id: "p-abril", name: "Abril", startDate: "2027-04-01", endDate: "2027-04-30", status: "open" };
const lojas = [{ codigo: 1, nome: "Centro" }];
const ana = { codigoColaborador: 7, nome: "ANA SOUZA", usuario: "ana.souza", lojas: [1] };
let contexto: Record<string, unknown>;
let registros: Record<string, unknown>[] = [];
const ocorrencia = (extra: Record<string, unknown> = {}) => ({
  id: "pnt_1",
  periodoId: periodo.id,
  codigoColaborador: 7,
  nomeColaborador: "ANA SOUZA",
  codigoLoja: 1,
  tipo: "atraso",
  data: "2027-04-10",
  minutos: 15,
  observacao: "Trânsito",
  version: 1,
  criadoEm: "2027-04-10T12:00:00.000Z",
  ...extra,
});

beforeEach(() => {
  registros = [];
  contexto = { podeVer: true, podeGerenciar: true, todasAsLojas: false, vinculado: true, periodos: [periodo], lojas, lojasGerenciadas: lojas };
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
    if (url.endsWith("/colaboradores")) return [ana];
    if (init?.method === "POST") {
      const nova = ocorrencia(JSON.parse(String(init.body)));
      registros = [nova];
      return nova;
    }
    return registros;
  });
});
afterEach(cleanup);

const HeaderSlot = () => <>{useHeaderActions().actions}</>;

const renderizar = () =>
  render(
    <UiProvider>
      <HeaderActionsProvider>
        <HeaderSlot />
        <PontualidadePage />
      </HeaderActionsProvider>
    </UiProvider>,
    { wrapper: MemoryRouter },
  );

describe("PontualidadePage", () => {
  it("mostra só as abas que a Permission libera", async () => {
    contexto = { ...contexto, podeGerenciar: false };
    renderizar();
    expect(await screen.findByRole("tab", { name: "Minha Pontualidade" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Pontualidade da Filial" })).toBeNull();
  });

  it("o Colaborador vê suas ocorrências de Pontualidade", async () => {
    registros = [ocorrencia(), ocorrencia({ id: "pnt_2", tipo: "falta", minutos: null, observacao: "Sem aviso" })];
    renderizar();
    expect(await screen.findByRole("cell", { name: "Trânsito" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "15 min" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Falta" })).toBeTruthy();
  });

  it("o gestor lança uma ocorrência de Pontualidade", async () => {
    contexto = { ...contexto, podeVer: false };
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: "Nova ocorrência" }));
    const campo = await screen.findByLabelText("Colaborador");
    fireEvent.input(campo, { target: { value: "ana.souza" }, inputType: "insertText" });
    fireEvent.click(await screen.findByRole("option", { name: "7 · ANA SOUZA (ana.souza)" }));
    fireEvent.change(screen.getByPlaceholderText("dd/mm/aaaa"), { target: { value: "10/04/2027" } });
    fireEvent.change(screen.getByLabelText("Minutos de atraso (opcional)"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(await screen.findByRole("cell", { name: "ANA SOUZA" })).toBeTruthy();
  });
});
