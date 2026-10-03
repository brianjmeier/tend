import { resolve } from "node:path"
import http from "node:http"

const repo = process.env.TEND_REPO
if (!repo) throw new Error("set TEND_REPO")
if (!process.env.TEND_LIVE_SOCKET) throw new Error("set TEND_LIVE_SOCKET")
const port = Number(process.argv[2] ?? 5174)
const { createServer } = await import(resolve(repo, "node_modules/vite/dist/node/index.js"))

const liveEntry = resolve(repo, "packages/renderer/src/shell/live.tsx")
const socketPath = process.env.TEND_LIVE_SOCKET
const forward = (req, res) => {
  const upstream = http.request(
    { socketPath, path: req.url, method: req.method, agent: false, headers: { ...req.headers, host: "tend.local" } },
    (answer) => { res.writeHead(answer.statusCode ?? 502, answer.headers); answer.pipe(res) },
  )
  upstream.on("error", (error) => { if (!res.headersSent) res.writeHead(502); res.end(String(error.code ?? error)) })
  res.on("close", () => upstream.destroy())
  const chunks = []
  req.on("data", (chunk) => chunks.push(chunk))
  req.on("end", () => upstream.end(Buffer.concat(chunks)))
}
const liveRoute = {
  name: "tend-live-route",
  configureServer(server) {
    server.middlewares.use((req, res, next) => ((req.url ?? "").startsWith("/v1/") ? forward(req, res) : next()))
    server.middlewares.use(async (req, res, next) => {
      const path = (req.url ?? "").split("?")[0]
      if (path !== "/live.html") return next()
      const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" /><title>Tend live</title></head>
<body><div id="root"></div><script type="module" src="/@fs${liveEntry}"></script></body></html>`
      res.setHeader("content-type", "text/html")
      res.end(await server.transformIndexHtml(req.url, html))
    })
  },
}

const server = await createServer({
  configFile: resolve(repo, "apps/desktop/vite.config.ts"),
  plugins: [liveRoute],
  server: { host: "127.0.0.1", port, strictPort: true, fs: { allow: [repo] } },
  clearScreen: false,
})
await server.listen()
console.log(`live harness: http://127.0.0.1:${port}/live.html  ->  ${process.env.TEND_LIVE_SOCKET}`)
