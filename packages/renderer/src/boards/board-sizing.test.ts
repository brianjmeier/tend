
import { describe, expect, test } from "bun:test"

import {
  columnWidthOf,
  isStubStation,
  isUnreachable,
  liveSessionsOf,
} from "./board-sizing"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"

const aSession = (id: string, alive: boolean): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const aStation = (
  sessions: readonly TendBoardSession[] = [],
  frame: TendBoardStation["frame"] = null,
): TendBoardStation => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame,
})

const unreachable = {
  kind: "reconnecting",
  detail: 'The machine "dev-brian" is unreachable.',
} as const

describe("the signals", () => {
  test("counts only the sessions that are running", () => {
    expect(
      liveSessionsOf(
        aStation([aSession("a", true), aSession("b", false), aSession("c", true)]),
      ),
    ).toBe(2)
  })

  test("reads the reconnecting frame as the machine being out of reach", () => {
    expect(isUnreachable(aStation([], unreachable))).toBe(true)
  })

  test("reads a machine past the window the same way, so its column stays a stub", () => {
    const sustained = aStation([aSession("a", false)], { kind: "machine-unreachable", detail: 'The machine "dev-brian" is unreachable.' })
    expect(isUnreachable(sustained)).toBe(true)
    expect(columnWidthOf(sustained)).toBe("stub")
  })

  test("reads no other frame that way", () => {
    for (const kind of [
      "provisioning",
      "building",
      "loop-failing",
      "station-unavailable",
      "reload-failing",
    ] as const) {
      expect(isUnreachable(aStation([], { kind, detail: "…" }))).toBe(false)
    }
    expect(isUnreachable(aStation())).toBe(false)
  })
})

describe("what a station earns of the row", () => {
  test("live work buys the wider column", () => {
    expect(columnWidthOf(aStation([aSession("a", true)]))).toBe("wide")
  })

  test("a resting history buys nothing — it is the past, not the work", () => {
    expect(
      columnWidthOf(
        aStation([aSession("a", false), aSession("b", false), aSession("c", false)]),
      ),
    ).toBe("standard")
  })

  test("an empty station stands at the ordinary width", () => {
    expect(columnWidthOf(aStation())).toBe("standard")
  })
})

describe("a stub", () => {
  test("is a station out of reach with nothing running", () => {
    const station = aStation([aSession("a", false)], unreachable)

    expect(isStubStation(station)).toBe(true)
    expect(columnWidthOf(station)).toBe("stub")
  })

  test("is not one while a session is still alive on it", () => {
    const station = aStation(
      [aSession("a", true), aSession("b", false)],
      unreachable,
    )

    expect(isStubStation(station)).toBe(false)
    expect(columnWidthOf(station)).toBe("wide")
  })

  test("is not one merely for being empty, or for any other frame", () => {
    expect(isStubStation(aStation())).toBe(false)
    expect(
      isStubStation(
        aStation([], { kind: "loop-failing", detail: "poll: gh timeout" }),
      ),
    ).toBe(false)
  })
})
