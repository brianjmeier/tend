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
