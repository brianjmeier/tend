import { expect, test } from "bun:test"
import { paletteSections, type PaletteWorld } from "./palette-index"
import { validPresentation } from "../stations/presentation-validation"

const catalog = [{ label: "Documents", rows: [
  { id: "one", title: "Registry foundation", subtitle: "@álanpog · In review", keywords: ["Alan", "documents"], target: { desk: "one" }, preview: { fields: [{ label: "Owner", value: "@álanpog" }] } },
  { id: "two", title: "Alan's migration notes", subtitle: "@brian", target: { desk: "two" } },
] }]
const world: PaletteWorld = { stations: [{ id: "arbitrary", title: "Docs", draw: { secret: "not searchable" }, updatedRevision: 1, view: null, pendingVersion: null, frame: null, sessions: [], presentation: {
  navigation: { label: "Pinned", rows: [{ id: "pin", title: "Pinned item", target: { desk: "pin" } }] },
  search: catalog,
} }], panes: [], focused: 0, pending: 0, session: null, tab: null, tabClose: null, homeSaved: false, now: 0 }

test("a search catalog is independent of sidebar navigation and opaque draws", () => {
  expect(paletteSections("registry", world)[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:arbitrary/one" })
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
  for (const broken of [{ keywords: [5] }, { target: { desk: "x", session: "s" } }, { preview: { fields: [null] } }, { preview: { fields: [{ label: "Owner", value: 8 }] } }]) {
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
