/** Where the harness comes from: the desktop vite dev server the script
 *  starts, a production build served by `vite preview` (`--prod`, so the
 *  frame numbers are not dev-build inflated), or a server already running
 *  (`--base`). Each answers with the base URL and a way to stop. */
import { build, createServer, preview } from "vite"

export type Served = {
  readonly base: string
  readonly close: () => Promise<void>
}

const trailingSlash = (url: string): string => (url.endsWith("/") ? url : `${url}/`)

export const serveGiven = (base: string): Served => ({ base: trailingSlash(base), close: async () => {} })

/** `vite --config apps/desktop/vite.config.ts` on a free loopback port. */
export const serveDev = async (repoRoot: string): Promise<Served> => {
  const server = await createServer({
    configFile: `${repoRoot}/apps/desktop/vite.config.ts`,
    server: { host: "127.0.0.1", port: 0, strictPort: false },
    logLevel: "error",
  })
  await server.listen()
  const base = server.resolvedUrls?.local[0]
  if (base === undefined) throw new Error("the dev server listens on no URL")
  return { base: trailingSlash(base), close: () => server.close() }
}

/** `vite build` of visual.html into `.cache/board-proof/dist`, then `vite preview` of it. */
export const serveProd = async (repoRoot: string, outDir: string): Promise<Served> => {
  const configFile = `${repoRoot}/apps/desktop/vite.config.ts`
  await build({
    configFile,
    logLevel: "error",
    build: { outDir, emptyOutDir: true, rollupOptions: { input: `${repoRoot}/apps/desktop/visual.html` } },
  })
  const server = await preview({
    configFile,
    logLevel: "error",
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0, strictPort: false },
  })
  const base = server.resolvedUrls?.local[0]
  if (base === undefined) throw new Error("the preview server listens on no URL")
  return { base: trailingSlash(base), close: () => server.close() }
}
