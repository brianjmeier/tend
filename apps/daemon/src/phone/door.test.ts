import { expect, test } from "bun:test"

import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { sealFingerprint } from "../../../../packages/protocol/src/seal"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Serve } from "../../../../packages/world/src/index"
import type { Device } from "./devices"
import { REVOKED, sealedDoor, type DoorDevices } from "./door"
import { relayLink } from "./link"
import { relayInProcess } from "./test-support/relay"
import { sealedClient } from "./test-support/phone"

const RELAY = "http://relay.test"

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

test("a device that stops being held is refused its next call in words, even while its line stays open", async () => {
  const fake = fakeWorld(FAKE_START)
  const { crypto, random } = fake.world
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random, crypto })
  const signing = await crypto.mint("sign")
  const agreement = await crypto.mint("agree")
  const fingerprint = (await sealFingerprint(crypto, agreement.publicJwk))!
  const phoneKey = await crypto.mint("sign")
  const device: Device = { id: "the-phone", name: "the phone", paired: "2026-11-23T09:00:00.000Z", seen: "2026-11-23T09:00:00.000Z", key: { kty: "EC", crv: "P-256", x: phoneKey.publicJwk.x!, y: phoneKey.publicJwk.y! } }
  let holding = true
  const kept: DoorDevices = { pair: async () => ({ kind: "paired", device }), known: async () => device, holds: () => holding, seen: async () => {}, opened: () => () => {} }
  const served: string[] = []
  const serve: Serve = async (asked) => {
    served.push(asked.path)
    return { kind: "whole", status: 200, headers: [], body: new TextEncoder().encode("[]") }
  }
  const link = relayLink({
    relay: RELAY,
    key: signing,
    route: (await routeIdOf(crypto, signing.publicJwk))!,
    lines: fake.lines,
    clock: fake.clock,
    crypto,
    door: (carrier) => sealedDoor({ crypto, random, key: agreement, fingerprint, clock: fake.clock, serve, app: "the-app-credential", devices: kept, carrier, report: () => {} }),
    changed: () => {},
    report: () => {},
  })
  for (let at = 0; at < 2_000 && link.state().kind !== "up"; at += 1) await turn()
  const state = link.state()
  if (state.kind !== "up") throw new Error("the link is not up")
  const client = await sealedClient(fake.lines, crypto, state.pipes, fingerprint)
  const verdict = await client.pair("ABCD2345", phoneKey, "the phone", fingerprint)
  const held = await client.request("POST", "/v1/rpc/tendies.list", {})
  holding = false
  const dropped = await client.request("POST", "/v1/rpc/tendies.list", {})
  link.stop()
  expect([verdict.kind, held.status, dropped.status, JSON.parse(new TextDecoder().decode(dropped.body)), served]).toEqual(["admitted", 200, 401, { error: { kind: "unauthorized", why: REVOKED } }, ["/v1/rpc/tendies.list"]])
})
