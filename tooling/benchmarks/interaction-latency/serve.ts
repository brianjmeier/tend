import assert from "node:assert/strict"
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import { openWorld, closeWorlds } from "../../../tests/acceptance/world"

const repo = resolve(import.meta.dir, "../../..")
const evidence = Bun.argv[2]!
const mode = Bun.argv[3] ?? "production"
const world = await openWorld()
let server: ReturnType<typeof Bun.serve> | undefined
try {
  const fixture = join(world.root, "fixture-pi.ts")
  const source = (await readFile(join(repo, "tests/acceptance/agents/fake-pi.ts"), "utf8"))
    .replaceAll('id: "fake/fake-pi"', 'id: "fake-pi"').replace('id: `${String(command.provider ?? "fake")}/${modelId}`', 'id: modelId')
  await writeFile(fixture, source)
  const executable = join(world.root, "fixture-pi")
  const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
  await writeFile(executable, `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(fixture)} "$@"\n`)
  await chmod(executable, 0o700)
  const station = join(world.stationsRoot, "latency")
  await mkdir(station)
  await writeFile(join(station, "tend.station.ts"), `
import { defineStation, local } from "tend"
import { pi } from "tend/agents"
import { tmux } from "tend/terminals"
const { modelDiscovery, ...base } = pi({ executable: ${JSON.stringify(executable)} })
const agent = (id, label) => ({ ...base, id, label, modelCatalog: async () => ({ rows: [{ value: "fake/fake-pi", provider: "fake", id: "fake-pi", name: "Fixture model" }], updatedAt: new Date().toISOString(), stale: false, selectable: true }) })
export default defineStation({ starterBoard: "blank", childRoles: [], id: "latency", title: "Latency lab", machine: local({ terminal: tmux(), agent: agent("fixture-a", "Fixture A"), agents: [agent("fixture-b", "Fixture B")] }),
  actions: { start: { description: "Start an isolated latency fixture", access: "user", input: { name: "string", prompt: "string" },
    async run(tend, input) { return tend.sessions.spawn({ displayName: input.name, conversation: { keepAlive: false, prompt: input.prompt } }) } },
    ask: { description: "Prepare a durable request fixture", access: "user", input: { id: "string" }, async run(tend, input) { return tend.requests.open({ id: input.id, to: "receiver", kind: "latency", input: { goal: "Measure request refusal feedback" } }) } } }
})`)
  for (const [id, title] of [["notes", "Notes lab"], ["receiver", "Request receiver"]]) {
    await mkdir(join(world.stationsRoot, id))
    await writeFile(join(world.stationsRoot, id, "tend.station.ts"), `import { defineStation, local } from "tend"; import { tmux } from "tend/terminals"; export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)}, machine: local({ terminal: tmux() }) })`)
  }
  await world.host.tick()
  const health = await (await fetch("http://tend.local/v1/health", { unix: world.socketPath } as never)).json()
  const { build } = await import("vite")
  const outDir = join(evidence, "build")
  if (mode === "production") {
    await build({ configFile: join(repo, "apps/desktop/vite.config.ts"), root: import.meta.dir, logLevel: "warn",
      build: { outDir, emptyOutDir: true, sourcemap: true, minify: true } })
  } else {
    throw new Error("Use the production build for the committed latency audit; development profiling is a separate diagnostic.")
  }
  const mime: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml" }
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 60, async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/v1/")) return fetch(`http://tend.local${url.pathname}${url.search}`, {
      unix: world.socketPath, method: request.method, headers: request.headers,
      ...(request.method === "GET" ? {} : { body: await request.arrayBuffer() }), signal: request.signal,
    } as never)
    const file = resolve(outDir, `.${url.pathname === "/" ? "/index.html" : url.pathname}`)
    if (!file.startsWith(outDir + "/")) return new Response("Missing", { status: 404 })
    const data = Bun.file(file)
    if (!await data.exists()) return new Response("Missing", { status: 404 })
    return new Response(data, { headers: { "content-type": mime[extname(file)] ?? "application/octet-stream" } })
  } })
  const manifest = { pid: process.pid, url: `http://127.0.0.1:${server.port}/`, socket: world.socketPath, scratch: world.root, evidence, mode,
    buildId: health.buildId, daemonInstanceId: health.daemonInstanceId }
  await writeFile(join(evidence, "launch.json"), JSON.stringify(manifest, null, 2))
  assert.equal(health.status, "ready")
  console.log(JSON.stringify(manifest))
  await new Promise<void>(resolve => { process.once("SIGTERM", resolve); process.once("SIGINT", resolve) })
} finally {
  await server?.stop(true)
  await closeWorlds()
  const scratchRemoved = !await Bun.file(join(world.root, "state/state-document.json")).exists()
  await writeFile(join(evidence, "cleanup.json"), JSON.stringify({ scratchRemoved, socketRemoved: !await Bun.file(world.socketPath).exists() }, null, 2))
}
