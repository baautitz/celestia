import { redirectDocument, type LoaderFunctionArgs, type ShouldRevalidateFunctionArgs } from "react-router-dom";
import { hasOpenWork } from "@platform/ui/adapters/leave-guard";
import { api } from "./api-client";

/**
 * Atualização transparente do SPA. A versão é o endereço do script de entrada no `index.html`: o hash dele muda quando
 * qualquer arquivo do build muda, sem precisar de um identificador à parte.
 */

const CHECK_EVERY_MS = 5 * 60_000;
/** Voltar para a aba confere de novo, no máximo uma vez neste intervalo. */
const MIN_CHECK_GAP_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5_000;
/** Uma falha logo depois de uma recarga quer dizer que recarregar não resolve. */
const RELOAD_GUARD_MS = 60_000;
const RELOAD_KEY = "celestia:screen-reload-at";

let newVersionAvailable = false;

function entryScript(doc: Document): string | null {
  return doc.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;
}

/** O script de entrada da versão que está no servidor; `null` sem rede ou se a resposta não for o SPA. */
async function fetchServerVersion(): Promise<string | null> {
  try {
    const res = await fetch("/", { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) return null;
    return entryScript(new DOMParser().parseFromString(await res.text(), "text/html"));
  } catch {
    return null;
  }
}

/** Confere se o servidor tem outra versão: ao voltar para a aba e de tempos em tempos com ela visível. Devolve como parar. */
export function watchForNewVersion(): () => void {
  const running = entryScript(document);
  let lastCheck = Date.now();

  const check = async () => {
    if (document.visibilityState !== "visible" || Date.now() - lastCheck < MIN_CHECK_GAP_MS) return;
    lastCheck = Date.now();
    const available = await fetchServerVersion();
    if (!available) return;
    // Volta a `false` se o servidor voltou para a versão que está rodando aqui.
    newVersionAvailable = available !== running;
  };
  const onCheck = () => void check();

  const timer = setInterval(onCheck, CHECK_EVERY_MS);
  document.addEventListener("visibilitychange", onCheck);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onCheck);
    newVersionAvailable = false;
  };
}

/**
 * Parte da rota raiz que troca de versão: com uma versão nova no servidor, mudar de página carrega o documento inteiro
 * em vez de navegar pelo SPA. O roteador só chega aqui depois de `useLeaveGuard` liberar a saída; com janela aberta,
 * alteração não salva ou requisição em andamento, navega normalmente e a troca fica para a próxima mudança de página.
 */
export const versionSwitchRoute = {
  id: "app",
  shouldRevalidate: ({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs): boolean =>
    newVersionAvailable && currentUrl.pathname !== nextUrl.pathname && !hasOpenWork() && !api.isBusy(),
  loader: ({ request }: LoaderFunctionArgs) => {
    const { pathname, search } = new URL(request.url);
    return redirectDocument(pathname + search);
  },
};

const screenLoadErrors = new WeakSet<Error>();

/** Anota as falhas ao baixar o código de uma tela, para distingui-las de um erro da própria tela. Só existem no build. */
export function trackScreenLoadErrors(): () => void {
  const onError = (event: VitePreloadErrorEvent) => {
    screenLoadErrors.add(event.payload);
  };
  window.addEventListener("vite:preloadError", onError);
  return () => window.removeEventListener("vite:preloadError", onError);
}

export function isScreenLoadError(error: unknown): boolean {
  return error instanceof Error && screenLoadErrors.has(error);
}

/** Registra a recarga; `false` se outra acabou de acontecer (ou se não há como registrar, e o laço seria possível). */
function claimReload(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/** Espera as requisições em andamento (ex.: uma gravação da tela anterior) para a recarga não as interromper. */
async function waitForRequests(): Promise<boolean> {
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;
  while (api.isBusy() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
  return !api.isBusy();
}

/**
 * O código da tela não baixou, em geral porque uma versão nova tirou o arquivo do servidor: recarrega a página na rota
 * atual. Devolve `false`, sem recarregar, se o servidor não responde, se recarregar agora há pouco não resolveu ou se
 * há trabalho aberto.
 */
export async function reloadForMissingScreen(reload: () => void = () => window.location.reload()): Promise<boolean> {
  if (!(await fetchServerVersion())) return false;
  if (!(await waitForRequests()) || hasOpenWork() || !claimReload()) return false;
  reload();
  return true;
}
