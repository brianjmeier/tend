import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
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

for (const name of ["workers", "prs", "retrospective", "backlog", "shells", "day"]) {
  test(`${name} carries the shared Pi adapter and model cache in its transfer`, async () => {
    const snapshot = await collectContextTransferSnapshotInProcess(join(import.meta.dir, "contexts", name))
    const encoded = snapshot.files.find((file) => file.path === "lib/shell-agent.ts")?.contents
    const shared = await readFile(join(import.meta.dir, "lib", "shell-agent.ts"), "utf8")
    expect(encoded === undefined ? undefined : Buffer.from(encoded, "base64").toString("utf8")).toBe(shared)
    expect(shared).toContain('id: "pi"')
    expect(shared).toContain("exec ${command}")
    expect(snapshot.files.some(file => file.path === "lib/litellm-catalog-cache.ts")).toBe(true)
  })
}
