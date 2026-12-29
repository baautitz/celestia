import type { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";

/** Os arquivos de `/assets` têm o hash do conteúdo no nome: nunca mudam. O resto é conferido no servidor a cada uso. */
const HASHED_ASSET_CACHE = "public, max-age=31536000, immutable";
const REVALIDATE_CACHE = "no-cache";

/**
 * Serve o SPA compilado no mesmo endereço da API (a imagem `celestia` é um processo só). Rotas fora de `/api` que não
 * são arquivos caem no `index.html`; um `/api` desconhecido continua 404, e um arquivo de `/assets` que não existe (de
 * uma versão anterior do SPA) também. Registre depois das rotas da API.
 * `root` é relativo ao diretório de trabalho do processo.
 */
export function serveWebApp(app: Hono, root: string): void {
  const files = serveStatic({ root });
  const index = serveStatic({ root, path: "index.html" });
  const notFound = async () => undefined;

  app.get("*", async (c, next) => {
    const { path } = c.req;
    if (path === "/api" || path.startsWith("/api/")) return next();
    const isAsset = path.startsWith("/assets/");
    const file = await files(c, notFound);
    if (file) {
      file.headers.set("Cache-Control", isAsset ? HASHED_ASSET_CACHE : REVALIDATE_CACHE);
      return file;
    }
    if (isAsset) return c.text("Not Found", 404, { "Cache-Control": "no-store" });
    const page = await index(c, notFound);
    if (!page) return next();
    page.headers.set("Cache-Control", REVALIDATE_CACHE);
    return page;
  });
}
