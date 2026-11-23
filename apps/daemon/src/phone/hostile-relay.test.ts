import { expect, test } from "bun:test"

import { lineControl } from "../../../../packages/protocol/src/phone"
import { ROUTE_PIPE_BACKLOG_CODE, ROUTE_PIPES_FULL_CODE, ROUTE_PIPES_PER_ROUTE, ROUTE_REFUSED_CODE, ROUTE_UNADMITTED_PIPES, routeIdOf } from "../../../../packages/protocol/src/relay"
import { phoneHello, sealFingerprint, type Seal } from "../../../../packages/protocol/src/seal"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Serve } from "../../../../packages/world/src/index"
import { devices } from "./devices"
import { REFUSED_CODE, sealedDoor } from "./door"
import { relayLink, type PipeDoor, type RelayLink } from "./link"
import { hostileRelay, NONCE, type HostileRelay } from "./test-support/hostile-relay"

const RELAY = "http://relay.test"
const FOLDER = "/daemon/phone"

const healthOnly: Serve = async () => ({ kind: "whole", status: 200, headers: [], body: new TextEncoder().encode("{}") })

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const waitFor = async <T>(read: () => T, holds: (seen: T) => boolean): Promise<T> => {
  for (let at = 0; at < 2_000 && !holds(read()); at += 1) await turn()
  return read()
}

type Hostile = { readonly fake: FakeWorld; readonly relay: HostileRelay; readonly link: RelayLink; readonly fingerprint: string; readonly served: string[] }

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, at) => from + at)

const dialledBy = async (door: "sealed" | "admitting"): Promise<Hostile> => {
  const fake = fakeWorld(FAKE_START)
  const { crypto, random } = fake.world
  const relay = hostileRelay(fake.lines, RELAY)
  const signing = await crypto.mint("sign")
  const agreement = await crypto.mint("agree")
  const route = (await routeIdOf(crypto, signing.publicJwk))!
  const fingerprint = (await sealFingerprint(crypto, agreement.publicJwk))!
  const store = await devices(fake.world, FOLDER)
  const served: string[] = []
  const serve: Serve = async (asked) => {
    served.push(asked.path)
    return healthOnly(asked)
  }
  const link = relayLink({
    relay: RELAY,
    key: signing,
    route,
    lines: fake.lines,
    clock: fake.clock,
    crypto,
    door: (carrier): PipeDoor => {
      if (door === "admitting") {
        carrier.admit()
        return { heard: () => {}, ended: () => {} }
      }
      return sealedDoor({ crypto, random, key: agreement, fingerprint, clock: fake.clock, serve, app: "the-app-credential", devices: { ...store, opened: () => () => {} }, carrier, report: () => {} })
    },
    changed: () => {},
    report: () => {},
  })
  await waitFor(() => relay.dialled(), (dialled) => dialled)
  return { fake, relay, link, fingerprint, served }
}

const greeted = async (hostile: Hostile): Promise<void> => {
  hostile.relay.challenge(NONCE)
  await waitFor(() => hostile.relay.claims(), (claims) => claims === 1)
  hostile.relay.hello()
  await waitFor(() => hostile.link.state().kind, (kind) => kind === "up")
}

const sealedOn = async (hostile: Hostile, id: number): Promise<Seal> => {
  const hello = await phoneHello(hostile.fake.world.crypto, hostile.fingerprint)
  hostile.relay.chunk(id, hello.hello)
  const welcomed = await waitFor(() => hostile.relay.toPipe(id), (sent) => sent.length >= 2)
  return hello.finish(welcomed[0]!)
}

const closedIds = (relay: HostileRelay, code: number): readonly number[] => relay.closed().filter((one) => one.code === code).map((one) => one.id)

test("a relay that opens a pipe before its hello, or more strangers than a route holds, has each extra one closed at once, and the daemon seals only the ones it holds", async () => {
  const hostile = await dialledBy("sealed")
  hostile.relay.open(100)
  await waitFor(() => hostile.relay.closed().length, (length) => length === 1)
  const beforeHello = [closedIds(hostile.relay, ROUTE_REFUSED_CODE), hostile.link.pipes()]
  await greeted(hostile)
  const { crypto } = hostile.fake.world
  for (const id of range(1, 40)) {
    hostile.relay.open(id)
    hostile.relay.chunk(id, (await phoneHello(crypto, hostile.fingerprint)).hello)
  }
  await waitFor(() => range(1, ROUTE_UNADMITTED_PIPES).every((id) => hostile.relay.toPipe(id).length >= 2), (all) => all)
  await waitFor(() => hostile.relay.closed().length, (length) => length >= 33)
  expect([beforeHello, closedIds(hostile.relay, ROUTE_PIPES_FULL_CODE), hostile.link.pipes(), range(ROUTE_UNADMITTED_PIPES + 1, 40).filter((id) => hostile.relay.toPipe(id).length > 0)]).toEqual([
    [[100], 0],
    range(ROUTE_UNADMITTED_PIPES + 1, 40),
    ROUTE_UNADMITTED_PIPES,
    [],
  ])
})

test("a link holds at most as many pipes as a route has, however many the relay opens", async () => {
  const hostile = await dialledBy("admitting")
  await greeted(hostile)
  for (const id of range(1, 40)) hostile.relay.open(id)
  await waitFor(() => hostile.relay.closed().length, (length) => length >= 40 - ROUTE_PIPES_PER_ROUTE)
  expect([hostile.link.pipes(), closedIds(hostile.relay, ROUTE_PIPES_FULL_CODE)]).toEqual([ROUTE_PIPES_PER_ROUTE, range(ROUTE_PIPES_PER_ROUTE + 1, 40)])
})

test("a stranger that declares a body is closed before a byte of it is held, and nothing is served", async () => {
  const hostile = await dialledBy("sealed")
  await greeted(hostile)
  hostile.relay.open(1)
  const seal = await sealedOn(hostile, 1)
  hostile.relay.chunk(1, await seal.seal(lineControl({ kind: "request", id: 1, method: "POST", path: "/v1/rpc/tendies.list", bytes: 8 * 1024 * 1024 })))
  const closed = await waitFor(() => hostile.relay.closed(), (seen) => seen.length > 0)
  expect([closed.map((one) => [one.id, one.code]), hostile.link.pipes(), hostile.served]).toEqual([[[1, REFUSED_CODE]], 0, []])
})

test("a relay that sends frames without waiting for acks has the pipe closed once more than the backlog is unread", async () => {
  const hostile = await dialledBy("sealed")
  await greeted(hostile)
  hostile.relay.open(1)
  await sealedOn(hostile, 1)
  const frame = new Uint8Array(3 * 1024 * 1024)
  for (let at = 0; at < 3; at += 1) hostile.relay.chunk(1, frame)
  const closed = await waitFor(() => hostile.relay.closed(), (seen) => seen.length > 0)
  expect([closed.map((one) => [one.id, one.code]), hostile.link.pipes()]).toEqual([[[1, ROUTE_PIPE_BACKLOG_CODE]], 0])
})
