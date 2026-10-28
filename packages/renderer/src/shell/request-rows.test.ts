import { DAY, MINUTE, testClock } from "../../../protocol/src/test-clock"
import { describe, expect, test } from "bun:test"

import type { TendStationRequest } from "../../../protocol/src/client"
import { requestRowsFor, STUCK_AFTER, stuckRequests, stuckRequestWords, type RequestNames } from "./request-rows"

const at = testClock({ startsAt: Date.parse("2026-09-23T12:00:00.000Z") }).at
const NOW = at(0)
const isoAt = (offset: number) => new Date(at(offset)).toISOString()

const names: RequestNames = {
  station: (id) => ({ backlog: "Backlog", workers: "Workers" } as Record<string, string>)[id],
  session: (id) => (id === "sess-1" ? "Planner" : undefined),
}

const request = (extra: Partial<TendStationRequest>): TendStationRequest => ({
  id: "req-1",
  from: { kind: "station", stationId: "backlog" },
  to: "workers",
  kind: "delegate",
  input: { goal: "Ship" },
  openedAt: isoAt(-14 * MINUTE),
  outcome: { state: "pending" },
  ...extra,
})

describe("a station's request rows", () => {
  test("a waiting request names its sender; an asked one names where it went; kind and bodies pass through", () => {
    const rows = requestRowsFor(
      [
        request({}),
        request({ id: "req-2", from: { kind: "agent", sessionId: "sess-1" } }),
        request({ id: "req-3", from: { kind: "user" }, kind: "Anything-Goes?" }),
        request({ id: "req-4", from: { kind: "station", stationId: "workers" }, to: "backlog", openedAt: isoAt(-2 * DAY), outcome: { state: "settled", result: [1, 2], at: isoAt(-1.5 * DAY), by: { kind: "agent", sessionId: "sess-1" } } }),
        request({ id: "req-5", from: { kind: "station", stationId: "workers" }, to: "gone", outcome: { state: "refused", refusal: "Station gone is no longer on this daemon.", at: isoAt(-1.5 * DAY) } }),
        request({ id: "req-6", from: { kind: "agent", sessionId: "sess-unknown" } }),
        request({ id: "req-7", outcome: { state: "pending", progress: "waiting for disk" } }),
      ],
      "workers",
      names,
      NOW,
    )
    expect(rows.map((row) => [row.party, row.kind, row.age, row.state])).toEqual([
      ["from Backlog", "delegate", "14m", "pending"],
      ["from Planner", "delegate", "14m", "pending"],
      ["from you", "Anything-Goes?", "14m", "pending"],
      ["to Backlog", "delegate", "2d", "settled"],
      ["to gone", "delegate", "14m", "refused"],
      ["from sess-unknown", "delegate", "14m", "pending"],
      ["from Backlog", "delegate", "14m", "pending"],
    ])
    expect(rows[6]!.progress).toBe("waiting for disk")
    expect(rows[0]).not.toHaveProperty("progress")
    expect(rows[0]).not.toHaveProperty("answer")
    expect(rows[3]!.answeredBy).toBe("Planner")
    expect(rows[4]).not.toHaveProperty("answeredBy")
    expect(rows[3]!.answer).toEqual({ result: [1, 2] })
    expect(rows[4]!.answer).toEqual({ refusal: "Station gone is no longer on this daemon." })
    expect(rows[0]!.input).toEqual({ goal: "Ship" })
  })

  test("fresh, in-flight requests and answered ones are not stuck, so the header has no words", () => {
    const fresh = [
      request({ openedAt: isoAt(-1 * MINUTE) }),
      request({ id: "req-2", from: { kind: "station", stationId: "workers" }, to: "pantry", kind: "database", openedAt: isoAt(-2 * MINUTE) }),
      request({ id: "req-3", openedAt: isoAt(-2 * DAY), outcome: { state: "settled", result: null, at: isoAt(-1 * DAY) } }),
    ]
    expect(stuckRequests(fresh, NOW)).toEqual([])
    expect(stuckRequestWords([], "workers", names)).toBe("")
  })

  test("requests past the threshold say what waits on whom, grouped by who sent them, or by the station asked and what for", () => {
    const asked = (id: string, kind: string, to = "pantry") =>
      request({ id, from: { kind: "station", stationId: "workers" }, to, kind, openedAt: isoAt(-(STUCK_AFTER + MINUTE)) })
    const stuck = stuckRequests(
      [
        asked("db-1", "database"),
        asked("db-2", "database"),
        { ...asked("db-fresh", "database"), openedAt: isoAt(-MINUTE) },
        request({ id: "in-1", from: { kind: "station", stationId: "backlog" }, to: "workers", kind: "delegate", openedAt: isoAt(-STUCK_AFTER) }),
        request({ id: "in-2", from: { kind: "user" }, to: "workers", kind: "ship", openedAt: isoAt(-STUCK_AFTER) }),
      ],
      NOW,
    )
    expect(stuck.map((row) => row.id)).toEqual(["db-1", "db-2", "in-1", "in-2"])
    expect(stuckRequestWords(stuck.slice(0, 2), "workers", { ...names, station: (id) => (id === "pantry" ? "Pantry" : names.station(id)) }))
      .toBe("2 waiting on Pantry for a database")
    expect(stuckRequestWords(stuck, "workers", { ...names, station: (id) => (id === "pantry" ? "Pantry" : names.station(id)) }))
      .toBe("2 waiting on Pantry for a database · 1 from Backlog waiting for an answer · 1 you sent, still waiting")
    expect(stuckRequestWords([stuck[2]!, stuck[2]!], "workers", names)).toBe("2 from Backlog waiting for an answer")
  })

  test("the station's own requests on its own page read without its name or the request's internal kind", () => {
    const own = (id: string, kind: string) =>
      request({ id, from: { kind: "station", stationId: "prs" }, to: "prs", kind, openedAt: isoAt(-(STUCK_AFTER + MINUTE)) })
    const prsNames: RequestNames = { ...names, station: (id) => (id === "prs" ? "Pull Requests" : names.station(id)) }
    const words = stuckRequestWords([own("b-1", "babysitting"), own("b-2", "babysitting"), own("r-1", "rebase")], "prs", prsNames)
    expect(words).toBe("3 waiting for an answer")
    expect(words).not.toContain("Pull Requests")
    expect(words).not.toContain("babysitting")
  })

  test("another station's or session's requests name who sent them", () => {
    const from = (id: string, author: TendStationRequest["from"]) =>
      request({ id, from: author, to: "workers", kind: "delegate", openedAt: isoAt(-(STUCK_AFTER + MINUTE)) })
    expect(stuckRequestWords(
      [from("a", { kind: "station", stationId: "backlog" }), from("b", { kind: "agent", sessionId: "sess-1" }), from("c", { kind: "station", stationId: "backlog" })],
      "workers",
      names,
    )).toBe("2 from Backlog waiting for an answer · 1 from Planner waiting for an answer")
  })
})
