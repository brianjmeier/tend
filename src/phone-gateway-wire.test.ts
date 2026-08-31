import { describe, expect, test } from "bun:test"

import {
  decodeGatewayStatus,
  decodePairAnswer,
  decodeSessionAnswer,
  type GatewayStatus,
} from "./phone-gateway-wire"

const status: GatewayStatus = {
  enabled: true,
  listening: true,
  port: 7420,
  address: "192.168.0.217",
  url: "http://192.168.0.217:7420",
  addresses: [{ kind: "lan", address: "192.168.0.217" }],
  away: { state: "connected", since: "2026-08-30T10:00:00.000Z", url: "https://r/h/abc", relay: "wss://r/hosts" },
  devices: [
    { id: "d1", name: "Brian's phone", pairedAt: "2026-08-29T00:00:00.000Z", lastSeenAt: "2026-08-30T10:00:00.000Z", lastSeenVia: "away", connected: true },
  ],
  code: { code: "ABCD-EFGH", expiresAt: "2026-08-30T10:10:00.000Z", url: "https://r/h/abc/#pair=ABCD-EFGH" },
}

describe("the gateway's wire shapes", () => {
  test("a status the gateway spoke decodes to itself, and a quiet one too", () => {
    expect(decodeGatewayStatus(JSON.parse(JSON.stringify(status)))).toEqual(status)
    const quiet: GatewayStatus = {
      enabled: false, listening: false, port: 7420, address: null, url: null,
      addresses: [], away: null, devices: [], code: null,
    }
    expect(decodeGatewayStatus(quiet)).toEqual(quiet)
  })

  test("a drifted status refuses by name", () => {
    expect(() => decodeGatewayStatus({ ...status, extra: 1 })).toThrow('unknown key "extra"')
    expect(() => decodeGatewayStatus({ ...status, away: { ...status.away, state: "open" } })).toThrow("away.state")
    expect(() => decodeGatewayStatus({ ...status, devices: [{ id: "x" }] })).toThrow("devices[0].name")
    expect(() => decodeGatewayStatus({ ...status, devices: [{ ...status.devices[0], connected: "yes" }] })).toThrow("devices[0].connected")
    expect(() => decodeGatewayStatus({ ...status, code: { code: "A" } })).toThrow("code.expiresAt")
  })

  test("the pairing and session answers decode exactly", () => {
    expect(decodePairAnswer({ deviceId: "d1" })).toEqual({ deviceId: "d1" })
    expect(decodePairAnswer({ deviceId: "d1", token: "ab" })).toEqual({ deviceId: "d1", token: "ab" })
    expect(() => decodePairAnswer({ deviceId: "d1", secret: "x" })).toThrow('unknown key "secret"')
    expect(decodeSessionAnswer({ deviceId: "d1", expiresAt: "2026-08-30T11:00:00.000Z" })).toEqual({
      deviceId: "d1",
      expiresAt: "2026-08-30T11:00:00.000Z",
    })
    expect(() => decodeSessionAnswer({ deviceId: "d1" })).toThrow("session.expiresAt")
  })
})
