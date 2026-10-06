import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"
import { prepareGoalBehavior } from "./goal-behavior"

const [file] = Bun.argv.slice(2)
if (!file) throw new Error("Usage: refresh-day.ts /absolute/owned-manifest.json")
const { doctor } = await import("./serve")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const source = join(manifest.scratch, "qa-day-view-refresh-" + crypto.randomUUID())
await mkdir(source, { mode: 0o700 })
await cp(join(manifest.stations, "day"), source, { recursive: true, dereference: true })
await cp(join(resolve(import.meta.dir, "../../.."), "examples/stations/brian/stations/day"), source, { recursive: true, dereference: true, filter: path => !/(^|\/)node_modules(\/|$)/.test(path) && !["tend.station.ts", "seed.json", "settings.json"].includes(basename(path)) && !/\.(test|gate)\.[jt]sx?$/.test(path) })
const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const draw = state.stations.find((station: any) => station.id === "day")?.draw
if (!draw) throw new Error("The current Day draw is absent")
await writeFile(join(source, "seed.json"), JSON.stringify(draw, null, 2))
await prepareGoalBehavior(source)
const receipt = await publishOwnedStation(manifest, "day", source)
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
for (const station of state.stations) {
  assert.deepEqual(after.stations.find((current: { id: string }) => current.id === station.id)?.draw, station.draw, `${station.id}'s current draw must survive a Day view refresh`)
}
const view = after.stations.find((station: any) => station.id === "day").view
const response = await fetch(new URL(view.href, manifest.url))
if (!response.ok) throw new Error("The activated Day bundle did not answer")
const bundleSha256 = new Bun.CryptoHasher("sha256").update(await response.text()).digest("hex")
await writeFile(join(manifest.evidence, "day-view-refresh.json"), JSON.stringify({ receipt, view, bundleSha256, preservedFixtureEntrySettingsAndCurrentDraw: true }, null, 2) + "\n")
console.log(JSON.stringify({ receipt, view, bundleSha256 }, null, 2))
