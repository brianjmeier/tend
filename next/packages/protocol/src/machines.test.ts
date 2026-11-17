import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { machineEntry } from "./machines"

describe("a machine entry", () => {
  test("decodes the machine a daemon runs on, a connected link and a link that is not connected", () => {
    const entries = [
      { kind: "here", machine: "local" },
      { kind: "connected", machine: "devbox" },
      { kind: "notConnected", machine: "devbox", lastConnected: "2026-11-11T11:25:00.000Z" },
      { kind: "notConnected", machine: "devbox", lastConnected: null },
    ]
    expect(entries.map((entry) => decodeWith(machineEntry, entry))).toEqual(entries.map((value) => ({ kind: "decoded", value }) as never))
  })

  test("refuses a link that is not connected and does not say when it last was", () => {
    expect(decodeWith(machineEntry, { kind: "notConnected", machine: "devbox" }).kind).toBe("refused")
  })

  test("refuses a field its kind does not have", () => {
    expect(decodeWith(machineEntry, { kind: "connected", machine: "devbox", lastConnected: null }).kind).toBe("refused")
    expect(decodeWith(machineEntry, { kind: "away", machine: "devbox" }).kind).toBe("refused")
  })
})
