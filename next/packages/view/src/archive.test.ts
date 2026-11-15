import { describe, expect, test } from "bun:test"

import { RoleId, TendyId, type ArchivedLine } from "../../protocol/src/index"
import { archiveView, NOT_KEPT } from "./archive"
import { archivedFixture, FIXTURE_NOW, fixture } from "./fake"

const ids = (lines: readonly ArchivedLine[], query: string): string[] => archiveView(lines, fixture(), FIXTURE_NOW, query).rows.map((row) => row.id)

const line = (id: string, name: string, why: string | null): ArchivedLine => ({
  id: TendyId.spelled(id),
  name,
  role: RoleId.spelled("builder"),
  parent: null,
  startedAt: "2026-11-11T08:00:00.000Z",
  endedAt: "2026-11-11T10:00:00.000Z",
  endedBy: { kind: "person" },
  why,
  kept: true,
})

describe("the archive's rows", () => {
  test("are newest first whatever order they came in, each with its name, its role, when it was archived, by whom and why", () => {
    const view = archiveView([...archivedFixture()].reverse(), fixture(), FIXTURE_NOW, "")
    expect(view.sub).toBe("4 archived")
    expect(view.empty).toBe(false)
    expect(view.rows.map(({ name, meta, why }) => [name, meta, why])).toEqual([
      ["yarrow", "Fixer · archived 10m ago by itself", "Nothing left to fix."],
      ["clover", "Builder · archived 1h ago by you", "The rounding fix landed."],
      ["sorrel", "Reviewer · archived 1d ago by moss", "Review handed back to moss."],
      ["bracken", "Plan · archived 9d ago by Tend", null],
    ])
  })

  test("a line whose earlier life was not kept offers no restore and says why", () => {
    const rows = archiveView(archivedFixture(), fixture(), FIXTURE_NOW, "").rows
    expect(rows.map((row) => row.restore)).toEqual([{ kind: "offered" }, { kind: "offered" }, { kind: "offered" }, { kind: "notKept", words: NOT_KEPT }])
  })

  test("a machine that ended one says so, a role the data no longer holds reads by its id, and a Tendy it no longer holds is not spelled by its id", () => {
    const gone: ArchivedLine = { ...line("t-thistle", "thistle", null), role: RoleId.spelled("pruner"), endedBy: { kind: "tendy", tendy: TendyId.spelled("t-gone") } }
    const byMachine: ArchivedLine = { ...line("t-vetch", "vetch", null), endedBy: { kind: "machine", machine: "mini" } }
    expect(archiveView([gone, byMachine], fixture(), FIXTURE_NOW, "").rows.map((row) => row.meta)).toEqual([
      "pruner · archived 2h ago by a Tendy no longer here",
      "Builder · archived 2h ago by mini",
    ])
  })

  test("nothing archived is empty", () => {
    expect(archiveView([], fixture(), FIXTURE_NOW, "")).toEqual({ sub: "0 archived", empty: true, rows: [] })
  })
})

describe("searching the archive", () => {
  const rows = [
    line("t-aa42b512", "Spec and shape Access Management RBAC project", "Waiting on the roles matrix"),
    line("t-bb11c222", "Tawny puma notes for the RBAC review", null),
    line("t-cc33d444", "tawny-puma", null),
    line("t-dd55e666", "tawny-pumas", null),
  ]

  test("a Tendy's exact name shows only that Tendy", () => {
    expect(ids(rows, "tawny-puma")).toEqual(["t-cc33d444"])
  })

  test("a Tendy's exact id shows only that Tendy", () => {
    expect(ids(rows, "t-aa42b512")).toEqual(["t-aa42b512"])
  })

  test("a name word finds every Tendy with it", () => {
    expect(ids(rows, "RBAC")).toEqual(["t-aa42b512", "t-bb11c222"])
  })

  test("a word of why it ended finds it", () => {
    expect(ids(rows, "matrix")).toEqual(["t-aa42b512"])
  })

  test("its role finds it, after a Tendy whose name matches", () => {
    const named = { ...line("t-ee77f888", "builder notes", null), role: RoleId.spelled("plan") }
    expect(ids([...rows, named], "builder")).toEqual(["t-ee77f888", ...rows.map((row) => row.id)])
  })

  test("a query nothing matches shows no rows, and the archive is still not empty", () => {
    const view = archiveView(rows, fixture(), FIXTURE_NOW, "zebra")
    expect([view.rows, view.empty]).toEqual([[], false])
  })
})
