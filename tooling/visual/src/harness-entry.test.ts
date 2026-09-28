/**
 * The harness mounts the app once. The browser knows a module by its URL,
 * and the code Vite serves for the entry names the entry by the URL Vite
 * resolved it to: React Refresh's footer imports the module's own exports
 * that way (`/@fs/…/visual.tsx`). A page that loads the entry under any
 * other URL — a path alias such as `/tooling/visual/src/visual.tsx`, an
 * absolute src — has the browser fetch and run it twice, as two modules.
 * Two `TendApp`s then mount on one root; the first is orphaned with its
 * effects alive, so a failed view's cue it reported never leaves the rail,
 * and the fake client's counted fetches are spent twice (UX-09's evidence
 * was wrong for exactly this). Each harness page is driven through its own
 * Vite server here the way the browser drives it, and every URL the browser
 * would fetch the entry by is collected: there must be exactly one.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, test } from "bun:test"
import { createServer, type ViteDevServer } from "vite"
import desktopConfig from "../../../apps/desktop/vite.config"
import mobileConfig from "../../../apps/mobile/web/vite.config"

const root = join(import.meta.dir, "../../..")
const entryFile = join(root, "tooling/visual/src/visual.tsx")

const pages = [
  { page: "apps/desktop/visual.html", config: desktopConfig },
  { page: "apps/mobile/web/visual.html", config: mobileConfig },
]

/** Start from the platform's authored config without Vite's shared temporary
 *  config bundle, which is removed when the server closes. */
const createHarnessServer = (config: typeof desktopConfig | typeof mobileConfig): Promise<ViteDevServer> =>
  createServer({
    ...config,
    configFile: false,
    server: { ...config.server, middlewareMode: true, ws: false },
    appType: "custom",
    logLevel: "silent",
  })

/** The module URLs a served page or module makes the browser fetch: the
 *  page's module scripts, and the import specifiers Vite has already
 *  rewritten to the URLs it serves them under. */
const scriptUrls = (html: string): string[] =>
  [...html.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/g)].map((match) => match[1]!)
const importedUrls = (code: string): string[] => [
  ...[...code.matchAll(/(?:^|[;\s])import\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]!),
]
const mightNameEntry = (url: string): boolean => /\/visual\.tsx(?:\?|$)/.test(url)

/** Every URL by which the browser, loading `page` from `server`, fetches
 *  the harness entry — from the page itself and from the entry's own
 *  served code. */
const entryUrlsReached = async (server: ViteDevServer, page: string): Promise<string[]> => {
  const client = server.environments.client
  const html = await server.transformIndexHtml("/visual.html", readFileSync(join(root, page), "utf8"))
  const seen = new Set<string>()
  const reached = new Set<string>()
  const visit = async (url: string): Promise<void> => {
    if (seen.has(url)) return
    seen.add(url)
    const served = await client.transformRequest(url)
    if (served === null) return
    const module = await client.moduleGraph.getModuleByUrl(url)
    const isEntry = module?.file === entryFile
    if (isEntry) reached.add(url)
    /* The page proxy can name the entry. The entry's Refresh footer can
       name it again; its thousands of other imports cannot. */
    const imports = importedUrls(served.code)
    if (url.includes("html-proxy")) for (const next of imports) await visit(next)
    if (isEntry) for (const next of imports.filter(mightNameEntry)) await visit(next)
  }
  for (const url of scriptUrls(html).filter((url) => url.includes("html-proxy") || mightNameEntry(url))) await visit(url)
  return [...reached]
}

describe("the visual harness entry", () => {
  test.each(pages)("$page is fetched by the browser under one URL, so Vite serves it as one module", async ({ page, config }) => {
    const server = await createHarnessServer(config)
    try {
      const urls = await entryUrlsReached(server, page)
      expect(urls).toHaveLength(1)
      /* The one URL is the file's own, not an alias that could drift from it. */
      expect(urls[0]).toBe(`/@fs${entryFile}`)
    } finally {
      await server.environments.client.waitForRequestsIdle()
      await server.close()
    }
  // Vite transforms remain outcome-checked; this is only a stalled-runner cap.
  }, 30_000)
})
