import assert from "node:assert/strict"
import { lstat, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { doctor, type AuditManifest } from "./serve"
import { callOwned } from "./publish"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
await writeFile(join(manifest.evidence, "state-pre-restart.json"), JSON.stringify(before, null, 2) + "\n")
for (const station of before.stations) {
  if (["backlog", "day", "retrospective", "tunnels"].includes(station.id) && station.draw !== null) await writeFile(join(manifest.stations, station.id, "seed.json"), JSON.stringify(station.draw, null, 2))
}
const workerSessions = before.stations.find((station: any) => station.id === "workers")?.sessions ?? []
for (const session of workerSessions) await callOwned(manifest, "sessions.rest", { id: session.id })
const socket = await lstat(manifest.socket, { bigint: true })
const root = await lstat(manifest.scratch, { bigint: true })
assert.ok(socket.isSocket() && root.isDirectory())
const repo = resolve(import.meta.dir, "../../..")
let renderer = manifest.renderer ?? { evidence: manifest.evidence, sourceRoot: repo }
for (const candidate of [manifest.evidence, renderer.evidence, join(repo, ".cache/verification/ui-audit/run-wrXerK9t")]) {
  if (!await Bun.file(join(candidate, "bootstrap.js")).exists()) continue
  const source = await readFile(join(candidate, "bootstrap.js"), "utf8")
  const sourceRoot = source.match(/from "\/@fs([^"]+)\/packages\/renderer\/src\/app\/App\.tsx"/)?.[1]
  if (sourceRoot && (sourceRoot.startsWith(manifest.evidence + "/") || candidate === renderer.evidence)) renderer = { evidence: candidate, sourceRoot }
}
await writeFile(join(manifest.evidence, "restart-owner.json"), JSON.stringify({ pid: manifest.pid, nonce: manifest.nonce, url: manifest.url, socket: manifest.socket, scratch: manifest.scratch, rootDevice: String(root.dev), rootInode: String(root.ino), socketDevice: String(socket.dev), socketInode: String(socket.ino), restedSessions: workerSessions.map((session: any) => session.id), retainedFixtures: true, renderer }, null, 2) + "\n")
console.log(JSON.stringify({ prepared: manifest.pid, retainedRoot: manifest.scratch, restedSessions: workerSessions.length }))
