import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { prepareWorkersFixture } from "./workers-fixture"
import { prepareSourceFrameFixture } from "./source-frame-fixture"
import { doctor, type AuditManifest } from "./serve"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const directory = join(manifest.evidence, "next-phase-" + crypto.randomUUID())
await mkdir(directory, { mode: 0o700 })
const repo = resolve(import.meta.dir, "../../..")
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const workersSource = join(directory, "workers")
await prepareWorkersFixture({ repo, scratch: manifest.scratch, directory: workersSource, executable: process.execPath, fileFaults: true, longAsk: true, preserveWorkspaceFiles: true, stationSource: join(manifest.stations, "workers") })
const sourceSource = join(directory, "qa-source")
await prepareSourceFrameFixture(sourceSource, manifest.state)
const workerUi = ["desk/desk-file-door.tsx", "desk/desk-file-tree.tsx", "desk/desk-tree-status.ts", "desk/worker-desk.tsx"]
const hashes = async (base: string, paths: string[]) => Promise.all(paths.map(async path => ({ path, sha256: new Bun.CryptoHasher("sha256").update(await readFile(join(base, path))).digest("hex") })))
const ui = await hashes(join(manifest.stations, "workers"), workerUi)
assert.deepEqual(await hashes(workersSource, workerUi), ui)
const files = await hashes(join(manifest.scratch, "qa-worker-workspace"), ["src/notifications.ts", "docs/notification-rollout.md", "README.md"])
const platformFixture = join(directory, "platform.json")
await writeFile(platformFixture, JSON.stringify({ stationsDirectory: manifest.stations, initialSources: { available: [], outcome: { status: "incomplete", detail: "Owned QA platform metadata fixture; no native initial-source installer runs." }, preparation: { script: join(repo, "tooling/verification/ui-audit/prepare-copy.ts"), sourceDirectory: sourceSource } } }, null, 2) + "\n")
const plan = { predecessor: manifest, directory, workersSource, sourceSource, platformFixture, profile: { agentSettings: true, gateway: true, platformFixture }, expected: { stations: state.stations.map((station: { id: string; draw: unknown; sessions: unknown[] }) => ({ id: station.id, draw: station.draw, sessions: station.sessions })), files, workerUi: ui, daySettings: JSON.parse(await readFile(join(manifest.stations, "day/settings.json"), "utf8")), clockBaseline: JSON.parse(await readFile(join(manifest.stations, "day/qa-clock-baseline.json"), "utf8")) }, boundaries: ["Real production AgentSettings policy writer; fake-agent model/catalogue DTO port, no provider/auth scanning", "Real private credential catalogue/store; QA Source declares UI_AUDIT_TOKEN and no business action reads it", "Real production PhoneGateway durable owner and port0/loopback listener; no relay or interface discovery, device/application routes explicitly unavailable", "Typed TendClientPort initialSources platform metadata double; ordinary production renderer, no native installer claim", "Real SDK qa-source loop-failing frame/recovery; preparing/empty draws are authored DTOs", "Real rooted file backend before bounded failure/pending/partial/stale doubles; normal QA actions release pending work", "Authored long Ask DTO for existing resting session; no provider/native ask or answer-delivery claim"], activation: "No live profile marker, source load, bootstrap update or owner replacement has occurred" }
await writeFile(join(directory, "plan.json"), JSON.stringify(plan, null, 2) + "\n")
console.log(JSON.stringify({ plan: join(directory, "plan.json"), predecessorPid: manifest.pid, stableOrigin: manifest.url, boundaries: plan.boundaries }, null, 2))
