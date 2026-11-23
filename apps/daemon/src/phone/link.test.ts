import { expect, test } from "bun:test"

import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { startRelay } from "../../../relay/src/program"
import type { KeyPair, Line, LineDialed, LineHeard, Lines } from "../../../../packages/world/src/index"
import { LINK_DIAL_MS, LINK_LADDER_MS, LINK_PING_MS, LINK_WORDS_KEPT, relayLink, type LinkState, type PipeDoor, type RelayLink } from "./link"
import { hostileRelay, NONCE, type HostileRelay } from "./test-support/hostile-relay"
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

const hostileLinked = async (): Promise<{ readonly fake: FakeWorld; readonly relay: HostileRelay; readonly link: RelayLink }> => {
  const fake = fakeWorld(FAKE_START)
  const relay = hostileRelay(fake.lines, RELAY)
  const key = await fake.world.crypto.mint("sign")
  const route = (await routeIdOf(fake.world.crypto, key.publicJwk))!
  const link = linkOn(fake, key, route, [])
  await eventually(() => relay.dialled(), true)
  return { fake, relay, link }
}

const untilDialled = async (fake: FakeWorld): Promise<number> => {
  const before = fake.lines.dialed().length
  let waited = 0
  while (fake.lines.dialed().length === before && waited < 120_000) {
    fake.clock.advance(500)
    waited += 500
    await settled()
  }
  return waited
}

test("a relay that challenges a second time on one line gets one claim, and the line is closed", async () => {
  const { relay, link } = await hostileLinked()
  relay.challenge(NONCE)
  await eventually(() => relay.claims(), 1)
  relay.challenge(NONCE)
  await settled()
  expect([relay.claims(), relay.dialled(), link.state().kind]).toEqual([1, false, "dialling"])
  link.stop()
})

test("a relay that greets and closes is dialled again on the growing ladder, which starts over only after a line has lived through a ping", async () => {
  const { fake, relay, link } = await hostileLinked()
  const greetedThenClosed = async (lives: number): Promise<number> => {
    await eventually(() => relay.dialled(), true)
    const claims = relay.claims()
    relay.challenge(NONCE)
    await eventually(() => relay.claims(), claims + 1)
    relay.hello()
    await eventually(() => link.state().kind, "up")
    await passing(fake, lives, 1_000)
    relay.close(1011, "the relay went away")
    await settled()
    return untilDialled(fake)
  }
  const waits = [await greetedThenClosed(0), await greetedThenClosed(0), await greetedThenClosed(0), await greetedThenClosed(0), await greetedThenClosed(LINK_PING_MS)]
  expect(waits).toEqual([1_000, 2_000, 4_000, 8_000, 1_000])
  link.stop()
})

test("what a relay says when it refuses or closes is kept to a few hundred characters", async () => {
  const { fake, relay, link } = await hostileLinked()
  relay.tell({ t: "refused", reason: "r".repeat(4_000) })
  relay.close(4403, "refused")
  await settled()
  const refused = link.state()
  link.retry()
  await untilDialled(fake)
  await eventually(() => relay.dialled(), true)
  relay.close(4000, "c".repeat(4_000))
  await settled()
  const closed = link.state()
  expect([refused.kind, refused.kind === "refused" ? refused.why.length : 0, closed.kind, closed.kind === "dialling" ? (closed.why ?? "").length : 0]).toEqual(["refused", LINK_WORDS_KEPT + 1, "dialling", LINK_WORDS_KEPT + 1])
  link.stop()
})

type Stalled = { readonly url: string; readonly heard: LineHeard; resolve(dialled: LineDialed): void }

const stallingLines = () => {
  const pending: Stalled[] = []
  const closed: string[] = []
  const said = new Map<string, string[]>()
  const lineNamed = (name: string): Line => ({
    send: (message) => {
      said.set(name, [...(said.get(name) ?? []), typeof message === "string" ? message : "bytes"])
      return true
    },
    close: () => {
      closed.push(name)
    },
  })
  const lines: Lines = { dial: (url, heard) => new Promise<LineDialed>((resolve) => pending.push({ url, heard, resolve })) }
  return { lines, pending, closed, said, lineNamed }
}

const stalledLink = async (fake: FakeWorld, lines: Lines): Promise<RelayLink> => {
  const key = await fake.world.crypto.mint("sign")
  return relayLink({
    relay: RELAY,
    key,
    route: (await routeIdOf(fake.world.crypto, key.publicJwk))!,
    lines,
    clock: fake.clock,
    crypto: fake.world.crypto,
    door: (): PipeDoor => ({ heard: () => {}, ended: () => {} }),
    changed: () => {},
    report: () => {},
  })
}

test("a dial the relay never answers is given up after its limit and dialled again, and the line that comes late is closed", async () => {
  const fake = fakeWorld(FAKE_START)
  const stalling = stallingLines()
  const link = await stalledLink(fake, stalling.lines)
  await settled()
  fake.clock.advance(LINK_DIAL_MS - 1)
  await settled()
  const before = link.state()
  fake.clock.advance(1)
  await settled()
  const after = link.state()
  fake.clock.advance(LINK_LADDER_MS[0])
  await settled()
  stalling.pending[0]!.resolve({ kind: "open", line: stalling.lineNamed("late") })
  await settled()
  expect([before, after, stalling.pending.length, stalling.closed]).toEqual([{ kind: "dialling", attempt: 1, why: null }, { kind: "dialling", attempt: 1, why: `the relay did not answer within ${LINK_DIAL_MS / 1000} s` }, 2, ["late"]])
  link.stop()
})

test("trying again while a dial waits leaves one line: the first that comes back is closed, and the link speaks on the second", async () => {
  const fake = fakeWorld(FAKE_START)
  const stalling = stallingLines()
  const link = await stalledLink(fake, stalling.lines)
  await settled()
  link.retry()
  await settled()
  stalling.pending[0]!.resolve({ kind: "open", line: stalling.lineNamed("first") })
  stalling.pending[1]!.resolve({ kind: "open", line: stalling.lineNamed("second") })
  await settled()
  stalling.pending[1]!.heard.text(JSON.stringify({ t: "challenge", nonce: NONCE }))
  await eventually(() => (stalling.said.get("second") ?? []).length, 1)
  expect([stalling.pending.length, stalling.closed, stalling.said.get("first") ?? []]).toEqual([2, ["first"], []])
  link.stop()
})
