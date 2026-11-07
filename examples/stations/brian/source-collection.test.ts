import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { collectStationTransferSnapshotInProcess, type StationTransferSnapshot } from "../../../apps/daemon/src/stations/station-discovery"
import { carryListsPath, parseCarryManifest } from "../../../apps/daemon/src/stations/carried-tree"

const BUNDLES_A_STATION_MS = 30_000

const collects = new Map<string, number>()
const snapshots = new Map<string, Promise<StationTransferSnapshot>>()
const stationSnapshot = (name: string): Promise<StationTransferSnapshot> => {
  const held = snapshots.get(name)
  if (held !== undefined) return held
  collects.set(name, (collects.get(name) ?? 0) + 1)
  const collected = collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", name))
  snapshots.set(name, collected)
  return collected
}

test("the Workers station collects a self-contained source snapshot", async () => {
  const snapshot = await stationSnapshot("workers")
  const files = new Set(snapshot.files.map(file => file.path))
  expect(files.has("tend.station.ts")).toBe(true)
  expect(files.has("tend.view.tsx")).toBe(true)
}, BUNDLES_A_STATION_MS)

test("the Retrospective station collects a self-contained source snapshot: its view bundle reaches the kit, never a tend value", async () => {
  const snapshot = await stationSnapshot("retrospective")
  const files = new Set(snapshot.files.map(file => file.path))
  for (const own of ["tend.station.ts", "tend.view.tsx", "region.tsx", "view.ts", "presentation.ts", "brief.ts", "lib/ledger.ts", "lib/landing-judgment.ts"]) {
    expect(files.has(own)).toBe(true)
  }
}, BUNDLES_A_STATION_MS)

test("the Pantry station collects a self-contained source snapshot: its kind, its pool and the shared protocol", async () => {
  const snapshot = await stationSnapshot("pantry")
  const files = new Set(snapshot.files.map(file => file.path))
  for (const own of ["tend.station.ts", "tend.view.tsx", "station.ts", "pool.ts", "store.ts", "view.ts", "presentation.ts", "kinds/supabase.ts", "lib/pantry-protocol.ts", "lib/request-pass.ts"]) {
    expect(files.has(own)).toBe(true)
  }
}, BUNDLES_A_STATION_MS)

test("the setup's carry filter reaches the run: scripts, and none of the stations, installs or Claude Code's runtime state; Workers carries its carry-back code", async () => {
  const manifest = parseCarryManifest(await readFile(join(import.meta.dir, ".tend-carry"), "utf8"))
  for (const listed of ["tend/scripts/link-carried-setup.sh", "tend/scripts/install-carried-dependencies.sh", "pi/agent/skills/review-pr/SKILL.md", "claude-code/CLAUDE.md", "claude-code/.claude/agents/reviewer.md"]) {
    expect(carryListsPath(manifest, listed, false)).toBe(true)
  }
  for (const left of ["pi/agent/extensions/node_modules/left-pad/index.js", "tend/.cache/build.js", "claude-code/.claude/projects/session.jsonl", "secrets/token"]) {
    expect(carryListsPath(manifest, left, false)).toBe(false)
  }
  const workers = await stationSnapshot("workers")
  expect(workers.files.some(file => file.path === "replacement/carried-replacement.ts")).toBe(true)
}, BUNDLES_A_STATION_MS)

for (const name of ["workers", "fixers", "retrospective", "backlog", "shells", "safety", "upkeep"]) {
  test(`${name} carries the shared Pi adapter and model cache in its transfer`, async () => {
    const snapshot = await stationSnapshot(name)
    const encoded = snapshot.files.find((file) => file.path === "lib/shell-agent.ts")?.contents
    const shared = await readFile(join(import.meta.dir, "lib", "shell-agent.ts"), "utf8")
    expect(encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8")).toBe(shared)
    expect(shared).toContain("export const inShell")
    expect(shared).toContain("exec $enter")
    expect(snapshot.files.some(file => file.path === "lib/private-state.ts")).toBe(true)
  }, BUNDLES_A_STATION_MS)
}

test("every station is collected once for the whole file, however many tests read it", () => {
  expect(Object.fromEntries(collects)).toEqual({ workers: 1, retrospective: 1, pantry: 1, fixers: 1, backlog: 1, shells: 1, safety: 1, upkeep: 1 })
})
