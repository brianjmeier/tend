import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { prepareHostSnapshot } from "./host-snapshot"
import { writeAuditBootstrap } from "./bootstrap"
import type { AuditManifest } from "./serve"

const [file] = Bun.argv.slice(2)
if (!file) throw new Error("Usage: refresh-host.ts /absolute/owned-manifest.json")
const { doctor } = await import("./serve")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const snapshot = await prepareHostSnapshot(manifest.evidence, resolve(import.meta.dir, "../../.."))
await writeAuditBootstrap(resolve(import.meta.dir, "../../../.cache/verification/ui-audit/run-wrXerK9t"), resolve(import.meta.dir, "../../.."), snapshot.root)
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
assert.deepEqual(after.stations.map((station: any) => station.draw), before.stations.map((station: any) => station.draw))
await writeFile(join(manifest.evidence, "host-repair.json"), JSON.stringify({ rootCause: "Earlier package-only snapshots omitted kit/motion and the stylesheet's relative @source directories. The graph now includes both complete declared CSS source inventory and motion dependencies.", snapshot, samePid: manifest.pid, sameOrigin: manifest.url, fixtureDrawsUnchanged: true, noBrowserOrAppCodeChange: true }, null, 2) + "\n")
console.log(JSON.stringify({ snapshot, samePid: manifest.pid, sameOrigin: manifest.url, fixtureDrawsUnchanged: true }, null, 2))
