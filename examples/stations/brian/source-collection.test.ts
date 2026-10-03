import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { collectStationTransferSnapshotInProcess } from "../../../apps/daemon/src/stations/station-discovery"

test("the Workers station collects a self-contained source snapshot", async () => {
  // Collection rebuilds the carried entry/view graph and checks that its
  // resolver transcript matches the source, including shared helper aliases.
  const snapshot = await collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", "workers"))
  const files = new Set(snapshot.files.map(file => file.path))
  expect(files.has("tend.station.ts")).toBe(true)
  expect(files.has("tend.view.tsx")).toBe(true)
  for (const helper of ["rooted-read", "file-reference", "typescript-completion"]) {
    expect(files.has(`lib/file-authoring/${helper}.ts`)).toBe(true)
  }
})

test("the Retrospective station collects a self-contained source snapshot: its view bundle reaches the kit, never a tend value", async () => {
  const snapshot = await collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", "retrospective"))
  const files = new Set(snapshot.files.map(file => file.path))
  for (const own of ["tend.station.ts", "tend.view.tsx", "region.tsx", "view.ts", "presentation.ts", "brief.ts", "lib/ledger.ts", "lib/landing-judgment.ts"]) {
    expect(files.has(own)).toBe(true)
  }
})

test("the Pantry station collects a self-contained source snapshot: its kind, its pool and the shared protocol", async () => {
  const snapshot = await collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", "pantry"))
  const files = new Set(snapshot.files.map(file => file.path))
  for (const own of ["tend.station.ts", "tend.view.tsx", "station.ts", "pool.ts", "store.ts", "view.ts", "presentation.ts", "kinds/supabase.ts", "lib/pantry-protocol.ts", "lib/request-pass.ts"]) {
    expect(files.has(own)).toBe(true)
  }
})

for (const name of ["workers", "prs", "retrospective", "backlog", "shells", "day"]) {
  test(`${name} carries the shared Pi adapter and model cache in its transfer`, async () => {
    const snapshot = await collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", name))
    const encoded = snapshot.files.find((file) => file.path === "lib/shell-agent.ts")?.contents
    const shared = await readFile(join(import.meta.dir, "lib", "shell-agent.ts"), "utf8")
    expect(encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8")).toBe(shared)
    expect(shared).toContain("export const inShell")
    expect(shared).toContain("exec $enter")
    expect(snapshot.files.some(file => file.path === "lib/litellm-catalog-cache.ts")).toBe(true)
  })
}
