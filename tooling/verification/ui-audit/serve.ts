import assert from "node:assert/strict"
import { lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises"
import { createServer as reservePort } from "node:net"
import { createServer as createHttpServer, type Server as HttpServer } from "node:http"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { openWorld, closeWorlds, until } from "../../../tests/acceptance/world"
import { seedAuditStations } from "./seed"
import { writeAuditBootstrap } from "./bootstrap"
import { callOwned, correctBacklogSeed } from "./publish"
import { openAuditWorld } from "./audit-world"
import { applyWaveTwoFixtures } from "./wave-two"
import { activePlatformFixture } from "./active-platform"

const repo = resolve(import.meta.dir, "../../..")
const json = async (file: string, value: unknown) => {
  await writeFile(`${file}.partial`, JSON.stringify(value, null, 2) + "\n")
  await rename(`${file}.partial`, file)
}
export type AuditManifest = { pid: number; nonce: string; url: string; socket: string; scratch: string; stations: string; state: string; evidence: string; buildId: string; daemonInstanceId: string; boundaries: string[]; renderer?: { evidence: string; sourceRoot: string } }
const exists = async (file: string) => lstat(file).then(() => true, error => { if (error.code === "ENOENT") return false; throw error })

export async function doctor(manifest: AuditManifest) {
  assert.equal(new URL(manifest.url).hostname, "127.0.0.1")
  assert.equal(manifest.buildId, TEND_BUILD_ID)
  assert.ok(manifest.socket.startsWith(manifest.scratch + "/"))
  assert.ok(manifest.stations.startsWith(manifest.scratch + "/"))
  assert.ok(manifest.state.startsWith(manifest.scratch + "/"))
  process.kill(manifest.pid, 0)
  assert.ok((await lstat(manifest.socket)).isSocket(), "The owned endpoint must be a Unix socket")
  const identity = await fetch(new URL("/__verify_tend", manifest.url), { signal: AbortSignal.timeout(5000) })
  assert.equal(identity.status, 200)
  assert.deepEqual(await identity.json(), manifest)
  const healthResponse = await fetch(new URL("/v1/health", manifest.url), { signal: AbortSignal.timeout(5000) })
  assert.equal(healthResponse.status, 200)
  const health = await healthResponse.json()
  assert.equal(health.status, "ready")
  assert.equal(health.buildId, manifest.buildId)
  assert.equal(health.daemonInstanceId, manifest.daemonInstanceId)
  assert.equal(health.protocolVersion, 1)
  return { status: "passed", manifest, health }
}

async function serve(adoptFile?: string) {
  const evidence = process.env.VERIFY_TEND_EVIDENCE!
  assert.ok(evidence, "Use the owned ui-audit wrapper")
  await mkdir(evidence, { recursive: true })
  let adopted: AuditManifest | undefined
  let renderEvidence = evidence
  let sourceRoot = repo
  let profile: { agentSettings?: boolean; gateway?: boolean } = {}
  if (adoptFile) {
    adopted = JSON.parse(await readFile(adoptFile, "utf8"))
    const owner = JSON.parse(await readFile(join(adopted!.evidence, "restart-owner.json"), "utf8"))
    assert.equal(owner.pid, adopted!.pid)
    assert.equal(owner.nonce, adopted!.nonce)
    assert.equal(owner.socket, adopted!.socket)
    assert.equal(owner.scratch, adopted!.scratch)
    assert.ok(adopted!.scratch.startsWith(join(await realpath(tmpdir()), "tend-acceptance-")))
    assert.equal(await realpath(adopted!.scratch), adopted!.scratch)
    const root = await lstat(adopted!.scratch, { bigint: true })
    assert.equal(String(root.dev), owner.rootDevice)
    assert.equal(String(root.ino), owner.rootInode)
    assert.equal(Number(root.uid), process.getuid!())
    assert.equal(Number(root.mode) & 0o777, 0o700)
    try { process.kill(adopted!.pid, 0); throw new Error("The prior harness still exists") }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
    const socket = await lstat(adopted!.socket, { bigint: true }).catch(error => { if (error.code === "ENOENT") return undefined; throw error })
    if (socket) {
      assert.ok(socket.isSocket())
      assert.equal(String(socket.dev), owner.socketDevice)
      assert.equal(String(socket.ino), owner.socketInode)
      await unlink(adopted!.socket)
    }
    renderEvidence = owner.renderer?.evidence ?? adopted!.evidence
    sourceRoot = owner.renderer?.sourceRoot ?? repo
    assert.equal(await realpath(sourceRoot), sourceRoot)
    if (sourceRoot !== repo) assert.ok(sourceRoot.startsWith(join(repo, ".cache/verification/ui-audit") + "/"))
    const profileFile = Bun.file(join(adopted!.scratch, ".ui-audit-next-phase.json"))
    if (await profileFile.exists()) profile = await profileFile.json()
  }
  await writeAuditBootstrap(renderEvidence, repo, sourceRoot, adopted ? await activePlatformFixture(adopted.scratch) : undefined)
  let world: Awaited<ReturnType<typeof openWorld>> | undefined
  let server: Awaited<ReturnType<typeof import("vite")["createServer"]>> | undefined
  let httpServer: HttpServer | undefined
  let failure: unknown
  const cleanupErrors: string[] = []
  let signalStop!: () => void
  const stopped = new Promise<void>(done => { signalStop = done })
  process.on("SIGINT", signalStop)
  process.on("SIGTERM", signalStop)
  try {
    world = await openAuditWorld(adopted?.scratch, { agentSettings: profile.agentSettings === true || (adopted !== undefined && await exists(join(adopted.scratch, ".ui-audit-agent-settings.json"))), gateway: profile.gateway === true })
    if (!adopted) await seedAuditStations(world, repo)
    await until("all three fixture views and draws", () => {
      const stations = world!.writer.current().stations
      for (const id of ["backlog", "retrospective", "tunnels"]) {
        const station = stations.find(candidate => candidate.id === id)
        const failed = stations.find(candidate => candidate.id === "dir:" + id)
        if (failed) throw new Error(JSON.stringify(failed.conditions))
        if (!station || !station.view || !station.draw) return undefined
        if (station.conditions.length) throw new Error(JSON.stringify(station.conditions))
      }
      return true
    })
    const health = await (await fetch("http://tend.local/v1/health", { unix: world.socketPath } as any)).json()
    const reservation = reservePort()
    await new Promise<void>((done, fail) => { reservation.once("error", fail); reservation.listen(adopted ? Number(new URL(adopted.url).port) : 0, "127.0.0.1", done) })
    const port = (reservation.address() as { port: number }).port
    await new Promise<void>((done, fail) => reservation.close(error => error ? fail(error) : done()))
    const manifest: AuditManifest = { pid: process.pid, nonce: crypto.randomUUID(), url: "", socket: world.socketPath, scratch: world.root, stations: world.stationsRoot, state: world.stateDirectory, evidence, buildId: health.buildId, daemonInstanceId: health.daemonInstanceId, renderer: { evidence: renderEvidence, sourceRoot }, boundaries: ["Real daemon owners, station compilation, RPC, stream and durable state", "Production TendApp/client/IO with isolatedViews:null for trusted owned local fixtures; no sealed remote-frame isolation claim", "Deterministic fixture draws; station business/service actions replaced", "No provider child, terminal process, SSH, native Tauri shell or installed configuration"] }
    const { createServer } = await import("vite")
    httpServer = createHttpServer((req, res) => server!.middlewares(req, res))
    server = await createServer({
      configFile: join(repo, "apps/desktop/vite.config.ts"), root: await realpath(renderEvidence), cacheDir: join(evidence, "vite-cache"),
      server: { middlewareMode: true, hmr: { server: httpServer }, host: "127.0.0.1", port, strictPort: true, proxy: { "/v1": { target: { socketPath: world.socketPath, host: "tend.local", port: 0 } as any } }, fs: { allow: [repo] } },
      plugins: [{ name: "ui-audit-doctor", configureServer(vite) {
        vite.middlewares.use("/__verify_tend", (_req, res) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(manifest)) })
        vite.middlewares.use("/__ui_audit_sync", async (req, res) => {
          if (req.method !== "POST" || req.headers["x-ui-audit-nonce"] !== manifest.nonce) { res.statusCode = 403; res.end(); return }
          try {
            await seedAuditStations(world!, repo)
            for (const station of world!.writer.current().stations) if (station.view !== null) await world!.host.reload(station.id)
            vite.moduleGraph.invalidateAll()
            await json(join(evidence, "state-source-synced.json"), world!.writer.current())
            res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ synced: true, revision: world!.writer.current().revision }))
          } catch (error) { res.statusCode = 500; res.end(String(error)) }
        })
      } }],
    })
    server.watcher.add([join(repo, "packages/kit/src"), join(repo, "packages/renderer/src"), join(repo, "packages/protocol/src"), join(repo, "packages/boards/src")])
    await new Promise<void>((done, fail) => { httpServer!.once("error", fail); httpServer!.listen(port, "127.0.0.1", done) })
    manifest.url = `http://127.0.0.1:${port}/`
    await json(join(evidence, "launch.json"), manifest)
    await json(join(world.root, ".ui-audit-owner.json"), { pid: manifest.pid, nonce: manifest.nonce, evidence: manifest.evidence, socket: manifest.socket })
    await json(join(evidence, "doctor.json"), await doctor(manifest))
    const action = await callOwned(manifest, "actions.tunnels.list", {})
    const readiness: Record<string, unknown> = { journalIdentitySource: "node:crypto.randomUUID", journaledAction: "actions.tunnels.list", accepted: true, result: action }
    if (await exists(join(world.root, ".ui-audit-wave-two.json"))) {
      const refusal = await fetch(new URL("/v1/rpc/actions.tunnels.open", manifest.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ port: 4321 }) })
      assert.equal(refusal.status, 400)
      const reason = (await refusal.json()).error.message
      assert.equal(reason, "Fixture refuses port 4321. Try another port.")
      readiness.businessRefusal = { port: 4321, reason, freshnessGuardPreserved: true }
    }
    await json(join(evidence, "action-readiness.json"), readiness)
    await json(join(evidence, "state-baseline.json"), world.writer.current())
    if (adopted) await json(join(evidence, "replacement.json"), { previous: adopted, current: manifest, retainedRoot: true, retainedOrigin: manifest.url === adopted.url, retainedPage: join(renderEvidence, "audit.html"), retainedHostRoot: sourceRoot, settingsRoutes: "production buildProcedures and StationHost", capabilities: profile, freshRendererGraph: true })
    console.log(`Evidence: ${evidence}\nReady: ${manifest.url}\nManifest: ${join(evidence, "launch.json")}`)
    await stopped
  } catch (error) {
    failure = error
    await writeFile(join(evidence, "failure.txt"), String(error) + "\n" + ((error as Error).stack ?? ""))
  } finally {
    for (const cleanup of [() => server?.close(), async () => {
      if (httpServer?.listening) {
        httpServer.closeAllConnections()
        await new Promise<void>((done, fail) => httpServer!.close(error => {
          if (!error || ((error as NodeJS.ErrnoException).code === "ERR_SERVER_NOT_RUNNING" && httpServer!.address() === null)) done()
          else fail(error)
        }))
      }
    }, () => closeWorlds()]) {
      try { await cleanup() } catch (error) { cleanupErrors.push(String(error)) }
    }
    await json(join(evidence, "cleanup.json"), { scratchRemoved: world ? !await exists(world.root) : true, socketRemoved: world ? !await exists(world.socketPath) : true, errors: cleanupErrors })
    process.off("SIGINT", signalStop)
    process.off("SIGTERM", signalStop)
  }
  await json(join(evidence, "result.json"), { status: !failure && !cleanupErrors.length ? "passed" : "failed", failure: failure ? String(failure) : undefined, cleanupErrors })
  if (failure || cleanupErrors.length) throw new AggregateError([...(failure ? [failure] : []), ...cleanupErrors], `UI audit harness failed; evidence ${evidence}`)
}

if (import.meta.main) {
  const [mode, file, extra] = Bun.argv.slice(2)
  if (mode === "serve" && (!file || (file === "--adopt" && extra))) await serve(extra)
  else if ((mode === "doctor" || mode === "sync-source") && file) {
    const manifest = JSON.parse(await readFile(file, "utf8"))
    const proof = await doctor(manifest)
    if (mode === "doctor") console.log(JSON.stringify(proof, null, 2))
    else {
      const response = await fetch(new URL("/__ui_audit_sync", manifest.url), { method: "POST", headers: { "x-ui-audit-nonce": manifest.nonce }, signal: AbortSignal.timeout(60000) })
      assert.equal(response.status, 200, await response.clone().text())
      console.log(await response.text())
      console.log(JSON.stringify({ correctedBacklogSeed: await correctBacklogSeed(manifest) }, null, 2))
      if (await exists(join(manifest.scratch, ".ui-audit-wave-two.json"))) console.log(JSON.stringify({ waveTwoFixtures: await applyWaveTwoFixtures(manifest) }, null, 2))
    }
  }
  else throw new Error("Usage: ui-audit serve | doctor /absolute/launch.json | sync-source /absolute/launch.json")
}
