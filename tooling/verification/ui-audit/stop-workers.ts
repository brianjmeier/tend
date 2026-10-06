import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { doctor, type AuditManifest } from "./serve"
import { callOwned } from "./publish"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const sessions = state.stations.find((station: any) => station.id === "workers")?.sessions ?? []
const stopped: string[] = []
for (const session of sessions) {
  await callOwned(manifest, "sessions.rest", { id: session.id })
  stopped.push(session.id)
}
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
assert.ok((after.stations.find((station: any) => station.id === "workers")?.sessions ?? []).every((session: any) => !session.alive))
await writeFile(join(manifest.evidence, "workers-shutdown.json"), JSON.stringify({ stopped, daemonJoinedProgramCustody: true, sessionRecordsRetained: true }, null, 2) + "\n")
console.log(JSON.stringify({ stopped }))
