import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { prepareWorkersFixture } from "./workers-fixture"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"

const [file] = Bun.argv.slice(2)
if (!file) throw new Error("Usage: activate-file-faults.ts /absolute/owned-manifest.json")
const { doctor } = await import("./serve")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const workspace = join(manifest.scratch, "qa-worker-workspace")
const names = ["src/notifications.ts", "docs/notification-rollout.md", "README.md"]
const before = await Promise.all(names.map(name => readFile(join(workspace, name))))
const source = join(manifest.scratch, "qa-file-faults-" + crypto.randomUUID())
await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: manifest.scratch, directory: source, executable: process.execPath, fileFaults: true, longAsk: true, preserveWorkspaceFiles: true, stationSource: join(manifest.stations, "workers") })
const receipt = await publishOwnedStation(manifest, "workers", source)
const after = await Promise.all(names.map(name => readFile(join(workspace, name))))
assert.deepEqual(after, before)
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const view = state.stations.find((station: any) => station.id === "workers").view
const response = await fetch(new URL(view.href, manifest.url))
assert.equal(response.status, 200)
const proof = { receipt, view, bundleSha256: new Bun.CryptoHasher("sha256").update(await response.text()).digest("hex"), baseFileBytesPreserved: true, declaredPortDoubles: ["partial-index", "read-failure", "stale-branch"], initialScenario: "normal", noCoreTestRoute: true }
await writeFile(join(manifest.evidence, "file-faults-activation.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify(proof, null, 2))
