import { readFileSync } from "node:fs"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type ProxyOptions } from "vite"

const proxies = (daemon: ReturnType<typeof daemonOf>): Record<string, ProxyOptions> =>
  daemon.kind === "ready" ? { "/v1": proxyTo(daemon.socket, daemon.credential) } : {}

import { bearerOf, daemonOf } from "./proxy"

const root = new URL("./", import.meta.url).pathname
const next = new URL("../../", import.meta.url).pathname
const repository = new URL("../../../", import.meta.url).pathname

const PORT = 5299

const proxyTo = (socket: string, credential: string): ProxyOptions => ({
  target: { socketPath: socket, host: "tend.local", port: 0 } as never,
  configure: (proxy) =>
    proxy.on("proxyReq", (request) => {
      request.removeHeader("authorization")
      const text = readCredential(credential)
      if (text !== null) request.setHeader("authorization", bearerOf(text))
    }),
})

const readCredential = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

export default defineConfig(({ command }) => {
  const daemon = daemonOf(process.env)
  if (command === "serve" && daemon.kind === "refused") throw new Error(`next/apps/app will not start:\n${daemon.why}`)
  return {
    root,
    cacheDir: `${repository}.cache/vite/next-app`,
    publicDir: `${root}public`,
    plugins: [tailwindcss(), react()],
    server: {
      port: PORT,
      strictPort: true,
      fs: { strict: true, allow: [next, `${repository}node_modules`] },
      proxy: proxies(daemon),
    },
  }
})
