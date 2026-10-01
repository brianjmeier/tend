/**
 * The harness runs in a browser. A module it reaches that imports a Node
 * builtin is served by Vite as an empty `__vite-browser-external` stub, and
 * the first property read off it throws at module evaluation: the whole page
 * renders blank (a fixture reached `node:crypto` through the PRs store's
 * landing → lib/pr-items → lib/durable-file). Every module the entry reaches
 * is walked here the way the browser walks it, and none may name a builtin.
 */

import { join } from "node:path"

import { describe, expect, test } from "bun:test"
import { createServer, type ViteDevServer } from "vite"
import desktopConfig from "../../../apps/desktop/vite.config"

const root = join(import.meta.dir, "../../..")
const entryUrl = `/@fs${join(root, "tooling/visual/src/visual.tsx")}`
const BROWSER_EXTERNAL = "__vite-browser-external"

const createHarnessServer = (config: typeof desktopConfig): Promise<ViteDevServer> =>
  createServer({
    ...config,
    configFile: false,
    server: { ...config.server, middlewareMode: true, ws: false },
    appType: "custom",
    logLevel: "silent",
  })

const importedUrls = (code: string): string[] => [
  ...[...code.matchAll(/(?:^|[;\s])import\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/(?:^|[;\s])export\s+(?:[^"';]*?\sfrom\s+)["']([^"']+)["']/gm)].map((match) => match[1]!),
  ...[...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]!),
]

/* Pre-bundled dependencies and Vite's own client are not the harness's code. */
const isOwnModule = (url: string): boolean => url.startsWith("/@fs/") && !url.includes("/node_modules/")

const chainOf = (url: string, parents: Map<string, string>): string[] => {
  const chain = [url]
  let at = parents.get(url)
  while (at !== undefined) {
    chain.push(at)
    at = parents.get(at)
  }
  return chain.map((link) => link.replace(`/@fs${root}/`, ""))
}

/** Each builtin the entry reaches, with the import chain that reaches it, builtin first. */
const builtinsReached = async (server: ViteDevServer): Promise<string[][]> => {
  const client = server.environments.client
  const parents = new Map<string, string>()
  const seen = new Set<string>([entryUrl])
  const reached: string[][] = []
  const queue = [entryUrl]
  while (queue.length > 0) {
    const url = queue.shift()!
    const served = await client.transformRequest(url)
    const imports = served === null ? [] : importedUrls(served.code)
    for (const next of imports.filter((next) => !seen.has(next))) {
      seen.add(next)
      parents.set(next, url)
      if (next.includes(BROWSER_EXTERNAL)) reached.push(chainOf(next, parents))
      if (isOwnModule(next)) queue.push(next)
    }
  }
  return reached
}

describe("the visual harness bundle", () => {
  test("the desktop harness reaches no Node builtin", async () => {
    const server = await createHarnessServer(desktopConfig)
    try {
      expect(await builtinsReached(server)).toEqual([])
    } finally {
      await server.environments.client.waitForRequestsIdle()
      await server.close()
    }
  // Vite transforms remain outcome-checked; this is only a stalled-runner cap.
  }, 120_000)
})
