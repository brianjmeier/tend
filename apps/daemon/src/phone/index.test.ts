import { expect, test } from "bun:test"

import { BuildId, type Health } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { FileError, type Files, type Serve } from "../../../../packages/world/src/index"
import { fingerprintOf, phone, phoneKeys, phoneTurnOf, RELAY_IN_THE_CLEAR, RELAY_WORDS, relayRefusal, type Phone } from "./index"
import { relayInProcess } from "./test-support/relay"
import { sealedClient } from "./test-support/phone"

const RELAY = "https://relay.test"
const FOLDER = "/daemon/state/phone"
const HEALTH: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("phone-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }

const healthOnly: Serve = async () => ({ kind: "whole", status: 200, headers: [], body: new TextEncoder().encode(JSON.stringify(HEALTH)) })

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const eventually = async <T>(read: () => T, expected: T): Promise<void> => {
  for (let at = 0; at < 2_000 && !Bun.deepEquals(read(), expected); at += 1) await turn()
  expect(read()).toEqual(expected)
}

const phoneOn = (fake: FakeWorld): Phone => phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", changed: () => {}, report: () => {} })

test("off, the phone dials nothing and makes no key", async () => {
  const fake = fakeWorld(FAKE_START)
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("off", RELAY))
  fake.clock.advance(120_000)
  expect([one.state(), fake.lines.dialed(), (await fake.files.kind(`${FOLDER}/keys.json`)).kind]).toEqual([{ kind: "off" }, [], "missing"])
})

test("on with no relay's address, the phone says so, dials nothing and makes no key", async () => {
  const fake = fakeWorld(FAKE_START)
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", ""))
  expect([one.state(), fake.lines.dialed(), (await fake.files.kind(`${FOLDER}/keys.json`)).kind]).toEqual([{ kind: "no-relay" }, [], "missing"])
})

test("on with a relay, the phone makes its keys once, claims its route and answers a sealed line; turned off, it lets the route go", async () => {
  const fake = fakeWorld(FAKE_START)
  const relay = relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", RELAY))
  await eventually(() => one.state().kind, "up")
  const keys = await phoneKeys(fake.world, FOLDER)
  const state = one.state()
  if (state.kind !== "up") throw new Error("the phone is not up")
  const client = await sealedClient(fake.lines, fake.world.crypto, state.pipes, await fingerprintOf(fake.world, keys))
  const answered = await client.request("GET", "/v1/health", null)
  expect(answered.status).toBe(200)
  await one.turn(phoneTurnOf("off", RELAY))
  await eventually(() => [one.state(), relay.core.liveRoutes()], [{ kind: "off" }, []])
  expect(await phoneKeys(fake.world, FOLDER)).toEqual(keys)
})

test("what the phone shows keeps the setting as written, and a change of words alone tells the window without redialling", async () => {
  const fake = fakeWorld(FAKE_START)
  let told = 0
  const one = phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", changed: () => (told += 1), report: () => {} })
  await one.turn(phoneTurnOf("off", "https://relay.example/path"))
  const off = await one.shown()
  await one.turn(phoneTurnOf("on", "https://relay.example/path"))
  const wrong = await one.shown()
  expect([off, wrong, told, fake.lines.dialed()]).toEqual([
    { on: false, relay: "https://relay.example/path", line: { kind: "off" }, devices: [], pairing: null, ended: null },
    { on: true, relay: "https://relay.example/path", line: { kind: "unusable-relay", why: RELAY_WORDS }, devices: [], pairing: null, ended: null },
    2,
    [],
  ])
})

test("a relay's address is an http or https origin, or none", () => {
  expect(["", "https://relay.example", "http://127.0.0.1:8787", "https://relay.example/path", "ftp://relay.example", "relay.example", 3].map((value) => relayRefusal(value) === null)).toEqual([true, true, true, false, false, false, false])
})

test("plain http is taken only for a relay on this machine, and anywhere else is refused in words that say why and what to write", () => {
  expect(["http://127.0.0.1:8787", "http://[::1]:8787", "http://localhost:8787", "http://relay.example", "http://10.0.0.5:8787", "http://127.0.0.2"].map(relayRefusal)).toEqual([null, null, null, RELAY_IN_THE_CLEAR, RELAY_IN_THE_CLEAR, RELAY_IN_THE_CLEAR])
})

test("a plain http relay elsewhere kept from before still reads, the phone says it is not dialled and why, and nothing is dialled", async () => {
  const fake = fakeWorld(FAKE_START)
  relayInProcess(fake.lines, "http://relay.example", { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", "http://relay.example"))
  fake.clock.advance(120_000)
  const shown = await one.shown()
  expect([shown.relay, shown.line, fake.lines.dialed()]).toEqual(["http://relay.example", { kind: "unusable-relay", why: RELAY_IN_THE_CLEAR }, []])
})

test("keys it cannot read leave the phone saying why it could not start, and once they are fixed the next change of the setting brings it up", async () => {
  const fake = fakeWorld(FAKE_START)
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  await fake.files.createDirAll(FOLDER)
  await fake.files.writePrivate(`${FOLDER}/keys.json`, new TextEncoder().encode("not the keys"))
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", RELAY))
  const failed = [one.state(), (await one.shown()).line, fake.lines.dialed().length]
  await fake.files.writePrivate(`${FOLDER}/keys.json`, new TextEncoder().encode(JSON.stringify({ signing: await fake.world.crypto.mint("sign"), agreement: await fake.world.crypto.mint("agree") })))
  await one.turn(phoneTurnOf("off", RELAY))
  await one.turn(phoneTurnOf("on", RELAY))
  await eventually(() => one.state().kind, "up")
  const why = `${FOLDER}/keys.json does not hold the phone's two keys`
  expect(failed).toEqual([{ kind: "failed", why }, { kind: "failed", why }, 0])
})

test("a write of the phone's keys that fails leaves the phone saying so, and a later change of the relay is followed again", async () => {
  const fake = fakeWorld(FAKE_START)
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  relayInProcess(fake.lines, "https://other.test", { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  let failing = true
  const files: Files = {
    ...fake.files,
    writePrivate: async (path, bytes) => {
      if (failing) throw new FileError("other", path, "the disk is full")
      await fake.files.writePrivate(path, bytes)
    },
  }
  const one = phone({ world: { ...fake.world, files }, folder: FOLDER, serve: healthOnly, app: "the-app-credential", changed: () => {}, report: () => {} })
  await one.turn(phoneTurnOf("on", RELAY))
  const failed = one.state()
  failing = false
  await one.turn(phoneTurnOf("on", "https://other.test"))
  await eventually(() => one.state().kind, "up")
  expect(failed).toEqual({ kind: "failed", why: `${FOLDER}/keys.json: the disk is full` })
})
