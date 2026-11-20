import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake"
import { receiptPath, selectedGroups, touchedBy, type Receipt } from "./tests"

const REPO = "/checkout"

const names = (groups: readonly { readonly name: string }[]): readonly string[] => groups.map((group) => group.name)

describe("which tests a publish runs (from tooling/test-shards.ts, carried)", () => {
  test("a change runs the groups whose roots hold it", () => {
    expect(names(touchedBy(["next/apps/app/src/main.tsx"]))).toEqual(["types", "checks", "app"])
    expect(names(touchedBy(["next/apps/daemon/src/main.ts"]))).toEqual(["types", "checks", "daemon"])
    expect(names(touchedBy(["bun.lock"]))).toEqual(["types", "app", "daemon"])
    expect(names(touchedBy(["tooling/check-next.ts"]))).toEqual(["checks"])
    expect(names(touchedBy(["docs/notes.md", "next-other/x.ts"]))).toEqual([])
  })

  test("with no receipt, or --full, every group runs; after a tested receipt, only what changed since its commit", async () => {
    const bench = fakeWorld(FAKE_START)
    const asked: string[][] = []
    const git = async (args: readonly string[]): Promise<string> => {
      asked.push([...args])
      return args[0] === "diff" ? "next/apps/app/src/main.tsx\n" : "next/packages/view/new.ts\n"
    }
    expect(names(await selectedGroups(bench.files, git, REPO, "changed"))).toEqual(["types", "checks", "app", "daemon"])
    const receipt: Receipt = { digest: "0123456789ab", commit: "c0ffee", at: "2026-11-19T00:00:00.000Z", untested: false, groups: ["types"] }
    await bench.files.writeAtomic(receiptPath(REPO, receipt.digest), new TextEncoder().encode(JSON.stringify(receipt)))
    await bench.files.writeAtomic(receiptPath(REPO, "ffffffffffff"), new TextEncoder().encode(JSON.stringify({ ...receipt, digest: "ffffffffffff", commit: "later", at: "2026-11-20T00:00:00.000Z", untested: true })))
    expect(names(await selectedGroups(bench.files, git, REPO, "changed"))).toEqual(["types", "checks", "app", "daemon"])
    expect(asked[0]).toEqual(["diff", "--name-only", "--no-renames", "c0ffee"])
    expect(names(await selectedGroups(bench.files, git, REPO, "full"))).toEqual(["types", "checks", "app", "daemon"])
    const quiet = async (args: readonly string[]): Promise<string> => (args[0] === "diff" ? "next/apps/app/src/main.tsx\n" : "")
    expect(names(await selectedGroups(bench.files, quiet, REPO, "changed"))).toEqual(["types", "checks", "app"])
  })
})
