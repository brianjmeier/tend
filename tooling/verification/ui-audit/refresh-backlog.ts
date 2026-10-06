import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { publishOwnedStation } from "./publish"
import { writeAuditBootstrap } from "./bootstrap"
import { prepareHostSnapshot } from "./host-snapshot"
import type { AuditManifest } from "./serve"

const [file, option] = Bun.argv.slice(2)
if (!file) throw new Error("Usage: refresh-backlog.ts /absolute/owned-manifest.json [--keep-host]")
assert.ok(option === undefined || option === "--keep-host")
const { doctor } = await import("./serve")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const repo = resolve(import.meta.dir, "../../..")
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const source = join(manifest.scratch, "qa-backlog-view-refresh-" + crypto.randomUUID())
await mkdir(source, { mode: 0o700 })
await cp(join(manifest.stations, "backlog"), source, { recursive: true, dereference: true })
await cp(join(repo, "examples/stations/brian/stations/backlog"), source, { recursive: true, dereference: true, filter: path => !["tend.station.ts", "seed.json", "settings.json"].includes(basename(path)) && !/\.(test|gate)\.[jt]sx?$/.test(path) })
const draw = before.stations.find((station: any) => station.id === "backlog")?.draw
assert.ok(draw)
await writeFile(join(source, "seed.json"), JSON.stringify(draw, null, 2))
const snapshot = option === "--keep-host" ? null : await prepareHostSnapshot(manifest.evidence, repo)
const receipt = await publishOwnedStation(manifest, "backlog", source)
const renderEvidence = dirname(join(repo, ".cache/verification/ui-audit/run-wrXerK9t/audit.html"))
if (snapshot) await writeAuditBootstrap(renderEvidence, repo, snapshot.root)
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
for (const station of before.stations) {
  assert.deepEqual(after.stations.find((current: { id: string }) => current.id === station.id).draw, station.draw, `${station.id} draw was preserved`)
}
const station = after.stations.find((station: any) => station.id === "backlog")
const response = await fetch(new URL(station.view.href, manifest.url))
assert.equal(response.status, 200)
const bundle = await response.text()
assert.ok(bundle.includes("MarkdownPreview") && bundle.includes("padded: false"), "The activated view binds the unpadded production MarkdownPreview")
const token = station.draw.rows[0].body.split("https://fixture.invalid/")[1]
assert.ok(/^x{350}$/.test(token))
const proof = { receipt, view: station.view, bundleSha256: new Bun.CryptoHasher("sha256").update(bundle).digest("hex"), hostSnapshot: snapshot, currentHostUnchanged: snapshot === null, samePid: manifest.pid, sameOrigin: manifest.url, page: new URL("/@fs" + join(renderEvidence, "audit.html"), manifest.url).href, preservedEveryFixtureDraw: true, preserved350xBodyAndFacets: true, screenshotClaim: false }
await writeFile(join(manifest.evidence, "backlog-after-activation.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify(proof, null, 2))
