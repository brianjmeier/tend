import assert from "node:assert/strict"
import { lstat, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { doctor, type AuditManifest } from "./serve"
import { callOwned, publishOwnedStation } from "./publish"
import { prepareWorkersFixture } from "./workers-fixture"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const fixture = await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: manifest.scratch, directory: join(manifest.scratch, "qa-workers-source-" + crypto.randomUUID()), executable: process.execPath })
const installed = await lstat(join(manifest.stations, "workers")).then(() => true, error => { if (error.code === "ENOENT") return false; throw error })
const receipt = installed ? await publishOwnedStation(manifest, "workers", fixture.directory)
  : await callOwned(manifest, "stations.load", { requestId: "qa-" + crypto.randomUUID(), source: { machine: "local", directory: fixture.directory }, destinationName: "workers", operation: { kind: "create" } })
const records = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
let sessionId = records.stations.find((station: any) => station.id === "workers")?.sessions[0]?.id
if (!sessionId) {
  sessionId = (await callOwned(manifest, "sessions.spawn", { stationId: "workers", displayName: "Pair on a private fixture file", conversation: { prompt: "Deterministic QA fixture is ready.", cwd: fixture.workspace } })).id
}
const ownership = { sessionId, workspace: fixture.workspace, fileRoot: fixture.root, board: "qa-board", stationId: "workers", receipt, programBoundary: "Shipped tend/testing fakeAgent: deterministic owned stdio peer; no LLM/provider/SSH", fileBoundary: "Production deskActions/createDeskBackend confined to the private fixture root; LSP is explicitly unconfigured", rendererBoundary: "Actual copied production WorkerDesk with trusted local-view platform adapter", shutdown: "Run stop-workers.ts with this manifest before stopping the current pre-fix capture harness." }
await writeFile(join(manifest.evidence, "workers-fixture.json"), JSON.stringify(ownership, null, 2) + "\n")
await callOwned(manifest, "actions.workers.redraw", {})
const current = await callOwned(manifest, "board.read", { session: sessionId })
if (!current.boards[ownership.board]) await callOwned(manifest, "board.patch", { session: sessionId, board: ownership.board, create: true, ops: [
  { op: "add", shape: { id: "qa-card", kind: "rect", x: 80, y: 60, w: 240, h: 100, text: "Keep the local result visible" } },
  { op: "add", shape: { id: "qa-note", kind: "text", x: 400, y: 70, text: "Private fixture board\nNo external workflow is connected" } },
] })
const source = await callOwned(manifest, "actions.workers.filesRead", { sessionId, machine: "local", root: fixture.root, path: "src/notifications.ts" })
await writeFile(join(manifest.evidence, "workers-file-baseline.json"), JSON.stringify(source, null, 2) + "\n")
console.log(JSON.stringify(ownership, null, 2))
