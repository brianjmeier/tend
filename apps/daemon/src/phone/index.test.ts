import { expect, test } from "bun:test"

import { BuildId, type DaemonHealth } from "../../../../packages/protocol/src/index"
import { keptKeyPair } from "../../../../packages/protocol/src/keys"
import { FAKE_PROGRAM, FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { FileError, type Files, type Serve } from "../../../../packages/world/src/index"
import { askMessage, commitmentOf, RELAY_IN_THE_CLEAR, RELAY_WORDS } from "../../../../packages/protocol/src/phone"
import { base64UrlOf } from "../../../../packages/protocol/src/keys"
import { NOT_ASKING } from "./devices"
import { WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { fingerprintOf, phone, phoneKeys, phoneTurnOf, relayRefusal, type Phone } from "./index"
import { relayInProcess } from "../../../relay/test-support/recording"
import { sealedClient } from "./test-support/phone"
import { eventually, turn } from "./test-support/waits"
import { relayHereIn } from "./test-support/relay-here"
import { localRelayOf, RELAY_HERE_PORT } from "./relay-here"

const RELAY = "https://relay.test"
const FOLDER = "/daemon/state/phone"
const HEALTH: DaemonHealth = { status: "ready", instance: "instance-1", build: BuildId.spelled("phone-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }

const healthOnly: Serve = async () => ({ kind: "whole", status: 200, headers: [], body: new TextEncoder().encode(JSON.stringify({ ...HEALTH, wire: WIRE_MARK })) })

const phoneOn = (fake: FakeWorld): Phone => phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", relayHere: relayHereIn(fake.world.processes), changed: () => {}, report: () => {} })

test("off, the phone dials nothing and makes no key", async () => {
  const fake = fakeWorld(FAKE_START)
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("off", RELAY, "off"))
  fake.clock.advance(120_000)
  expect([one.state(), fake.lines.dialed(), (await fake.files.kind(`${FOLDER}/keys.json`)).kind]).toEqual([{ kind: "off" }, [], "missing"])
})

test("on with no relay's address, the phone says so, dials nothing and makes no key", async () => {
  const fake = fakeWorld(FAKE_START)
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", "", "off"))
  expect([one.state(), fake.lines.dialed(), (await fake.files.kind(`${FOLDER}/keys.json`)).kind]).toEqual([{ kind: "no-relay" }, [], "missing"])
})

test("on with a relay, the phone makes its keys once, claims its route and answers a sealed line; turned off, it lets the route go", async () => {
  const fake = fakeWorld(FAKE_START)
  const relay = relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const one = phoneOn(fake)
  await one.turn(phoneTurnOf("on", RELAY, "off"))
  await eventually(() => one.state().kind, "up")
  const keys = await phoneKeys(fake.world, FOLDER)
  const state = one.state()
  if (state.kind !== "up") throw new Error("the phone is not up")
  const client = await sealedClient(fake.lines, fake.world.crypto, state.pipes, await fingerprintOf(fake.world, keys))
  const answered = await client.request("GET", "/v1/health", null)
  expect(answered.status).toBe(200)
  await one.turn(phoneTurnOf("off", RELAY, "off"))
  await eventually(() => [one.state(), relay.core.liveRoutes()], [{ kind: "off" }, []])
  expect(await phoneKeys(fake.world, FOLDER)).toEqual(keys)
})

test("what the phone shows keeps the setting as written, and a change of words alone tells the window without redialling", async () => {
  const fake = fakeWorld(FAKE_START)
  let told = 0
  const one = phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", relayHere: relayHereIn(fake.world.processes), changed: () => (told += 1), report: () => {} })
  await one.turn(phoneTurnOf("off", "https://relay.example/path", "off"))
  const off = await one.shown()
  await one.turn(phoneTurnOf("on", "https://relay.example/path", "off"))
  const wrong = await one.shown()
  expect([off, wrong, told, fake.lines.dialed()]).toEqual([
    { on: false, relay: "https://relay.example/path", line: { kind: "off" }, devices: [], pairing: null, ended: null, ask: null, relayHere: { kind: "off" } },
    { on: true, relay: "https://relay.example/path", line: { kind: "unusable-relay", why: RELAY_WORDS }, devices: [], pairing: null, ended: null, ask: null, relayHere: { kind: "off" } },
    2,
    [],
  ])
})

test("with the relay here on and no address written, the phone dials the relay here and shows the address as written, empty; writing one dials that one", async () => {
  const fake = fakeWorld(FAKE_START)
  fake.processes.script(FAKE_PROGRAM, { kind: "runs" })
  const one = phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", relayHere: relayHereIn(fake.world.processes), changed: () => {}, report: () => {} })
  await one.turn(phoneTurnOf("on", "", "on"))
  const here = await one.shown()
  await eventually(() => fake.lines.dialed().length, 1)
  await one.turn(phoneTurnOf("on", RELAY, "on"))
  const written = await one.shown()
  await eventually(() => fake.lines.dialed().length, 2)
  one.stop()
  expect([[here.relay, here.line.kind, here.relayHere.kind], [written.relay, written.relayHere.kind], fake.lines.dialed().map((url) => new URL(url).host), fake.processes.ran().map((run) => run.args.slice(1))]).toEqual([
    ["", "dialling", "starting"],
    [RELAY, "starting"],
    [new URL(localRelayOf(RELAY_HERE_PORT)).host, new URL(RELAY).host],
    [["--port", "8080", "--ends-with-parent"], ["--port", "8080", "--public-url", RELAY, "--ends-with-parent"]],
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
  await one.turn(phoneTurnOf("on", "http://relay.example", "off"))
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
  await one.turn(phoneTurnOf("on", RELAY, "off"))
  const failed = [one.state(), (await one.shown()).line, fake.lines.dialed().length]
  await fake.files.writePrivate(`${FOLDER}/keys.json`, new TextEncoder().encode(JSON.stringify({ signing: keptKeyPair(await fake.world.crypto.mint("sign")), agreement: keptKeyPair(await fake.world.crypto.mint("agree")) })))
  await one.turn(phoneTurnOf("off", RELAY, "off"))
  await one.turn(phoneTurnOf("on", RELAY, "off"))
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
  const one = phone({ world: { ...fake.world, files }, folder: FOLDER, serve: healthOnly, app: "the-app-credential", relayHere: relayHereIn(fake.world.processes), changed: () => {}, report: () => {} })
  await one.turn(phoneTurnOf("on", RELAY, "off"))
  const failed = one.state()
  failing = false
  await one.turn(phoneTurnOf("on", "https://other.test", "off"))
  await eventually(() => one.state().kind, "up")
  expect(failed).toEqual({ kind: "failed", why: `${FOLDER}/keys.json: the disk is full` })
})

test("the window is told when a phone's ask shows and when it goes, and Pair or Not this phone for an ask nobody makes is refused in words", async () => {
  const fake = fakeWorld(FAKE_START)
  const { crypto } = fake.world
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto })
  let told = 0
  const one = phone({ world: fake.world, folder: FOLDER, serve: healthOnly, app: "the-app-credential", relayHere: relayHereIn(fake.world.processes), changed: () => (told += 1), report: () => {} })
  await one.turn(phoneTurnOf("on", RELAY, "off"))
  await eventually(() => one.state().kind, "up")
  const state = one.state()
  if (state.kind !== "up") throw new Error("the phone is not up")
  const fingerprint = await fingerprintOf(fake.world, await phoneKeys(fake.world, FOLDER))
  const client = await sealedClient(fake.lines, crypto, state.pipes, fingerprint)
  const device = await crypto.mint("sign")
  const nonce = new Uint8Array(32).fill(9)
  const commitment = await commitmentOf(crypto, nonce)
  const challenge = await client.challenge()
  const signature = base64UrlOf(await crypto.sign(device.secret, askMessage(fingerprint, client.session() ?? "", challenge, commitment)))
  await client.reply({ kind: "ask", key: base64UrlOf(device.public), name: "iPhone", commitment, signature })
  const before = told
  client.sendAsk({ kind: "reveal", nonce: base64UrlOf(nonce) })
  for (let at = 0; at < 2_000 && (await one.shown()).ask === null; at += 1) await turn()
  const shown = told
  client.close()
  for (let at = 0; at < 2_000 && (await one.shown()).ask !== null; at += 1) await turn()
  const refusals = [await one.approve("an ask nobody made"), await one.decline("an ask nobody made")]
  expect([shown > before, told > shown, refusals]).toEqual([true, true, [0, 1].map(() => ({ kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: NOT_ASKING } }))])
  one.stop()
})
