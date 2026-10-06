import assert from "node:assert/strict"
import { cp, mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { prepareDayClockBaseline } from "./day-clock-baseline"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"

const [manifestFile, originalSeedFile] = Bun.argv.slice(2)
assert.ok(manifestFile && originalSeedFile, "Usage: repair-day-clock.ts owned-launch.json retained-original-Day-seed.json")
const { doctor } = await import("./serve")
const manifest: AuditManifest = JSON.parse(await readFile(manifestFile, "utf8"))
await doctor(manifest)
const originalPath = await realpath(originalSeedFile)
const retained = relative(await realpath(manifest.scratch), originalPath)
assert.ok(!retained.startsWith("..") && !retained.startsWith("/"), "The baseline must belong to this owned world")
const original = JSON.parse(await readFile(originalPath, "utf8"))
assert.equal(original.day.nowLabel, "10:30")
assert.equal(original.day.rail.hours, 8)
assert.equal(original.wrapUp.state, "resting")
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const dayBefore = before.stations.find((station: { id: string }) => station.id === "day")
assert.ok(dayBefore?.draw)
const source = join(manifest.scratch, "qa-day-clock-repair-" + crypto.randomUUID())
await mkdir(source, { mode: 0o700 })
await cp(join(manifest.stations, "day"), source, { recursive: true, dereference: true })
const viewBefore = await readFile(join(source, "tend.view.tsx"))
await writeFile(join(source, "seed.json"), JSON.stringify(dayBefore.draw, null, 2))
await prepareDayClockBaseline(source, original)
const receipt = await publishOwnedStation(manifest, "day", source)
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
for (const station of before.stations) {
  assert.deepEqual(after.stations.find((current: { id: string }) => current.id === station.id)?.draw, station.draw, `Clock-baseline publication must preserve ${station.id}'s current draw`)
}
assert.deepEqual(await readFile(join(manifest.stations, "day", "tend.view.tsx")), viewBefore)
const dayAfter = after.stations.find((station: { id: string }) => station.id === "day")
const response = await fetch(new URL(dayAfter.view.href, manifest.url))
assert.ok(response.ok)
const report = { receipt, originalSeed: originalPath, originalClock: { day: original.day, wrapUp: original.wrapUp }, currentDrawPreserved: true, viewByteIdentical: true, view: dayAfter.view, bundleSha256: new Bun.CryptoHasher("sha256").update(await response.text()).digest("hex"), restore: "Invoke actions.day.qaWrapClock with at: restore through the ordinary CLI", boundary: "Only authored fixture clock baseline changed; no production code or hidden state write." }
await writeFile(join(manifest.evidence, "day-clock-baseline-repair.json"), JSON.stringify(report, null, 2) + "\n")
console.log(JSON.stringify(report, null, 2))
