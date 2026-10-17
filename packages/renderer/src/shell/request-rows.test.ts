import { DAY, MINUTE, testClock } from "../../../protocol/src/test-clock"
import { describe, expect, test } from "bun:test"

import type { TendStationRequest } from "../../../protocol/src/client"
import { requestCountWords, requestRowsFor, type RequestNames } from "./request-rows"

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

  test("the header's count is neutral words, and nothing when nothing stands", () => {
    expect(requestCountWords({ waiting: 0, asked: 0 })).toBe("")
    expect(requestCountWords({ waiting: 0, asked: 1 })).toBe("1 outgoing request")
    expect(requestCountWords({ waiting: 0, asked: 1 }, "short")).toBe("1 outgoing")
    expect(requestCountWords(undefined)).toBe("")
    expect(requestCountWords({ waiting: 1, asked: 0 })).toBe("1 request waiting")
    expect(requestCountWords({ waiting: 2, asked: 0 })).toBe("2 requests waiting")
    expect(requestCountWords({ waiting: 2, asked: 3 })).toBe("2 requests waiting · 3 outgoing requests")
    expect(requestCountWords({ waiting: 0, asked: 3 })).toBe("3 outgoing requests")
    expect(requestCountWords({ waiting: 2, asked: 3 }, "short")).toBe("2 waiting · 3 outgoing")
  })
})
