import { describe, expect, test } from "bun:test"

import cases from "./connection-state-cases.json"
import {
  DEFAULT_HEARTBEAT_POLICY,
  decodeConnectionState,
  decodeHeartbeatPolicy,
  describeConnectionState,
  heartbeatDeadAfterMs,
  isConnectionState,
  isDisconnectedState,
  RECONNECT_GRACE_MS,
} from "./connection-state"

const refuse = (why: string): never => { throw new Error(why) }

describe("the connection state, pinned to the cross-language table", () => {
  test.each(cases.cases.map((row) => [row.name, row] as const))("%s", (_name, row) => {
    const state = decodeConnectionState(row.json, refuse)
    expect(JSON.parse(JSON.stringify(state))).toEqual(row.json)
    expect(describeConnectionState(state, row.subject)).toBe(row.sentence)
    expect(isConnectionState(row.json)).toBe(true)
  })

  test.each(cases.refused.map((row) => [row.name, row] as const))("refuses %s", (_name, row) => {
    expect(() => decodeConnectionState(row.json, refuse)).toThrow()
    expect(isConnectionState(row.json)).toBe(false)
  })

  test("connected and a tolerated miss are not disconnection", () => {
    expect(isDisconnectedState({ kind: "connected" })).toBe(false)
    expect(isDisconnectedState({ kind: "heartbeat-missed", missed: 2, of: 4 })).toBe(false)
    expect(isDisconnectedState({ kind: "reconnecting", attempt: 1 })).toBe(true)
    expect(isDisconnectedState({ kind: "daemon-not-running" })).toBe(true)
  })
})

describe("the heartbeat policy", () => {
  test("defaults to five seconds and four misses: dead after twenty seconds of silence, never one miss", () => {
    expect(DEFAULT_HEARTBEAT_POLICY).toEqual({ intervalMs: 5_000, missesBeforeDead: 4 })
    expect(heartbeatDeadAfterMs(DEFAULT_HEARTBEAT_POLICY)).toBe(20_000)
    expect(decodeHeartbeatPolicy({}, refuse)).toEqual(DEFAULT_HEARTBEAT_POLICY)
    expect(RECONNECT_GRACE_MS).toBe(300_000)
  })

  test("a configured value is taken inside its bounds and refused outside them", () => {
    expect(decodeHeartbeatPolicy({ intervalMs: 10_000, missesBeforeDead: 5 }, refuse)).toEqual({ intervalMs: 10_000, missesBeforeDead: 5 })
    expect(() => decodeHeartbeatPolicy({ missesBeforeDead: 1 }, refuse)).toThrow("between 2 and 20")
    expect(() => decodeHeartbeatPolicy({ intervalMs: 500 }, refuse)).toThrow("between 1000 and 60000")
    expect(() => decodeHeartbeatPolicy({ intervalMs: "5000" }, refuse)).toThrow()
  })
})

describe("a machine that is updating", () => {
  test("names the build it moves to while it deploys", () => {
    const state = decodeConnectionState({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null }, refuse)
    expect(describeConnectionState(state, "dev-brian")).toBe("dev-brian · updating to alpha.86")
  })

  test("counts the stations it has loaded once the new build serves", () => {
    const state = decodeConnectionState({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86+3f2a9c1", loading: { activated: 3, of: 7 } }, refuse)
    expect(describeConnectionState(state, "dev-brian")).toBe("dev-brian · alpha.86 · loading 3 of 7 stations")
    expect(JSON.parse(JSON.stringify(state))).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86+3f2a9c1", loading: { activated: 3, of: 7 } })
  })

  test("is not a disconnection", () => {
    expect(isDisconnectedState({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })).toBe(false)
  })

  test.each([
    ["a missing loading", { kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" }],
    ["a target that is not a build", { kind: "updating", from: "0.0.1-alpha.85", to: "", loading: null }],
    ["a count past its total", { kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: { activated: 7, of: 7 } }],
    ["an empty total", { kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: { activated: 0, of: 0 } }],
  ])("refuses %s", (_name, json) => {
    expect(() => decodeConnectionState(json, refuse)).toThrow()
  })
})

describe("a named cause", () => {
  const refuse = (message: string): never => { throw new Error(message) }

  test("travels on the wire and replaces the reason in the status line", () => {
    const state = decodeConnectionState({ kind: "exhausted", attempts: 4, reason: "transport", cause: "its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)" }, refuse)
    expect(describeConnectionState(state, "dev-brian")).toBe(
      "dev-brian is still unreachable after 4 reconnect attempts; Tend keeps trying. Last failure: its Tend service has settings this build doesn't recognise (50-CPUWeight.conf).",
    )
  })

  test.each([["an empty cause", ""], ["a cause over two lines", "one\ntwo"], ["a cause that is not text", 7]])("refuses %s", (_name, cause) => {
    expect(() => decodeConnectionState({ kind: "reconnect-failed", attempt: 1, reason: "transport", cause }, refuse)).toThrow("connection.cause")
  })
})
