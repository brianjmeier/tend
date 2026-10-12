import { describe, expect, test } from "bun:test"

import {
  decodeGatewayStatus,
  decodeLineAudience,
  decodeLinesAnswer,
  decodePairAnswer,
  decodeSessionAnswer,
  encodeLineAudience,
  gatewayBusyBody,
  GATEWAY_BUSY_CODE,
  GATEWAY_BUSY_SENTENCE,
  GATEWAY_BUSY_STATUS,
  sessionProofMessage,
  type GatewayStatus,
} from "./phone-gateway-wire"

const status: GatewayStatus = {
  enabled: true,
  listening: true,
  port: 7420,
  address: "192.168.0.217",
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
      enabled: false, listening: false, port: 7420, address: null,
      addresses: [], away: null, devices: [], code: null, fingerprint: null, lines: [], relayUrl: null,
    }
    expect(decodeGatewayStatus(quiet)).toEqual(quiet)
  })

  test("the home link carries what the relay said it was, and refuses a door that is not a word", () => {
    const told: GatewayStatus = {
      ...status,
      away: { ...status.away!, relayBuild: "0.0.1-alpha.31", relayDoors: ["pipe"] },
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

  test("grant convergence preserves each enrolled machine's pending or confirmed state", () => {
    const withGrants: GatewayStatus = { ...status, grantConvergence: { revision: 8, machines: [
      { machineId: "a@dev.internal", state: "pending" }, { machineId: "b@dev.internal", state: "confirmed" },
    ] } }
    expect(decodeGatewayStatus(withGrants)).toEqual(withGrants)
    expect(() => decodeGatewayStatus({ ...withGrants, grantConvergence: { revision: 8, machines: [{ machineId: "a", state: "done" }] } })).toThrow("grantConvergence.machines[0]")
    expect(() => decodeGatewayStatus({ ...withGrants, grantConvergence: { revision: 8, machines: [{ machineId: "a", state: "pending" }, { machineId: "a", state: "confirmed" }] } })).toThrow("repeats a machine")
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
    expect(() => decodePairAnswer({ deviceId: "d1", token: "ab" })).toThrow('unknown key "token"')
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
    expect(decodeLinesAnswer({ fingerprint: null, lines: [] })).toEqual({ fingerprint: null, lines: [] })
    expect(() => decodeLinesAnswer({ fingerprint: 7, lines: [] })).toThrow("lines.fingerprint")
    expect(() => decodeLinesAnswer({ fingerprint: "f", lines: [{ kind: "lan" }] })).toThrow("lines[0].url")
    const machine = { machineId: "brian@devbox", routeId: "c".repeat(26), fingerprint: "a".repeat(32), line: `wss://relay.example/r/${"c".repeat(26)}/pipe` }
    expect(decodeLinesAnswer({ ...lines, machines: [machine] })).toEqual({ ...lines, machines: [machine] })
    expect(() => decodeLinesAnswer({ ...lines, machines: [{ ...machine, routeId: "d".repeat(26) }] })).toThrow("machines[0]")
    expect(() => decodeLinesAnswer({ ...lines, machines: [{ ...machine, line: "https://evil.example/script" }] })).toThrow("machines[0]")
  })

  test("the busy answer is the one gateways send", () => {
    expect(GATEWAY_BUSY_STATUS).toBe(429)
    expect(GATEWAY_BUSY_CODE).toBe("gateway-busy")
    expect(GATEWAY_BUSY_SENTENCE.length).toBeGreaterThan(20)
    expect(JSON.parse(gatewayBusyBody())).toEqual({ error: { code: GATEWAY_BUSY_CODE, message: GATEWAY_BUSY_SENTENCE } })
  })
})

describe("the session proof's audience (D038, amended by LD-10a)", () => {
  const fingerprint = "abcdefghijklmnopqrstuvwxyz234567"
  const machine = "cdefghijklmnopqrstuvwxyzab"

  test("what a phone signs is versioned and names the route and that route's seal", () => {
    expect(sessionProofMessage("0f1e", "dev-1", 1_700, { route: "home", fingerprint })).toBe(
      `tend-session/2.0f1e.dev-1.1700.home.${fingerprint}`,
    )
    expect(sessionProofMessage("0f1e", "dev-1", 1_700, { route: machine, fingerprint })).toBe(
      `tend-session/2.0f1e.dev-1.1700.${machine}.${fingerprint}`,
    )
    expect(sessionProofMessage("0f1e", "dev-1", 1_700, { route: "home", fingerprint })).not.toStartWith("0f1e.")
  })

  test("the door's word is the home or a machine route, then a seal fingerprint, and nothing else", () => {
    expect(decodeLineAudience(`home.${fingerprint}`)).toEqual({ route: "home", fingerprint })
    expect(decodeLineAudience(`${machine}.${fingerprint}`)).toEqual({ route: machine, fingerprint })
    expect(encodeLineAudience({ route: machine, fingerprint })).toBe(`${machine}.${fingerprint}`)
    for (const refused of [
      null,
      undefined,
      "",
      "home",
      fingerprint,
      `Home.${fingerprint}`,
      `${machine.slice(1)}.${fingerprint}`,
      `home.${fingerprint.slice(1)}`,
      `home.${fingerprint}.${fingerprint}`,
      ` home.${fingerprint}`,
      `home.${fingerprint.toUpperCase()}`,
    ]) {
      expect(decodeLineAudience(refused)).toBeUndefined()
    }
  })
})
