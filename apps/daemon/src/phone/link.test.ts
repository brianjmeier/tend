import { expect, test } from "bun:test"

import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { startRelay } from "../../../relay/src/program"
import type { KeyPair } from "../../../../packages/world/src/index"
import { LINK_LADDER_MS, LINK_PING_MS, relayLink, type LinkState, type PipeDoor, type RelayLink } from "./link"
import { relayInProcess, type InProcessRelay } from "./test-support/relay"

const RELAY = "http://relay.test"

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const settled = async (): Promise<void> => {
  for (let at = 0; at < 20; at += 1) await turn()
}

const eventually = async <T>(read: () => T, expected: T): Promise<void> => {
  for (let at = 0; at < 2_000 && !Bun.deepEquals(read(), expected); at += 1) await turn()
  expect(read()).toEqual(expected)
}

const passing = async (fake: FakeWorld, ms: number, step: number): Promise<void> => {
  for (let passed = 0; passed < ms; passed += step) {
    fake.clock.advance(step)
    await settled()
  }
}

type Linked = { readonly fake: FakeWorld; readonly relay: InProcessRelay; readonly key: KeyPair; readonly route: string; readonly link: RelayLink; readonly states: LinkState[] }

const linkOn = (fake: FakeWorld, key: KeyPair, route: string, states: LinkState[]): RelayLink => {
  const link: RelayLink = relayLink({
    relay: RELAY,
    key,
    route,
    lines: fake.lines,
    clock: fake.clock,
    crypto: fake.world.crypto,
    door: (): PipeDoor => ({ heard: () => {}, ended: () => {} }),
    changed: () => states.push(link.state()),
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`)
    },
  })
  return link
}

const linked = async (): Promise<Linked> => {
  const fake = fakeWorld(FAKE_START)
  const relay = relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const key = await fake.world.crypto.mint("sign")
  const route = (await routeIdOf(fake.world.crypto, key.publicJwk))!
  const states: LinkState[] = []
  const link = linkOn(fake, key, route, states)
  await eventually(() => link.state().kind, "up")
  return { fake, relay, key, route, link, states }
}

test("the link claims the route named by its key and learns where phones dial", async () => {
  const { relay, route, link } = await linked()
  expect(link.state()).toEqual({ kind: "up", pipes: `${RELAY}/r/${route}` })
  expect(relay.core.liveRoutes()).toEqual([route])
  link.stop()
})

test("the link pings often enough that a relay which cannot ping keeps the route for minutes", async () => {
  const { fake, relay, route, link } = await linked()
  expect(LINK_PING_MS).toBeLessThan(60_000)
  await passing(fake, 5 * 60_000, 5_000)
  expect([link.state().kind, relay.core.liveRoutes()]).toEqual(["up", [route]])
  link.stop()
})

test("a line that drops is dialled again on a ladder, and comes back up", async () => {
  const { fake, relay, route, link } = await linked()
  fake.lines.drop()
  relay.stop()
  await settled()
  expect(link.state()).toMatchObject({ kind: "dialling", why: "the relay closed the line (1006)" })
  const dials = (): number => fake.lines.dialed().length
  const before = dials()
  const waits: number[] = []
  for (const wait of LINK_LADDER_MS.slice(0, 4)) {
    await passing(fake, wait - 1, wait - 1)
    const early = dials()
    await passing(fake, 1, 1)
    waits.push(dials() - early)
  }
  expect([waits, dials() - before]).toEqual([[1, 1, 1, 1], 4])
  const back = relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  await passing(fake, LINK_LADDER_MS[4], 1_000)
  await eventually(() => [link.state().kind, back.core.liveRoutes()], ["up", [route]])
  link.stop()
})

test("a newer claim of the same route takes the line over, and the link says so and does not fight it until told to try again", async () => {
  const { fake, key, route, link, states } = await linked()
  const other = linkOn(fake, key, route, [])
  await eventually(() => [link.state(), other.state().kind], [{ kind: "taken" }, "up"])
  const dials = fake.lines.dialed().length
  await passing(fake, 5 * 60_000, 10_000)
  expect([fake.lines.dialed().length, link.state()]).toEqual([dials, { kind: "taken" }])
  link.retry()
  await eventually(() => [link.state().kind, other.state()], ["up", { kind: "taken" }])
  expect(states.map((one) => one.kind)).toContain("taken")
  link.stop()
  other.stop()
})

test("a stopped link closes its line and dials nothing more", async () => {
  const { fake, relay, link } = await linked()
  link.stop()
  await settled()
  const dials = fake.lines.dialed().length
  await passing(fake, 120_000, 10_000)
  expect([link.state(), fake.lines.dialed().length, relay.core.liveRoutes(), fake.lines.open()]).toEqual([{ kind: "stopped" }, dials, [], 0])
})

test("over real lines to the relay program on 127.0.0.1, the link hears the relay's first words however soon they come, and comes up", async () => {
  const real = realWorld()
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: real.clock, random: real.random, crypto: real.crypto, publicUrl: null, report: () => {} })
  const key = await real.crypto.mint("sign")
  const route = (await routeIdOf(real.crypto, key.publicJwk))!
  const link = relayLink({
    relay: relay.url,
    key,
    route,
    lines: real.lines,
    clock: real.clock,
    crypto: real.crypto,
    door: (): PipeDoor => ({ heard: () => {}, ended: () => {} }),
    changed: () => {},
    report: () => {},
  })
  await eventually(() => link.state().kind, "up")
  const routes = relay.liveRoutes()
  link.stop()
  await relay.stop()
  expect([link.state().kind, routes]).toEqual(["stopped", [route]])
})
