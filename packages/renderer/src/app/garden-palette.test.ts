import { describe, expect, test } from "bun:test"

import { gardenOf, type Garden } from "../../../gardens/src/index"
import { role, snapshotOf, tendy, WORLD_NOW } from "../../../gardens/test-support/world"
import { lockedBoard } from "../../../protocol/src/garden-board"
import { STARTER_BOARDS } from "../../../protocol/src/garden-starter-boards"
import { NO_PALETTE_HISTORY, paletteHistoryOf, type PaletteHistory } from "../../../protocol/src/palette-history"
import { gardenPaletteSections, type GardenPaletteWorld } from "./garden-palette"

const NOW = WORLD_NOW
const MINUTE = 60_000

const worker = (id: string, name: string) => tendy(id, { name, role: "workers", parent: null, conversation: null, board: lockedBoard(STARTER_BOARDS.garden), machine: "local", minutes: 5 })

const grown = gardenOf(
  snapshotOf({
    revision: 1,
    roles: [role("workers", "Workers", { childRoles: ["workers"], agent: "pi", frame: null })],
    tendies: [worker("rewrite", "Billing rewrite"), worker("retries", "Billing retries"), worker("pairing", "Phone pairing")],
    home: lockedBoard(STARTER_BOARDS.home),
    homeTendy: { kind: "none" },
    pins: [],
  }),
)
if (grown === null) throw new Error("The snapshot carries no gardens.")
const GARDEN: Garden = grown

const world = (history: PaletteHistory = NO_PALETTE_HISTORY): GardenPaletteWorld => ({
  garden: GARDEN,
  at: "home",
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
    expect(drawn("retries", { ...world(), at: "retries" })).toEqual([
      ["Tendies", ["Billing retries"]],
      ["Actions", ["New Tendy"]],
    ])
  })

  test("a Tendy's exact name lists only that Tendy", () => {
    expect(drawn("billing rewrite")).toEqual([["Tendies", ["Billing rewrite"]]])
    expect(drawn("called-pairing")).toEqual([["Tendies", ["Phone pairing"]]])
  })

  test("New Tendy from a garden the snapshot no longer shows reads as in Home, and starts the Tendy there", () => {
    const [actions] = gardenPaletteSections("> new", { ...world(), at: "long-gone" })

    expect(actions!.rows.map((row) => [row.label, row.sub, row.run])).toEqual([["New Tendy", "in Home", { kind: "new-tendy", garden: "home" }]])
  })

  test("'>' lists actions only", () => {
    expect(drawn(">")).toEqual([["Actions", ["New Tendy", "Archive"]]])
    expect(drawn("> new")).toEqual([["Actions", ["New Tendy"]]])
    expect(drawn("> billing")).toEqual([])
  })

  test("'>' lists actions alone, even when something was run before", () => {
    const history = paletteHistoryOf([{ row: "tendy-pairing", query: "", at: NOW - MINUTE }])

    expect(drawn(">", world(history))).toEqual([["Actions", ["New Tendy", "Archive"]]])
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

  test("with nothing typed, rows keep the order they are listed in, however often one was run", () => {
    const history = paletteHistoryOf(Array.from({ length: 4 }, (_, at) => ({ row: "archive", query: "", at: NOW - at * MINUTE })))

    expect(drawn("", world(history))).toEqual([
      ["Actions", ["New Tendy", "Archive"]],
      ["Tendies", ["Home", "Billing rewrite", "Billing retries", "Phone pairing"]],
    ])
  })

  test("an archived Tendy with no name is listed by its id, as the station shell lists it", () => {
    const [archived] = gardenPaletteSections("nameless", { ...world(), archived: [{ id: "nameless-id", callsign: "called-nameless", displayName: "" }] })

    expect(archived!.rows.map((row) => [row.label, row.run])).toEqual([["nameless-id", { kind: "restore", tendy: "nameless-id", name: "nameless-id" }]])
  })

  test("a row found by something other than its name says on its sub line where it matched", () => {
    expect(gardenPaletteSections("schema", world())[0]!.rows.map((row) => row.sub)).toEqual(["Archived · restore and open · matched in keywords"])
    expect(gardenPaletteSections("called-pairing", world())[0]!.rows.map((row) => row.sub)).toEqual(["Workers · in Home · matched in keywords"])
  })

  test("the Archived section comes last, however well it matched", () => {
    expect(drawn("called", { ...world(), archived: [{ id: "off", callsign: "quiet-otter", displayName: "Called off" }] })).toEqual([
      ["Tendies", ["Billing rewrite", "Billing retries", "Phone pairing"]],
      ["Archived", ["Called off"]],
    ])
  })
})
