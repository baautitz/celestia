// @vitest-environment jsdom
import { Suspense } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider, Route, Routes } from "react-router-dom";
import { useLeaveGuard } from "@platform/ui/adapters/leave-guard";
import { UiProvider } from "@platform/ui/imperative/provider";
import { Text } from "@platform/ui/components/layout";
import { ScreenLoadBoundary } from "@/components/ScreenLoadBoundary";
import { api } from "./api-client";
import { lazyPage } from "./lazy-page";
import { reloadForMissingScreen, trackScreenLoadErrors, versionSwitchRoute, watchForNewVersion } from "./app-version";

const page = (hash: string) => `<!doctype html><html><head><script type="module" src="/assets/index-${hash}.js"></script></head></html>`;
const serve = (hash: string) => vi.fn(async () => new Response(page(hash)));

/** Uma janela aberta, como o host das janelas a marca no documento. */
function openWindow() {
  const el = document.createElement("div");
  el.setAttribute("data-window", "window-1");
  document.body.append(el);
}

beforeEach(() => {
  document.head.innerHTML = '<script type="module" src="/assets/index-antigo.js"></script>';
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reloadForMissingScreen", () => {
  it("recarrega uma vez e não entra em laço se a recarga não resolveu", async () => {
    vi.stubGlobal("fetch", serve("novo"));
    const reload = vi.fn();
    expect(await reloadForMissingScreen(reload)).toBe(true);
    expect(await reloadForMissingScreen(reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("volta a recarregar numa atualização posterior", async () => {
    vi.stubGlobal("fetch", serve("novo"));
    const reload = vi.fn();
    await reloadForMissingScreen(reload);
    const later = Date.now() + 61_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    expect(await reloadForMissingScreen(reload)).toBe(true);
  });

  it("não recarrega sem rede, nem gasta a tentativa", async () => {
    const reload = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    expect(await reloadForMissingScreen(reload)).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Bad Gateway", { status: 502 })));
    expect(await reloadForMissingScreen(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", serve("novo"));
    expect(await reloadForMissingScreen(reload)).toBe(true);
  });

  it("não recarrega com uma janela aberta", async () => {
    vi.stubGlobal("fetch", serve("novo"));
    openWindow();
    const reload = vi.fn();
    expect(await reloadForMissingScreen(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("ScreenLoadBoundary", () => {
  function mount(error: Error) {
    // O Vite avisa da falha antes de o import rejeitar.
    const Broken = lazyPage<"Tela">(async () => {
      window.dispatchEvent(Object.assign(new Event("vite:preloadError"), { payload: error }));
      throw error;
    }, "Tela");
    const Fine = () => <Text>outra tela</Text>;
    const router = createMemoryRouter([
      {
        path: "*",
        element: (
          <Routes>
            {[
              { path: "/", Screen: Broken },
              { path: "/outra", Screen: Fine },
            ].map(({ path, Screen }) => (
              <Route
                key={path}
                path={path}
                element={
                  <ScreenLoadBoundary>
                    <Suspense fallback={null}>
                      <Screen />
                    </Suspense>
                  </ScreenLoadBoundary>
                }
              />
            ))}
          </Routes>
        ),
      },
    ]);
    render(<RouterProvider router={router} />);
    return router;
  }

  it("mostra o aviso com o botão quando não há como recarregar, e some ao abrir outra página", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const stop = trackScreenLoadErrors();
    const router = mount(new TypeError("Failed to fetch dynamically imported module"));
    expect(await screen.findByRole("heading", { name: "Não foi possível abrir esta tela" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeTruthy();

    await act(() => router.navigate("/outra"));
    expect(await screen.findByText("outra tela")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recarregar" })).toBeNull();
    stop();
  });

  it("não esconde um erro que não é de carregamento da tela", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mount(new Error("defeito da tela"));
    expect(await screen.findByText(/defeito da tela/, { selector: "h3" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recarregar" })).toBeNull();
  });
});

describe("troca de versão na navegação", () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());

  /** O carregamento do documento é do navegador: aqui o loader só registra para onde ele iria. */
  function mount(pending = false) {
    const documentLoads: string[] = [];
    const Guarded = () => {
      useLeaveGuard(pending);
      return null;
    };
    const router = createMemoryRouter(
      [
        {
          ...versionSwitchRoute,
          loader: (args) => {
            documentLoads.push(versionSwitchRoute.loader(args).headers.get("Location") ?? "");
            return null;
          },
          path: "*",
          element: (
            <UiProvider>
              <Guarded />
            </UiProvider>
          ),
        },
      ],
      { initialEntries: ["/a"], hydrationData: { loaderData: { [versionSwitchRoute.id]: null } } },
    );
    render(<RouterProvider router={router} />);
    return { router, documentLoads };
  }

  async function returnToTab(hash: string) {
    const fetchMock = serve(hash);
    vi.stubGlobal("fetch", fetchMock);
    const start = Date.now();
    stop = watchForNewVersion();
    vi.spyOn(Date, "now").mockReturnValue(start + 120_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    return fetchMock;
  }

  it("com versão nova, mudar de página carrega o documento da página de destino", async () => {
    const { router, documentLoads } = mount();
    await returnToTab("novo");
    await act(() => router.navigate("/b?tab=x"));
    expect(documentLoads).toEqual(["/b?tab=x"]);
  });

  it("mudar só a busca da URL não troca de versão", async () => {
    const { router, documentLoads } = mount();
    await returnToTab("novo");
    await act(() => router.navigate("/a?tab=x"));
    expect(documentLoads).toEqual([]);
  });

  it("na mesma versão, navega pelo SPA", async () => {
    const { router, documentLoads } = mount();
    await returnToTab("antigo");
    await act(() => router.navigate("/b"));
    expect(documentLoads).toEqual([]);
    expect(router.state.location.pathname).toBe("/b");
  });

  it("com janela aberta ou requisição em andamento, navega pelo SPA e troca na próxima vez", async () => {
    const { router, documentLoads } = mount();
    await returnToTab("novo");
    openWindow();
    await act(() => router.navigate("/b"));
    document.querySelector("[data-window]")?.remove();
    const busy = vi.spyOn(api, "isBusy").mockReturnValue(true);
    await act(() => router.navigate("/c"));
    expect(documentLoads).toEqual([]);
    busy.mockReturnValue(false);
    await act(() => router.navigate("/d"));
    expect(documentLoads).toEqual(["/d"]);
  });

  it("com alteração não salva, pergunta antes de sair e não recarrega", async () => {
    const { router, documentLoads } = mount(true);
    await returnToTab("novo");
    act(() => void router.navigate("/b"));
    expect(await screen.findByRole("button", { name: "Descartar" })).toBeTruthy();
    expect(documentLoads).toEqual([]);
    expect(router.state.location.pathname).toBe("/a");
  });

  it("não consulta o servidor de novo logo em seguida", async () => {
    const fetchMock = await returnToTab("novo");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
