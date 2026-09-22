import { describe, expect, test } from "bun:test"

import {
  decodeGatewayStatus,
  decodeLinesAnswer,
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
  code: { code: "ABCD-EFGH", expiresAt: "2026-08-30T10:10:00.000Z", url: "https://r/h/abc/#pair=ABCD-EFGH&key=abcdefghijklmnopqrstuvwxyz234567" },
  fingerprint: "abcdefghijklmnopqrstuvwxyz234567",
  lines: [
    { kind: "lan", url: "ws://192.168.0.217:7420/pipe" },
    { kind: "ipv6", url: "ws://[2001:db8::1]:7420/pipe" },
    { kind: "relay", url: "wss://r/h/abc/pipe" },
  ],
  relayUrl: "wss://r/hosts",
}

describe("the gateway's wire shapes", () => {
  test("a status the gateway spoke decodes to itself, and a quiet one too", () => {
    expect(decodeGatewayStatus(JSON.parse(JSON.stringify(status)))).toEqual(status)
    const quiet: GatewayStatus = {
      enabled: false, listening: false, port: 7420, address: null, url: null,
      addresses: [], away: null, devices: [], code: null, fingerprint: null, lines: [], relayUrl: null,
    }
    expect(decodeGatewayStatus(quiet)).toEqual(quiet)
  })

  test("the home link carries what the relay said it was, and refuses a door that is not a word", () => {
    const told: GatewayStatus = {
      ...status,
      away: { ...status.away!, relayBuild: "0.0.1-alpha.31", relayDoors: ["hosts", "pipe", "machine"] },
    }
    expect(decodeGatewayStatus(JSON.parse(JSON.stringify(told)))).toEqual(told)
    expect(() => decodeGatewayStatus({ ...status, away: { ...status.away, relayDoors: [7] } })).toThrow("away.relayDoors[0]")
    expect(() => decodeGatewayStatus({ ...status, away: { ...status.away, relayDoors: "hosts" } })).toThrow("away.relayDoors")
    expect(() => decodeGatewayStatus({ ...status, away: { ...status.away, relayBuild: 31 } })).toThrow("away.relayBuild")
  })

  test("the home link carries its typed connection state", () => {
    const missed: GatewayStatus = { ...status, away: { ...status.away!, connection: { kind: "heartbeat-missed", missed: 2, of: 4 } } }
    expect(decodeGatewayStatus(JSON.parse(JSON.stringify(missed)))).toEqual(missed)
    expect(() => decodeGatewayStatus({ ...status, away: { ...status.away, connection: { kind: "asleep" } } })).toThrow("connection.kind")
  })

  test("a drifted status refuses by name", () => {
    expect(() => decodeGatewayStatus({ ...status, extra: 1 })).toThrow('unknown key "extra"')
    expect(() => decodeGatewayStatus({ ...status, lines: [{ kind: "carrier-pigeon", url: "x" }] })).toThrow("lines[0].kind")
    expect(() => decodeGatewayStatus({ ...status, addresses: [{ kind: "ipv4", address: "x" }] })).toThrow("addresses[0].kind")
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

  test("the lines answer decodes exactly", () => {
    const lines = { fingerprint: "abcdefghijklmnopqrstuvwxyz234567", lines: status.lines }
    expect(decodeLinesAnswer(JSON.parse(JSON.stringify(lines)))).toEqual(lines)
    /* A door that owns no key says so with null; anything else is refused. */
    expect(decodeLinesAnswer({ fingerprint: null, lines: [] })).toEqual({ fingerprint: null, lines: [] })
    expect(() => decodeLinesAnswer({ fingerprint: 7, lines: [] })).toThrow("lines.fingerprint")
    expect(() => decodeLinesAnswer({ fingerprint: "f", lines: [{ kind: "lan" }] })).toThrow("lines[0].url")
  })
})
