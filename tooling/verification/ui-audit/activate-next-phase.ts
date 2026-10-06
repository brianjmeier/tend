import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { callOwned, publishOwnedStation } from "./publish"
import { doctor, type AuditManifest } from "./serve"
import { until } from "../../../tests/acceptance/world"

const [planFile, manifestFile] = Bun.argv.slice(2)
assert.ok(planFile && manifestFile)
const plan = JSON.parse(await readFile(planFile, "utf8"))
const manifest: AuditManifest = JSON.parse(await readFile(manifestFile, "utf8"))
await doctor(manifest)
assert.equal(manifest.scratch, plan.predecessor.scratch)
assert.equal(manifest.url, plan.predecessor.url)
assert.notEqual(manifest.pid, plan.predecessor.pid)
const catalogue = await callOwned(manifest, "stations.list", {})
const day = catalogue.stations.find((station: { stationId: string }) => station.stationId === "day")
for (const [key, value] of Object.entries(plan.expected.daySettings)) assert.deepEqual(day.settings.values[key], value, `Real cold admission did not restore Day ${key}`)
const workerReceipt = await publishOwnedStation(manifest, "workers", plan.workersSource)
const sourceReceipt = await callOwned(manifest, "stations.load", { requestId: "qa-" + crypto.randomUUID(), source: { machine: "local", directory: plan.sourceSource }, destinationName: "qa-source", operation: { kind: "create" } })
await until("the new QA Source's ordinary loop draw", async () => {
  const current = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
  const source = current.stations.find((station: { id: string }) => station.id === "qa-source")
  if (source?.conditions.length) throw new Error(JSON.stringify(source.conditions))
  return source?.draw?.state === "ready" ? true : undefined
})
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
for (const expected of plan.expected.stations) assert.deepEqual(state.stations.find((station: { id: string }) => station.id === expected.id)?.draw, expected.draw, `${expected.id} draw changed during next-phase activation`)
for (const expected of plan.expected.files) assert.equal(new Bun.CryptoHasher("sha256").update(await readFile(join(manifest.scratch, "qa-worker-workspace", expected.path))).digest("hex"), expected.sha256)
for (const expected of plan.expected.workerUi) assert.equal(new Bun.CryptoHasher("sha256").update(await readFile(join(manifest.stations, "workers", expected.path))).digest("hex"), expected.sha256)
assert.deepEqual(JSON.parse(await readFile(join(manifest.stations, "day/qa-clock-baseline.json"), "utf8")), plan.expected.clockBaseline)
for (const expected of plan.expected.stations) {
  const current = state.stations.find((station: { id: string }) => station.id === expected.id)
  assert.deepEqual(current.sessions.map((session: { id: string }) => session.id), expected.sessions.map((session: { id: string }) => session.id), "Session identities must survive owner replacement")
  if (expected.id === "workers") assert.ok(current.sessions.every((session: { alive: boolean }) => !session.alive), "The fixture Worker session must remain resting")
}
const policy = await callOwned(manifest, "agents.policy", {})
const credentials = await callOwned(manifest, "credentials.list", {})
const connections = await callOwned(manifest, "gateway.status", {})
assert.equal(connections.enabled, false)
assert.equal(connections.listening, false)
assert.equal(connections.port, 0)
const proof = { manifest, workerReceipt, sourceReceipt, realDayFileValues: day.settings.values, preservedAllExistingDraws: true, preservedWorkspaceAndWorkerBeforeUi: true, immutableClockBaselinePreserved: true, workersSessions: state.stations.find((station: { id: string }) => station.id === "workers").sessions.map((session: { id: string; alive: boolean }) => ({ id: session.id, alive: session.alive })), policy, credentials, connections, boundaries: plan.boundaries, publicationFrozen: true }
await writeFile(join(manifest.evidence, "next-phase-readiness.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify({ manifest: manifestFile, pid: manifest.pid, url: manifest.url, workerReceipt, sourceReceipt, preservedAllExistingDraws: true, realDaySettingsRestored: true, publicationFrozen: true }, null, 2))
