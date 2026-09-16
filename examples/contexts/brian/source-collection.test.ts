import { expect, test } from "bun:test"
import { join } from "node:path"
import { collectContextTransferSnapshotInProcess } from "../../../apps/daemon/src/contexts/context-discovery"

test("the Workers context collects a self-contained source snapshot", async () => {
  // Collection rebuilds the carried entry/view graph and checks that its
  // resolver transcript matches the source, including shared helper aliases.
  const snapshot = await collectContextTransferSnapshotInProcess(join(import.meta.dir, "contexts", "workers"))
  const files = new Set(snapshot.files.map(file => file.path))
  expect(files.has("tend.context.ts")).toBe(true)
  expect(files.has("tend.view.tsx")).toBe(true)
  for (const helper of ["rooted-read", "file-reference", "typescript-completion"]) {
    expect(files.has(`lib/file-authoring/${helper}.ts`)).toBe(true)
  }
})

test("the Retrospective context collects a self-contained source snapshot: its view bundle reaches the kit, never a tend value", async () => {
  const snapshot = await collectContextTransferSnapshotInProcess(join(import.meta.dir, "contexts", "retrospective"))
  const files = new Set(snapshot.files.map(file => file.path))
  for (const own of ["tend.context.ts", "tend.view.tsx", "region.tsx", "view.ts", "presentation.ts", "brief.ts", "lib/ledger.ts", "lib/landing-judgment.ts"]) {
    expect(files.has(own)).toBe(true)
  }
})
