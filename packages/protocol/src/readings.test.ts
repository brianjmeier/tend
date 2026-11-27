import { describe, expect, test } from "bun:test"

import { lockedBoard } from "./garden-board"
import { CORE_SOURCES, own } from "./garden-starter-boards"
import type { Catalogue, Region } from "./garden-template"
import type { ComponentId } from "./ids"
import { decodeWith } from "./decode"
import { listed as listedValue, readingOf, readsOf, type Reading } from "./readings"

const named = (component: string): ComponentId => component as ComponentId

const at = (column: number, row: number) => ({ column, row, columns: 6, rows: 1 })

const listed: Region = { id: "list", title: null, area: at(1, 1), component: "bound-list", source: { name: "notes.kept", params: { kind: "{kind}" } } }

const showing = (id: string, component: string, column: number, row: number, params: Record<string, string>): Region => ({ id, title: null, area: at(column, row), component: named(component), params }) as Region

const CATALOGUE: Catalogue = {
  sources: { ...CORE_SOURCES, "notes.kept": { shape: "list", params: ["kind"] }, "notes.count": { shape: "list", params: [] } },
  components: {
    "notes.kind": { params: ["kind"], regions: [listed] },
    "notes.desk": { params: ["first"], regions: [showing("one", "notes.kind", 1, 1, { kind: "{first}" }), showing("two", "notes.kind", 7, 1, { kind: "done" })] },
  },
}

describe("what a board reads of the sources toolkits publish", () => {
  test("each binding once, through the components it shows, with what each region gave, and none of Tend's own", () => {
    const board = lockedBoard({
      id: "g",
      regions: [
        showing("todo", "notes.kind", 1, 1, { kind: "todo" }),
        showing("again", "notes.kind", 7, 1, { kind: "todo" }),
        showing("desk", "notes.desk", 1, 2, { first: "later" }),
        { id: "count", title: null, area: at(1, 3), component: "bound-list", source: own("notes.count") },
        { id: "asks", title: null, area: at(7, 3), component: "needs-you", source: own("garden.asks") },
      ],
    })
    expect(readsOf(board, CATALOGUE)).toEqual([
      { name: "notes.kept", params: { kind: "todo" } },
      { name: "notes.kept", params: { kind: "later" } },
      { name: "notes.kept", params: { kind: "done" } },
      own("notes.count"),
    ])
  })

  test("a region in trouble reads nothing", () => {
    const board = lockedBoard({ id: "g", regions: [showing("todo", "notes.kind", 1, 1, {}), showing("gone", "notes.gone", 7, 1, { kind: "todo" })] })
    expect(readsOf(board, CATALOGUE)).toEqual([])
  })

  test("a reading is found by its binding, whatever order its parameters were written in", () => {
    const readings: readonly Reading[] = [{ source: { name: "notes.pair", params: { kind: "todo", shelf: "top" } }, read: { kind: "read", value: ["jam"] } }]
    expect([readingOf(readings, { name: "notes.pair", params: { shelf: "top", kind: "todo" } }), readingOf(readings, { name: "notes.pair", params: { shelf: "low", kind: "todo" } })]).toEqual([{ kind: "read", value: ["jam"] }, null])
  })

  test("a list a source says is not here reads as that, beside the rows of one that is", () => {
    const rows = { from: "Notes", items: [] }
    const away = { from: "Notes", kind: "not here" } as const
    expect([decodeWith(listedValue, rows), decodeWith(listedValue, away)]).toEqual([{ kind: "decoded", value: rows }, { kind: "decoded", value: away }])
  })
})
