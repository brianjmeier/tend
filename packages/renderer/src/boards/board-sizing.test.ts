/**
 * What a context earns of the row, and when it stops earning a column at
 * all. The rule is only as honest as the signals it reads, so every test
 * here names the signal it is standing on.
 */

import { describe, expect, test } from "bun:test"

import {
  columnWidthOf,
  isStubContext,
  isUnreachable,
  liveSessionsOf,
} from "./board-sizing"
import type { TendBoardContext, TendBoardSession } from "../../../protocol/src/client"

const aSession = (id: string, alive: boolean): TendBoardSession => ({
  id,
  displayName: id,
  alive,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const aContext = (
  sessions: readonly TendBoardSession[] = [],
  frame: TendBoardContext["frame"] = null,
): TendBoardContext => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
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
        aContext([aSession("a", true), aSession("b", false), aSession("c", true)]),
      ),
    ).toBe(2)
  })

  test("reads the reconnecting frame as the machine being out of reach", () => {
    expect(isUnreachable(aContext([], unreachable))).toBe(true)
  })

  test("reads no other frame that way", () => {
    for (const kind of [
      "provisioning",
      "loop-failing",
      "context-unavailable",
      "reload-failing",
    ] as const) {
      expect(isUnreachable(aContext([], { kind, detail: "…" }))).toBe(false)
    }
    expect(isUnreachable(aContext())).toBe(false)
  })
})

describe("what a context earns of the row", () => {
  test("live work buys the wider column", () => {
    expect(columnWidthOf(aContext([aSession("a", true)]))).toBe("wide")
  })

  test("a resting history buys nothing — it is the past, not the work", () => {
    expect(
      columnWidthOf(
        aContext([aSession("a", false), aSession("b", false), aSession("c", false)]),
      ),
    ).toBe("standard")
  })

  test("an empty context stands at the ordinary width", () => {
    expect(columnWidthOf(aContext())).toBe("standard")
  })
})

describe("a stub", () => {
  test("is a context out of reach with nothing running", () => {
    const context = aContext([aSession("a", false)], unreachable)

    expect(isStubContext(context)).toBe(true)
    expect(columnWidthOf(context)).toBe("stub")
  })

  test("is not one while a session is still alive on it", () => {
    /* Losing sight of a machine must never hide the work standing on it. */
    const context = aContext(
      [aSession("a", true), aSession("b", false)],
      unreachable,
    )

    expect(isStubContext(context)).toBe(false)
    expect(columnWidthOf(context)).toBe("wide")
  })

  test("is not one merely for being empty, or for any other frame", () => {
    expect(isStubContext(aContext())).toBe(false)
    expect(
      isStubContext(
        aContext([], { kind: "loop-failing", detail: "poll: gh timeout" }),
      ),
    ).toBe(false)
  })
})
