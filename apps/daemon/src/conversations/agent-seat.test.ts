import { describe, expect, test } from "bun:test"

import { declaredSeatOf, resolveStationLaunch, stationAgentsOf, stationLadderNamed } from "./agent-policy"
import { pinRefusalOf, type Fence } from "./agent-routing"
import { withLadderCrossings } from "./ladder-crossings"
import { withoutSeat } from "../sessions/session-host"
import { emptyStateDocument } from "../state/state-document"
import type { StateDocument } from "../state/state-document"

const STATION_FENCE: Fence = { programs: ["pi"], credentials: { pi: ["tag"] } }
const SEAT_FENCE: Fence = { programs: ["claude-code", "pi"], credentials: { "claude-code": ["own", "home"], pi: ["tag"] } }
const rules = { compactOnTarget: true, warnAtPercent: null } as never
const LADDERS = {
  automated: { stations: ["crew"], rungs: [{ program: "pi", account: "tag-a" }], rules },
  attended: { stations: [], rungs: [{ program: "claude-code", account: "work" }, { program: "claude-code" }, { program: "pi", account: "tag-a" }], rules },
}
const documentOf = (ladders: Record<string, unknown> = LADDERS): StateDocument => ({ ...emptyStateDocument(), stations: [{ id: "crew", title: "Crew", updatedRevision: 1, draw: null, view: null, sessions: [], conditions: [], frame: null }], agents: { ladders } }) as never
const offered = [{ id: "pi" }, { id: "claude-code" }]
const seatless = () => stationAgentsOf("crew", { id: "pi" }, offered, undefined, STATION_FENCE, null)
const seated = () => stationAgentsOf("crew", { id: "pi" }, offered, undefined, SEAT_FENCE, "attended")

describe("a station's automated sessions stay off a program only its seat may run", () => {
  test("a spawn with no seat naming claude-code is refused, in the fence's words", () => {
    expect(() => resolveStationLaunch(documentOf(), seatless(), { program: "claude-code" })).toThrow(/may not run claude-code/)
  })
  test("a seatless session lands on the station's ladder, never the seat's", () => {
    expect(stationLadderNamed(documentOf().agents, "crew", STATION_FENCE)?.name).toBe("automated")
    expect(resolveStationLaunch(documentOf(), seatless(), {})?.choice).toMatchObject({ program: "pi" })
  })
  test("a seatless session cannot be pinned to the seat's ladder", () => {
    expect(pinRefusalOf({ ladder: "attended", ladders: LADDERS as never, station: "crew", fence: STATION_FENCE })).toContain("crosses the fence")
  })
  test("a seated session lands on its seat's first rung", () => {
    expect(resolveStationLaunch(documentOf(), seated(), {})?.choice).toMatchObject({ program: "claude-code", account: "work" })
  })
  test("a seat's ladder the policy does not hold refuses the spawn, naming it", () => {
    expect(() => resolveStationLaunch(documentOf({ automated: LADDERS.automated }), seated(), {})).toThrow(/"attended"/)
  })
  test("an unknown seat is refused by name", () => {
    expect(() => declaredSeatOf({ lead: 1 }, "crew", "captain")).toThrow(/no seat "captain"/)
    expect(() => declaredSeatOf(undefined, "crew", "lead")).toThrow(/no seat "lead"/)
  })
  test("a seat whose ladder crosses its fence, or is missing, shows on the station", () => {
    const seatsOf = () => [{ name: "lead", fence: STATION_FENCE, ladder: "attended" }]
    const crossing = withLadderCrossings(documentOf(), () => STATION_FENCE, () => true, seatsOf)
    expect(JSON.stringify(crossing.stations[0]!.conditions)).toContain('The seat \\"lead\\"')
    const clean = withLadderCrossings(documentOf(), () => STATION_FENCE, () => true, () => [{ name: "lead", fence: SEAT_FENCE, ladder: "attended" }])
    expect(clean.stations[0]!.conditions).toEqual([])
    const missing = withLadderCrossings(documentOf({ automated: LADDERS.automated }), () => STATION_FENCE, () => true, () => [{ name: "lead", fence: SEAT_FENCE, ladder: "attended" }])
    expect(JSON.stringify(missing.stations[0]!.conditions)).toContain("does not hold")
  })
  test("a moved seated session falls under its new station: the seat stays behind", () => {
    const moved = withoutSeat({ id: "s", run: { kind: "conversation", seat: "lead", program: "claude-code" } })
    expect(moved.run as object).toEqual({ kind: "conversation", program: "claude-code" })
    const seatless = { id: "s", run: { kind: "conversation" } }
    expect(withoutSeat(seatless)).toBe(seatless)
  })
})
