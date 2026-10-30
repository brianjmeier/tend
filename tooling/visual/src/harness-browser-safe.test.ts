
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createServer, type UserConfig, type ViteDevServer } from "vite"

const root = join(import.meta.dir, "../../..")
const pages = [
  { platform: "desktop", page: "apps/desktop/visual.html", config: "../../../apps/desktop/vite.config" },
  { platform: "mobile", page: "apps/mobile/web/visual.html", config: "../../../apps/mobile/web/vite.config" },
]
const BROWSER_EXTERNAL = "__vite-browser-external"
const SERVER_BOUND_MS = 120_000
const GRAPH_BOUND_MS = 300_000

const createHarnessServer = (config: UserConfig): Promise<ViteDevServer> =>
  createServer({
    ...config,
    configFile: false,
    server: { ...config.server, middlewareMode: true, ws: false, watch: null },
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: "silent",
  })

const importedUrls = (code: string): string[] => [
  ...[...code.matchAll(/(?:^|[;\s])import\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/(?:^|[;\s])export\s+(?:[^"';]*?\sfrom\s+)["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]!),
]

const isOwnModule = (url: string): boolean => url.startsWith("/") &&
  !url.startsWith("/@vite/") && !url.includes("/node_modules/")

const chainOf = (url: string, parents: Map<string, string>): string[] => {
  const chain = [url]
  let at = parents.get(url)
  while (at !== undefined) {
    chain.push(at)
    at = parents.get(at)
  }
  return chain.map((link) => link.replace(`/@fs${root}/`, ""))
}

const builtinsReached = async (server: ViteDevServer, page: string): Promise<string[][]> => {
  const client = server.environments.client
  const html = await server.transformIndexHtml("/visual.html", await readFile(join(root, page), "utf8"))
  const entries = [...html.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/g)].map(match => match[1]!).filter(isOwnModule)
  if (entries.length === 0) throw new Error(`The visual harness ${page} has no module entry.`)
  const parents = new Map<string, string>()
  const seen = new Set<string>(entries)
  const reached: string[][] = []
  const queue = [...entries]
  while (queue.length > 0) {
    const url = queue.shift()!
    const served = await client.transformRequest(url)
    if (served === null) throw new Error(`The visual harness cannot load ${url}.`)
    const imports = importedUrls(served.code)
    for (const next of imports.filter((next) => !seen.has(next))) {
      seen.add(next)
      parents.set(next, url)
      if (next.includes(BROWSER_EXTERNAL)) reached.push(chainOf(next, parents))
      else if (isOwnModule(next)) queue.push(next)
    }
  }
  return reached
}

const servers = new Map<string, ViteDevServer>()

beforeAll(async () => {
  for (const { page, config } of pages) {
    const loaded: { default: UserConfig } = await import(config)
    servers.set(page, await createHarnessServer(loaded.default))
  }
}, SERVER_BOUND_MS)

afterAll(async () => {
  for (const server of servers.values()) await server.close()
}, SERVER_BOUND_MS)

describe("the visual harness bundle", () => {
  test.each(pages)("the $platform visual page resolves its full own-module graph without Node builtins", async ({ page }) => {
    const server = servers.get(page)
    if (server === undefined) throw new Error(`The visual harness server for ${page} did not start.`)
    expect(await builtinsReached(server, page)).toEqual([])
    await server.environments.client.waitForRequestsIdle()
  }, GRAPH_BOUND_MS)
})
