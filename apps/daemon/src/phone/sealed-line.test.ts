import { expect, test } from "bun:test"

import { BuildId, type Health } from "../../../../packages/protocol/src/index"
import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { sealFingerprint } from "../../../../packages/protocol/src/seal"
import type { Data } from "../../../../packages/view/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Serve } from "../../../../packages/world/src/index"
import { procedure, serve } from "../serve/index"
import { pulse } from "../serve/pulse"
import { BROKEN_CODE, REFUSED_CODE, sealedDoor } from "./door"
import { relayLink, type RelayLink } from "./link"
import { relayInProcess } from "./test-support/relay"
import { sealedClient, type SealedClient } from "./test-support/phone"

const RELAY = "http://relay.test"
const APP = "the-app-credential"
const DATA: Data = { roles: [], tendies: [], asks: [], drawn: [], pages: [], threads: [], published: [], waiting: [], machines: [], automations: [], deletions: [] }

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const eventually = async <T>(read: () => T, expected: T): Promise<void> => {
  for (let at = 0; at < 2_000 && !Bun.deepEquals(read(), expected); at += 1) await turn()
  expect(read()).toEqual(expected)
}

const frontDoor = (health: Health, calls: string[]): Serve =>
  serve({
    held: (_name, work) => work(),
    holds: async () => ({ kind: "whole", status: 403, headers: [], body: new Uint8Array() }),
    health,
    app: APP,
    holder: () => null,
    procedures: [
      procedure("roles.list", "app", async () => {
        calls.push("roles.list")
        return []
      }),
    ],
    mcp: { list: async () => [], call: async () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "no tools" } }) as never },
    data: () => DATA,
    live: () => ({ kind: "refused", error: "unknown", why: "nothing to follow" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  })

const HEALTH: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("phone-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }

type Answering = { readonly fake: FakeWorld; readonly link: RelayLink; readonly fingerprint: string; readonly calls: string[]; phone(fingerprint: string): Promise<SealedClient> }

const answering = async (health: Health): Promise<Answering> => {
  const fake = fakeWorld(FAKE_START)
  const { crypto } = fake.world
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto })
  const signing = await crypto.mint("sign")
  const agreement = await crypto.mint("agree")
  const route = (await routeIdOf(crypto, signing.publicJwk))!
  const fingerprint = (await sealFingerprint(crypto, agreement.publicJwk))!
  const calls: string[] = []
  const front = frontDoor(health, calls)
  const link = relayLink({
    relay: RELAY,
    key: signing,
    route,
    lines: fake.lines,
    clock: fake.clock,
    crypto,
    door: (carrier) => sealedDoor({ crypto, key: agreement, clock: fake.clock, serve: front, carrier, report: () => {} }),
    changed: () => {},
    report: () => {},
  })
  await eventually(() => link.state().kind, "up")
  const pipes = link.state()
  if (pipes.kind !== "up") throw new Error("the link is not up")
  return { fake, link, fingerprint, calls, phone: (expects) => sealedClient(fake.lines, crypto, pipes.pipes, expects) }
}

const jsonOf = (body: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(body))

test("a daemon answers its health to a phone on a sealed line through the relay", async () => {
  const { link, fingerprint, phone } = await answering(HEALTH)
  const client = await phone(fingerprint)
  const answered = await client.request("GET", "/v1/health", null)
  expect([answered.status, answered.ended, jsonOf(answered.body)]).toEqual([200, "end", HEALTH])
  link.stop()
})

test("a phone that has not paired is refused a procedure of the app's in words, and the procedure never runs", async () => {
  const { link, fingerprint, calls, phone } = await answering(HEALTH)
  const client = await phone(fingerprint)
  const answered = await client.request("POST", "/v1/rpc/roles.list", {})
  expect([answered.status, jsonOf(answered.body), calls]).toEqual([401, { error: { kind: "unauthorized", why: "this phone has not paired with this daemon" } }, []])
  link.stop()
})

test("a phone that expects another daemon is refused at the seal", async () => {
  const { link, phone } = await answering(HEALTH)
  const other = (await sealFingerprint(fakeWorld(FAKE_START).world.crypto, (await fakeWorld(FAKE_START + 1).world.crypto.mint("agree")).publicJwk))!
  const client = await phone(other)
  expect((await client.closed).code).toBe(REFUSED_CODE)
  link.stop()
})

test("a frame the phone sent once and sends again breaks the line", async () => {
  const { link, fingerprint, phone } = await answering(HEALTH)
  const client = await phone(fingerprint)
  await client.request("GET", "/v1/health", null)
  client.sendRaw(client.sentFrames()[0]!)
  expect((await client.closed).code).toBe(BROKEN_CODE)
  link.stop()
})

test("an answer larger than one sealed frame reaches the phone whole, in pieces, within the relay's bounds", async () => {
  const large: Health = { ...HEALTH, instance: "i".repeat(9 * 1024 * 1024) }
  const { link, fingerprint, fake, phone } = await answering(large)
  const client = await phone(fingerprint)
  const answered = await client.request("GET", "/v1/health", null)
  expect([answered.status, answered.ended, (jsonOf(answered.body) as Health).instance.length, fake.lines.open()]).toEqual([200, "end", large.instance.length, 2])
  link.stop()
})
