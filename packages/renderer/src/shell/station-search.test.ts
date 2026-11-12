import { expect, test } from "bun:test"
import { paletteSections, type PaletteWorld } from "./palette-index"
import { validPresentation } from "../stations/presentation-validation"
import { NO_PALETTE_HISTORY } from "../../../protocol/src/palette-history"
import { boardStation } from "../../../protocol/test-support/board-snapshots"

const catalog = [{ label: "Documents", rows: [
  { id: "one", title: "Registry foundation", subtitle: "@álanpog · In review", keywords: ["Alan", "documents"], target: { desk: "one" }, preview: { fields: [{ label: "Owner", value: "@álanpog" }] } },
  { id: "two", title: "Alan's migration notes", subtitle: "@brian", target: { desk: "two" } },
] }]
const world: PaletteWorld = { stations: [boardStation("arbitrary", { title: "Docs", draw: { secret: "not searchable" }, updatedRevision: 1, presentation: {
  navigation: { label: "Pinned", rows: [{ id: "pin", title: "Pinned item", target: { desk: "pin" } }] },
  search: catalog,
} })], panes: [], focused: 0, reloadFailing: 0, session: null, tab: null, tabClose: null, homeSaved: false, now: 0, history: NO_PALETTE_HISTORY, archived: [] }

test("a search catalog is independent of sidebar navigation and opaque draws", () => {
  expect(paletteSections("registry", world)[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:arbitrary/one" })
  const elsewhere = { ...world.stations[0]!, presentation: { search: [{ label: "Documents", rows: [{ id: "far", title: "Far desk", target: { station: "backlog", desk: "project:p1" } }] }] } }
  expect(paletteSections("far", { ...world, stations: [elsewhere] })[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:backlog/project:p1" })
  expect(paletteSections("pinned", world)).toEqual([])
  expect(paletteSections("secret", world)).toEqual([])
})

test("all query words match across title, owner and keywords, ignoring accents and @", () => {
  const rows = paletteSections("@alan foundation", world)[0]?.rows
  expect(rows?.map((row) => row.label)).toEqual(["Registry foundation"])
  expect(rows?.[0]?.preview?.fields).toEqual([{ label: "Owner", value: "@álanpog" }])
  expect(paletteSections("documents alan", world)[0]?.rows).toHaveLength(1)
  expect(paletteSections("alan unknown", world)).toEqual([])
})

test("title matches rank before incidental metadata matches with stable ties", () => {
  expect(paletteSections("alan", world)[0]?.rows.map((row) => row.label)).toEqual(["Alan's migration notes", "Registry foundation"])
})

test("search catalogs validate targets, keywords, previews and duplicate IDs", () => {
  expect(validPresentation({ search: catalog })).toBe(true)
  const row = catalog[0]!.rows[0]!
  expect(validPresentation({ search: [{ label: "Docs", rows: [{ ...row, target: { station: "backlog", desk: "project:p1" } }] }] })).toBe(true)
  for (const broken of [{ keywords: [5] }, { target: { desk: "x", session: "s" } }, { target: { station: "backlog", session: "s" } }, { target: { station: 3, desk: "x" } }, { preview: { fields: [null] } }, { preview: { fields: [{ label: "Owner", value: 8 }] } }]) {
    expect(validPresentation({ search: [{ label: "Docs", rows: [{ ...row, ...broken }] }] })).toBe(false)
  }
  expect(validPresentation({ search: [{ label: "Docs", rows: [row, row] }] })).toBe(false)
})


test("an explicit empty search catalog suppresses navigation and session fallbacks", () => {
  const original = world.stations[0]!;
  const empty = { ...original, presentation: { ...original.presentation, search: [] } };
  expect(paletteSections("pinned", { ...world, stations: [empty] })).toEqual([]);
  expect(paletteSections("registry", { ...world, stations: [empty] })).toEqual([]);
});
