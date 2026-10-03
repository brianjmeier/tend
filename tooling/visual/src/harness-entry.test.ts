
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

const createHarnessServer = (config: typeof desktopConfig | typeof mobileConfig): Promise<ViteDevServer> =>
  createServer({
    ...config,
    configFile: false,
    server: { ...config.server, middlewareMode: true, ws: false },
    appType: "custom",
    logLevel: "silent",
  })

const scriptUrls = (html: string): string[] =>
  [...html.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/g)].map((match) => match[1]!)
const importedUrls = (code: string): string[] => [
  ...[...code.matchAll(/(?:^|[;\s])import\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]!),
]
const mightNameEntry = (url: string): boolean => /\/visual\.tsx(?:\?|$)/.test(url)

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
      expect(urls[0]).toBe(`/@fs${entryFile}`)
    } finally {
      await server.environments.client.waitForRequestsIdle()
      await server.close()
    }
  }, 30_000)
})
