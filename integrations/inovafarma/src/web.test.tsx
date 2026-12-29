// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiProvider } from "@platform/ui/imperative/provider";
import { ApiError } from "@platform/ui/lib/api";
import { VendasComissoesPage } from "./web";
// O seletor de Período vira um <select> nativo para os testes trocarem de Período.
vi.mock("@platform/ui/contracts/web-services", async () => {
  const { servicosFalsos } = await import("./periodo-teste");
  const servico = servicosFalsos.useWebService();
  const PeriodSelect = ({ periods, value, onChange }: { periods: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) => (
    <select aria-label="Período" value={value} onChange={(e) => onChange(e.target.value)}>
      {periods.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  );
  return { useWebService: () => ({ ...servico, PeriodSelect }) };
});

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@platform/ui/lib/api", async (original) => ({ ...(await original<typeof import("@platform/ui/lib/api")>()), apiFetch }));

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }),
  });
  apiFetch.mockReset();
});
afterEach(cleanup);

describe("Desempenho de Vendas", () => {
  it("lê os Períodos da rota do Desempenho, sem tocar em /api/closing-periods", async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (url.endsWith("/relatorios/vendas-colaborador/visualizacoes")) {
        return { periodos: [{ id: "p1", name: "Outubro", startDate: "2026-10-01", endDate: "2026-10-31", status: "open" }], visualizacoes: [{ id: "geral", lojas: [] }] };
      }
      return { resumo: null, colaboradores: [] };
    });
    render(<UiProvider><VendasComissoesPage /></UiProvider>, { wrapper: MemoryRouter });
    expect((await screen.findAllByText(/Outubro/)).length).toBeGreaterThan(0);
    expect(apiFetch.mock.calls.map(([url]) => url)).not.toContain("/api/closing-periods");
    expect(screen.queryByText(/Não foi possível carregar/)).toBeNull();
  });

  it("avisa na tela quando os Períodos e as Visualizações não carregam", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    apiFetch.mockRejectedValue(new ApiError("Sem permissão", 403));
    render(<UiProvider><VendasComissoesPage /></UiProvider>, { wrapper: MemoryRouter });
    expect(await screen.findByText(/Não foi possível carregar os Períodos de Fechamento e as Visualizações: Sem permissão/)).toBeDefined();
    expect(screen.queryByText("Nenhum Período de Fechamento cadastrado na plataforma.")).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("filtra pelos Colaboradores da Filial escolhida, e o filtro some ao voltar para Todas as Filiais", async () => {
    const periodos = [{ id: "p1", name: "Outubro", startDate: "2026-10-01", endDate: "2026-10-31", status: "open" }];
    const resumo = { totalVendasGeral: 1, totalLiquidoGeral: 0, totalBrutoGeral: 0, totalDescontoGeral: 0, totalCmvGeral: 0, descontoPercentGeral: 0, cmvPercentGeral: 0, cadastroPercentGeral: 0, totalColaboradores: 0, colunas: [] };
    apiFetch.mockImplementation(async (url: string) =>
      url.endsWith("/visualizacoes") ? { periodos, visualizacoes: [{ id: "geral", lojas: [{ codigoEmpresa: 2, nome: "Centro" }] }] } : { resumo, colaboradores: [] },
    );
    const consultas = () =>
      apiFetch.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/relatorios/vendas-colaborador?")).map((url) => new URL(url, "http://x").searchParams);
    const escolher = async (atual: string, opcao: string) => {
      fireEvent.click(screen.getAllByRole("combobox").find((c) => c.textContent?.includes(atual)) as HTMLElement);
      const item = await screen.findByRole("option", { name: opcao });
      // O Select só aceita o clique em um item destacado, e o destaque vem do movimento do mouse.
      fireEvent.mouseMove(item);
      fireEvent.click(item);
    };
    render(<UiProvider><VendasComissoesPage /></UiProvider>, { wrapper: MemoryRouter });
    await waitFor(() => expect(consultas().length).toBeGreaterThan(0));
    expect(screen.queryByText("Filtrar por")).toBeNull();

    await escolher("Todas as Filiais", "2 - Centro");
    await waitFor(() => expect(consultas().at(-1)?.get("codigoEmpresa")).toBe("2"));
    expect(consultas().at(-1)?.get("filtrarPor")).toBeNull();

    apiFetch.mockClear();
    await escolher("Vendas da Filial", "Colaboradores da Filial");
    await waitFor(() => expect(consultas().at(-1)?.get("filtrarPor")).toBe("colaboradores"));
    expect(consultas().at(-1)?.get("codigoEmpresa")).toBe("2");
    expect((await screen.findAllByText(/Colaboradores de Centro, vendas em todas as Filiais/)).length).toBeGreaterThan(0);

    await escolher("Centro", "Todas as Filiais");
    await waitFor(() => expect(screen.queryByText("Filtrar por")).toBeNull());
    expect(consultas().at(-1)?.get("filtrarPor")).toBeNull();
  });

  describe("filtro de Datas", () => {
    const periodos = [
      { id: "p2", name: "Novembro", startDate: "2026-11-01", endDate: "2026-11-30", status: "closed" },
      { id: "p1", name: "Outubro", startDate: "2026-10-01", endDate: "2026-10-31", status: "closed" },
    ];
    const resumo = { totalVendasGeral: 1, totalLiquidoGeral: 0, totalBrutoGeral: 0, totalDescontoGeral: 0, totalCmvGeral: 0, descontoPercentGeral: 0, cmvPercentGeral: 0, cadastroPercentGeral: 0, totalColaboradores: 0, colunas: [] };
    const consultas = () =>
      apiFetch.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.includes("/relatorios/vendas-colaborador?"))
        .map((url) => { const q = new URL(url, "http://x").searchParams; return `${q.get("dataInicio")}..${q.get("dataFim")}`; });

    beforeEach(() => {
      apiFetch.mockImplementation(async (url: string) =>
        url.endsWith("/visualizacoes") ? { periodos, visualizacoes: [{ id: "geral", lojas: [] }] } : { resumo, colaboradores: [] },
      );
    });

    it("parte das datas do Período e compara com o Período anterior", async () => {
      render(<UiProvider><VendasComissoesPage /></UiProvider>, { wrapper: MemoryRouter });
      await waitFor(() => expect(consultas()).toEqual(["2026-11-01..2026-11-30", "2026-10-01..2026-10-31"]));
      expect((screen.getByPlaceholderText("dd/mm/aaaa - dd/mm/aaaa") as HTMLInputElement).value).toBe("01/11/2026 - 30/11/2026");
      expect(screen.getAllByText("Fechado").length).toBeGreaterThan(0);
    });

    it("datas escolhidas consultam só o intervalo, sem a comparação; Voltar ao Período e trocar de Período voltam às datas dele", async () => {
      render(<UiProvider><VendasComissoesPage /></UiProvider>, { wrapper: MemoryRouter });
      await waitFor(() => expect(consultas()).toHaveLength(2));
      apiFetch.mockClear();

      fireEvent.change(screen.getByPlaceholderText("dd/mm/aaaa - dd/mm/aaaa"), { target: { value: "05/11/2026 - 12/11/2026" } });
      await waitFor(() => expect(consultas()).toEqual(["2026-11-05..2026-11-12"]));
      expect(await screen.findByText(/Vendas consolidadas de 05\/11\/2026 até 12\/11\/2026/)).toBeDefined();
      expect(screen.queryByText("Fechado")).toBeNull();
      expect(screen.getAllByText("Datas personalizadas").length).toBeGreaterThan(0);
      apiFetch.mockClear();

      fireEvent.click(screen.getAllByRole("button", { name: "Voltar ao Período" })[0] as HTMLElement);
      await waitFor(() => expect(consultas()).toEqual(["2026-11-01..2026-11-30", "2026-10-01..2026-10-31"]));
      expect((screen.getByPlaceholderText("dd/mm/aaaa - dd/mm/aaaa") as HTMLInputElement).value).toBe("01/11/2026 - 30/11/2026");
      expect(screen.queryByText("Datas personalizadas")).toBeNull();

      fireEvent.change(screen.getByPlaceholderText("dd/mm/aaaa - dd/mm/aaaa"), { target: { value: "05/11/2026 - 12/11/2026" } });
      await waitFor(() => expect(screen.getAllByText("Datas personalizadas").length).toBeGreaterThan(0));
      apiFetch.mockClear();

      fireEvent.change(screen.getByLabelText("Período"), { target: { value: "p1" } });
      await waitFor(() => expect(consultas()).toEqual(["2026-10-01..2026-10-31"]));
      expect((screen.getByPlaceholderText("dd/mm/aaaa - dd/mm/aaaa") as HTMLInputElement).value).toBe("01/10/2026 - 31/10/2026");
    });
  });
});
