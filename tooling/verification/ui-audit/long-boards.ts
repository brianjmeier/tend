import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { callOwned } from "./publish"
import { doctor, type AuditManifest } from "./serve"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const session = "sess-0be4c17c-d4b5"
const before = await callOwned(manifest, "board.read", { session })
const names = [
  { id: "qa-board", name: "Notification rollout review with local QA evidence for board navigation" },
  { id: "qa-board-design", name: "Design decisions and private working notes for the notification rollout" },
  { id: "qa-board-review", name: "Review questions and local acceptance evidence for the next useful result" },
  { id: "qa-board-handoff", name: "Handoff notes and follow-up decisions for the private notification fixture" },
]
assert.ok(before.boards["qa-board"])
for (const board of names) {
  assert.ok(board.name.length <= 80)
  const existing = before.boards[board.id]
  await callOwned(manifest, "board.patch", { session, board: board.id, ...(existing ? { expectedRevision: existing.revision } : { create: true, expectedRevision: 0 }), ops: [{ op: "rename", name: board.name }] })
}
const after = await callOwned(manifest, "board.read", { session })
assert.deepEqual(after.boards["qa-board"].shapes, before.boards["qa-board"].shapes)
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
assert.equal(state.stations.find((station: { id: string }) => station.id === "workers").sessions.find((record: { id: string }) => record.id === session).alive, false)
const proof = { session, boards: names, originalShapesPreserved: true, restingSessionPreserved: true, before, after, boundary: "Ordinary real SDK board rename/create only; no Worker/application source activation." }
await writeFile(join(manifest.evidence, "long-boards-fixture.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify({ session, boards: names, originalShapesPreserved: true, restingSessionPreserved: true }, null, 2))
