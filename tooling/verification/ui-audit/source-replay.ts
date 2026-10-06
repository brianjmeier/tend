import assert from "node:assert/strict"
import { cp, lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { writeAuditBootstrap } from "./bootstrap"
import { fingerprintHostSnapshot } from "./host-snapshot"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"
import { activePlatformFixture } from "./active-platform"

const repo = resolve(import.meta.dir, "../../..")
const renderEvidence = join(repo, ".cache/verification/ui-audit/run-wrXerK9t")
type Overlay = { path: string; beforeFile: string; returnFile: string; beforeSha256: string; returnSha256: string }
type Replay = { manifest: string; baseline: string; kind: "station" | "host"; stationId?: string; overlays: Overlay[]; hostBefore?: string; hostReturn?: string; boundary: string }
const sha256 = (bytes: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

async function gitRead(args: string[]) {
  const child = Bun.spawn(["/usr/bin/git", ...args], { cwd: repo, env: { PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [out, error, exitCode] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited])
  assert.equal(exitCode, 0, error)
  return Buffer.from(out)
}

async function currentHostRoot() {
  const bootstrap = await readFile(join(renderEvidence, "bootstrap.js"), "utf8")
  const path = bootstrap.match(/from "\/@fs([^"]+)\/packages\/renderer\/src\/app\/App\.tsx"/)?.[1]
  assert.ok(path, "The current immutable host root is absent from the owned bootstrap")
  const root = await realpath(path)
  assert.ok(root.startsWith((await realpath(join(repo, ".cache/verification/ui-audit"))) + "/"))
  return root
}

async function clonedHost(evidence: string, source: string, overlays: Overlay[], which: "before" | "return") {
  const root = join(evidence, "host-source-replay-" + crypto.randomUUID())
  await mkdir(root, { mode: 0o700 })
  await cp(source, root, { recursive: true, dereference: true, filter: file => !file.endsWith("/source-manifest.json") })
  for (const overlay of overlays) await writeFile(join(root, overlay.path), await readFile(which === "before" ? overlay.beforeFile : overlay.returnFile))
  assert.ok(await Bun.file(join(root, "packages/kit/motion/leaf-loader.ts")).exists(), "The replay must retain the loader's motion dependency")
  await fingerprintHostSnapshot(root)
  return root
}

export async function prepareReplay(manifestFile: string, kind: "station" | "host", target: string, baseline: string, paths: string[]) {
  assert.ok(paths.length > 0)
  assert.match(baseline, /^[a-f0-9]{7,40}$/)
  const manifest: AuditManifest = JSON.parse(await readFile(manifestFile, "utf8"))
  const directory = join(manifest.evidence, "source-replay-" + crypto.randomUUID())
  await mkdir(directory, { mode: 0o700 })
  const overlays: Overlay[] = []
  const prefix = kind === "station" ? `examples/stations/brian/stations/${target}/` : "packages/"
  assert.ok(kind === "host" || ["day", "workers"].includes(target))
  const host = kind === "host" ? await currentHostRoot() : null
  for (const path of paths) {
    assert.ok(path.startsWith(prefix) && !path.split("/").includes(".."))
    assert.match(path, /\.(tsx?|css)$/)
    assert.ok(!/\.(test|gate|spec)\./.test(path) && !path.endsWith("/tend.station.ts") && !path.endsWith("/settings.ts"))
    assert.ok((await lstat(join(repo, path))).isFile(), "Replay only files that still exist in the checkout")
    assert.equal((await gitRead(["cat-file", "-t", `${baseline}:${path}`])).toString().trim(), "blob", "Replay cannot recover deleted machinery")
    const changed = (await gitRead(["diff", "--name-only", baseline, "--", path])).toString().trim()
    assert.equal(changed, path, "Replay must be scoped to a currently modified UI file")
    const before = await gitRead(["show", `${baseline}:${path}`])
    const privatePath = kind === "station" ? join(manifest.stations, target, path.slice(prefix.length)) : join(host!, path)
    const after = await readFile(privatePath)
    const beforeFile = join(directory, "before", path)
    const returnFile = join(directory, "return", path)
    await mkdir(dirname(beforeFile), { recursive: true })
    await mkdir(dirname(returnFile), { recursive: true })
    await writeFile(beforeFile, before)
    await writeFile(returnFile, after)
    overlays.push({ path, beforeFile, returnFile, beforeSha256: sha256(before), returnSha256: sha256(after) })
  }
  const replay: Replay = { manifest: await realpath(manifestFile), baseline, kind, ...(kind === "station" ? { stationId: target } : {}), overlays, boundary: "Baseline bytes for existing modified UI files only. Fixture entries, actions and current draws are retained; no application source or deleted machinery is restored." }
  if (host) {
    replay.hostBefore = await clonedHost(manifest.evidence, host, overlays, "before")
    replay.hostReturn = await clonedHost(manifest.evidence, host, overlays, "return")
  }
  const file = join(directory, "replay.json")
  await writeFile(file, JSON.stringify(replay, null, 2) + "\n")
  return { file, replay, publication: "Prepared offline; invoke activate only at the agreed UI case boundary" }
}

export async function activateReplay(replayFile: string, which: "before" | "return") {
  const replay: Replay = JSON.parse(await readFile(replayFile, "utf8"))
  const manifest: AuditManifest = JSON.parse(await readFile(replay.manifest, "utf8"))
  const { doctor } = await import("./serve")
  await doctor(manifest)
  const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
  let activation: object
  if (replay.kind === "station") {
    assert.ok(replay.stationId)
    const source = join(manifest.scratch, "qa-view-replay-" + crypto.randomUUID())
    await mkdir(source, { mode: 0o700 })
    await cp(join(manifest.stations, replay.stationId), source, { recursive: true, dereference: true })
    const prefix = `examples/stations/brian/stations/${replay.stationId}/`
    for (const overlay of replay.overlays) {
      const bytes = await readFile(which === "before" ? overlay.beforeFile : overlay.returnFile)
      assert.equal(sha256(bytes), which === "before" ? overlay.beforeSha256 : overlay.returnSha256)
      await writeFile(join(source, overlay.path.slice(prefix.length)), bytes)
    }
    const draw = before.stations.find((station: { id: string }) => station.id === replay.stationId)?.draw
    assert.ok(draw)
    await writeFile(join(source, "seed.json"), JSON.stringify(draw, null, 2))
    const receipt = await publishOwnedStation(manifest, replay.stationId, source)
    const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
    const station = state.stations.find((entry: { id: string }) => entry.id === replay.stationId)
    const response = await fetch(new URL(station.view.href, manifest.url))
    assert.ok(response.ok)
    activation = { receipt, view: station.view, bundleSha256: sha256(await response.text()) }
  } else {
    const root = which === "before" ? replay.hostBefore : replay.hostReturn
    assert.ok(root)
    assert.ok(await Bun.file(join(root, "css-source-inventory.json")).exists(), "This historical replay predates complete CSS source coverage; prepare a new recipe")
    const inventory = JSON.parse(await readFile(join(root, "css-source-inventory.json"), "utf8"))
    const css = await readFile(join(root, "packages/kit/src/design-system.css"), "utf8")
    assert.equal(inventory.sources.length, [...css.matchAll(/^@source\s+"([^"]+)";/gm)].length)
    for (const source of inventory.sources) assert.ok((await lstat(join(root, source.path))).isDirectory())
    assert.ok(await Bun.file(join(root, "packages/kit/motion/leaf-loader.ts")).exists())
    await writeAuditBootstrap(renderEvidence, repo, root, await activePlatformFixture(manifest.scratch))
    const sourceManifest = JSON.parse(await readFile(join(root, "source-manifest.json"), "utf8"))
    activation = { hostRoot: root, sourceManifest: { path: join(root, "source-manifest.json"), digest: sourceManifest.digest, files: sourceManifest.files.length } }
  }
  const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
  for (const station of before.stations) assert.deepEqual(after.stations.find((entry: { id: string }) => entry.id === station.id)?.draw, station.draw, `${station.id} draw must remain unchanged`)
  const proof = { replayFile, which, baseline: replay.baseline, kind: replay.kind, overlays: replay.overlays, activation, everyFixtureDrawPreserved: true, samePid: manifest.pid, sameOrigin: manifest.url, page: new URL("/@fs" + join(renderEvidence, "audit.html"), manifest.url).href, screenshotClaim: false }
  await writeFile(join(dirname(replayFile), `activation-${which}.json`), JSON.stringify(proof, null, 2) + "\n")
  return proof
}

if (import.meta.main) {
  const [command, ...args] = Bun.argv.slice(2)
  if (command === "prepare") {
    const [manifest, kind, target, baseline, ...paths] = args
    assert.ok(manifest && (kind === "station" || kind === "host") && target && baseline)
    console.log(JSON.stringify(await prepareReplay(manifest, kind, target, baseline, paths), null, 2))
  } else if (command === "activate") {
    const [file, which] = args
    assert.ok(file && (which === "before" || which === "return"))
    console.log(JSON.stringify(await activateReplay(file, which), null, 2))
  } else throw new Error("Usage: source-replay.ts prepare launch.json station|host day|workers|host baseline existing-ui-path... OR activate replay.json before|return")
}
