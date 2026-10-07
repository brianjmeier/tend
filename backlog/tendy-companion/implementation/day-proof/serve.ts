import assert from "node:assert/strict"
import { createServer as reservePort } from "node:net"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createServer } from "vite"
import { installDayFixture } from "./fixture"

const repo = resolve(import.meta.dir, "../../../..")
const manifestPath = process.argv[2]
assert.ok(manifestPath, "Pass a fresh verify-tend serve manifest")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const evidence = join(manifest.evidence, "day-proof")
await mkdir(evidence, { recursive: true })
const json = (name: string, value: unknown) => writeFile(join(evidence, name), JSON.stringify(value, null, 2) + "\n")
const helper = join(repo, ".agents/skills/verify-tend/helpers/verify-tend.ts")
async function invoke(args: string[]) {
  const environment = { ...process.env }
  delete environment.TEND_SESSION_TOKEN
  const command = [process.execPath, helper, ...args]
  const child = Bun.spawn(command, { env: environment, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  await json(`invocation-${crypto.randomUUID()}.json`, { command, stdout, stderr, code })
  assert.equal(code, 0, stderr)
  return JSON.parse(stdout)
}
await invoke(["doctor", manifestPath])
const fixture = await installDayFixture({ sourceDirectory: join(manifest.scratch, "day-proof-source"), stateHome: join(manifest.scratch, "day-state"), runtimeExecutable: process.execPath })
const load = await invoke(["call", manifestPath, "stations.load", JSON.stringify({ requestId: crypto.randomUUID(), source: { machine: "local", directory: fixture.sourceDirectory }, destinationName: "day", operation: { kind: "create" } })])
await json("load-receipt.json", load)
assert.equal(load.viewStatus, "built")
const reservation = reservePort()
await new Promise<void>((resolve, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", resolve) })
const port = (reservation.address() as { port: number }).port
await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()))
const server = await createServer({
  configFile: join(repo, "apps/desktop/vite.config.ts"), root: resolve(import.meta.dir, ".."), cacheDir: join(evidence, "vite-cache"),
  server: { host: "127.0.0.1", port, strictPort: true, proxy: { "/v1": { target: { socketPath: manifest.socket, host: "tend.local", port: 0 } } }, fs: { allow: [repo] } },
})
try {
  await server.listen()
  const browserUrl = new URL("live-view-browser.html", server.resolvedUrls!.local[0]).href
  const receipt = { ...fixture, browserUrl, manifestPath: resolve(manifestPath), evidence, pid: process.pid, load }
  await json("fixture.json", receipt)
  console.log(`Day fixture: ${join(evidence, "fixture.json")}`)
  console.log(`Desktop renderer: ${browserUrl}`)
  await new Promise<void>(resolve => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve) })
} finally { await server.close(); await json("fixture-server-cleanup.json", { closed: true }) }
