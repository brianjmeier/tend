import { describe, expect, test } from "bun:test"

import type { TendBoardStation } from "../../../protocol/src/client"
import { failureOffersFor, sessionToOpen, type LentPress } from "./failure-offers"
import { boardStation } from "../../../protocol/test-support/board-snapshots"

const station = (id: string, extra: Partial<TendBoardStation> = {}): TendBoardStation => boardStation(id, extra)

const upkeep = station("upkeep", { icon: "wrench", actions: [{ name: "report", title: "Report a problem", takesInput: false }, { name: "fix", title: "Fix in Upkeep", takesInput: true, offers: "station-failure" }] })
const failing = station("prs", { frame: { kind: "loop-failing", detail: "It threw." } })

describe("the presses stations lend a failing station", () => {
  test("every station offering one lends it by its title and glyph, and the press names the offerer and its action", () => {
    const pressed: LentPress[] = []
    const offers = failureOffersFor(failing, [failing, upkeep, station("workers")], (lent) => pressed.push(lent))
    expect(offers.map(({ label, icon }) => ({ label, icon }))).toEqual([{ label: "Fix in Upkeep", icon: "wrench" }])
    offers[0]!.onPress()
    expect(pressed).toEqual([{ offerer: "upkeep", action: "fix" }])
  })

  test("an offerer whose new code would not build still runs its old code and lends its press; two offerers lend two presses", () => {
    const rebuilding = { ...upkeep, frame: { kind: "reload-failing" as const, detail: "It would not build." } }
    expect(failureOffersFor(failing, [rebuilding], () => {}).map(({ label }) => label)).toEqual(["Fix in Upkeep"])
    const other = station("doctor", { actions: [{ name: "look", title: "Look into it", takesInput: true, offers: "station-failure" }] })
    expect(failureOffersFor(failing, [upkeep, other], () => {}).map(({ label }) => label)).toEqual(["Fix in Upkeep", "Look into it"])
  })

  test("a station stopped after its one restart, or restarted after a failure, wears the press; an offerer restarted after a failure runs again and still lends it, a stopped one does not", () => {
    const stopped = station("prs", { frame: { kind: "stopped-after-failure", detail: "Stopped: it failed again." } })
    const restarted = station("prs", { frame: { kind: "restarted-after-failure", detail: "Restarted after it failed." } })
    expect(failureOffersFor(stopped, [stopped, upkeep], () => {}).map(({ label }) => label)).toEqual(["Fix in Upkeep"])
    expect(failureOffersFor(restarted, [restarted, upkeep], () => {}).map(({ label }) => label)).toEqual(["Fix in Upkeep"])
    expect(failureOffersFor(failing, [{ ...upkeep, frame: restarted.frame }], () => {}).map(({ label }) => label)).toEqual(["Fix in Upkeep"])
    expect(failureOffersFor(failing, [{ ...upkeep, frame: stopped.frame }], () => {})).toEqual([])
  })

  test("the answer opens the session it names, and nothing when it names none", () => {
    expect(sessionToOpen({ fix: "F-1", open: { session: "sess-1" } })).toBe("sess-1")
    expect(sessionToOpen({ fix: "F-1" })).toBeNull()
    expect(sessionToOpen(null)).toBeNull()
  })
})
