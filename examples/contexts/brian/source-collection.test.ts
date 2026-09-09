import { expect, test } from "bun:test"
import { join } from "node:path"
import { collectContextTransferSnapshotInProcess } from "../../../apps/daemon/src/contexts/context-discovery"

for (const name of ["pairing", "workers"] as const) {
  test(`the shipped ${name} context collects a self-contained source snapshot`, async () => {
    // Collection rebuilds the carried entry/view graph and checks that its
    // resolver transcript matches the source, including shared helper aliases.
    const snapshot = await collectContextTransferSnapshotInProcess(join(import.meta.dir, "contexts", name))
    const files = new Set(snapshot.files.map(file => file.path))
    expect(files.has("tend.context.ts")).toBe(true)
    expect(files.has("tend.view.tsx")).toBe(true)
    for (const helper of ["rooted-read", "file-reference", "typescript-completion"]) {
      expect(files.has(`lib/file-authoring/${helper}.ts`)).toBe(true)
    }
  })
}
