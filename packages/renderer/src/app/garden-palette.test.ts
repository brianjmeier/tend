import { describe, expect, test } from "bun:test"

import { tendiesOf, type GardenSession, type GardenSnapshot, type GardenStation } from "../../../gardens/src/index"
import { STARTER_BOARDS } from "../../../protocol/src/garden-starter-boards"
import type { GardenBoard } from "../../../protocol/src/garden-board"
import { NO_PALETTE_HISTORY, paletteHistoryOf, type PaletteHistory } from "../../../protocol/src/palette-history"
import { gardenPaletteSections, type GardenPaletteWorld } from "./garden-palette"

const NOW = Date.UTC(2026, 10, 11, 12)
const MINUTE = 60_000
const BOARD: GardenBoard = { template: STARTER_BOARDS.garden, proposals: [] }

const tendy = (id: string, displayName: string): GardenSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "local",
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board: BOARD,
})

const WORKERS: GardenStation = {
  id: "workers",
  title: "Workers",
  agent: "pi",
  updatedRevision: 0,
  draw: null,
  view: null,
  childRoles: ["workers"],
  frame: null,
  sessions: [tendy("rewrite", "Billing rewrite"), tendy("retries", "Billing retries"), tendy("pairing", "Phone pairing")],
}

const SNAPSHOT: GardenSnapshot = {
  homeGarden: { board: { template: STARTER_BOARDS.home, proposals: [] }, tendy: { kind: "none" } },
  stations: [WORKERS],
  machinePins: [],
}

const world = (history: PaletteHistory = NO_PALETTE_HISTORY): GardenPaletteWorld => ({
  tendies: tendiesOf(SNAPSHOT),
  garden: "home",
  history,
  archived: [{ id: "old", callsign: "called-old", displayName: "Old migration", subtitle: "the 2025 schema move" }],
  now: NOW,
})

const drawn = (query: string, held: GardenPaletteWorld = world()) =>
  gardenPaletteSections(query, held).map((section) => [section.label, section.rows.map((row) => row.label)] as const)

describe("the garden shell's command menu", () => {
  test("with nothing typed, what was run before leads as Recent, newest first, and is not listed twice", () => {
    const history = paletteHistoryOf([
      { row: "tendy-pairing", query: "", at: NOW - 30 * MINUTE },
      { row: "tendy-retries", query: "", at: NOW - 5 * MINUTE },
    ])

    expect(drawn("", world(history))).toEqual([
      ["Recent", ["Billing retries", "Phone pairing"]],
      ["Actions", ["New Tendy", "Archive"]],
      ["Tendies", ["Home", "Billing rewrite"]],
    ])
  })

  test("a query that was answered with one Tendy before puts that Tendy first among equal matches", () => {
    expect(drawn("billing")).toEqual([["Tendies", ["Billing rewrite", "Billing retries"]]])

    const history = paletteHistoryOf([{ row: "tendy-retries", query: "billing", at: NOW - MINUTE }])

    expect(drawn("billing", world(history))).toEqual([["Tendies", ["Billing retries", "Billing rewrite"]]])
  })

  test("the section with the closest match leads: a Tendy named by what was typed comes before an action that only mentions it", () => {
    expect(drawn("retries", { ...world(), garden: "retries" })).toEqual([
      ["Tendies", ["Billing retries"]],
      ["Actions", ["New Tendy"]],
    ])
  })

  test("a Tendy's exact name lists only that Tendy", () => {
    expect(drawn("billing rewrite")).toEqual([["Tendies", ["Billing rewrite"]]])
    expect(drawn("called-pairing")).toEqual([["Tendies", ["Phone pairing"]]])
  })

  test("'>' lists actions only", () => {
    expect(drawn(">")).toEqual([["Actions", ["New Tendy", "Archive"]]])
    expect(drawn("> new")).toEqual([["Actions", ["New Tendy"]]])
    expect(drawn("> billing")).toEqual([])
  })

  test("Archive is an action that opens the archive in a tab", () => {
    const [actions] = gardenPaletteSections("> archive", world())

    expect(actions!.rows.map((row) => [row.label, row.run])).toEqual([["Archive", { kind: "open", tab: { kind: "archive" } }]])
  })

  test("an archived Tendy is found by what was typed and offered to restore and open; nothing typed lists none", () => {
    const [archived] = gardenPaletteSections("migration", world())

    expect(archived).toEqual({
      label: "Archived",
      rows: [expect.objectContaining({ label: "Old migration", sub: "Archived · restore and open", run: { kind: "restore", tendy: "old", name: "Old migration" } })],
    })
    expect(drawn("schema")).toEqual([["Archived", ["Old migration"]]])
    expect(drawn("").some(([label]) => label === "Archived")).toBe(false)
  })
})
