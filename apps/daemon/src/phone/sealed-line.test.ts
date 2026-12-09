import { expect, test } from "bun:test"

import { BuildId, type DaemonHealth } from "../../../../packages/protocol/src/index"
import { base64UrlOf } from "../../../../packages/protocol/src/keys"
import { proveMessage } from "../../../../packages/protocol/src/phone"
import { daemonSeal, phoneHello, sealFingerprint } from "../../../../packages/protocol/src/seal"
import { WIRE_MARK } from "../../../../packages/protocol/src/wire"
import type { Data } from "../../../../packages/view/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { KeyPair, Serve } from "../../../../packages/world/src/index"
import { procedure, serve } from "../serve/index"
import { pulse } from "../serve/pulse"
import { PAIRING_MS, PAIRING_TRIES, SEEN_EVERY_MS } from "./devices"
import { BROKEN_CODE, DONE_CODE, REFUSED_CODE } from "./door"
import { PHONE_REVOKED, PHONE_UNPAIRED } from "../../../../packages/protocol/src/phone"
import { fingerprintOf, phone, phoneKeys, phoneTurnOf, type Phone } from "./index"
import { relayInProcess } from "../../../relay/test-support/recording"
import { sealedClient, type SealedClient } from "./test-support/phone"
import { eventually } from "./test-support/waits"
import { TOLD } from "./told"
import { relayHereIn } from "./test-support/relay-here"

const RELAY = "https://relay.test"
const APP = "the-app-credential"
const FOLDER = "/daemon/phone"
const DATA: Data = { roles: [], tendies: [], asks: [], answered: [], drawn: [], pages: [], threads: [], waiting: [], machines: [], automations: [], repositories: [], descriptions: [], views: [], appearances: [], homesAway: [], moves: [], machineRoles: [] }
const HEALTH: DaemonHealth = { status: "ready", instance: "instance-1", build: BuildId.spelled("phone-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }

const frontDoor = (health: DaemonHealth, calls: string[]): Serve =>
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
      procedure("tendies.list", "app", async (_input, as) => {
        calls.push(`tendies.list as ${as.kind}`)
        return []
      }),
    ],
    mcp: { list: async () => [], call: async () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "no tools" } }) as never },
    data: () => DATA,
    live: () => ({ kind: "refused", error: "unknown", why: "nothing to follow" }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  })

type Answering = {
  readonly fake: FakeWorld
  readonly owner: Phone
  readonly calls: string[]
  fingerprint(): Promise<string>
  phone(expects: string): Promise<SealedClient>
  code(): Promise<string>
  device(): Promise<KeyPair>
}

const answering = async (health: DaemonHealth): Promise<Answering> => {
  const fake = fakeWorld(FAKE_START)
  const { crypto } = fake.world
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto })
  const calls: string[] = []
  const owner = phone({ world: fake.world, folder: FOLDER, serve: frontDoor(health, calls), app: APP, relayHere: relayHereIn(fake.world.processes), changed: () => {}, report: () => {} })
  await owner.turn(phoneTurnOf("on", RELAY, "off"))
  await eventually(() => owner.state().kind, "up")
  const pipes = (): string => {
    const state = owner.state()
    if (state.kind !== "up") throw new Error("the phone is not up")
    return state.pipes
  }
  return {
    fake,
    owner,
    calls,
    fingerprint: async () => fingerprintOf(fake.world, await phoneKeys(fake.world, FOLDER)),
    phone: (expects) => sealedClient(fake.lines, crypto, pipes(), expects),
    code: async () => {
      const started = await owner.pair()
      if (started.kind !== "read") throw new Error("pairing did not start")
      return started.answer.code
    },
    device: () => crypto.mint("sign"),
  }
}

const jsonOf = (body: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(body))

const paired = async (side: Answering): Promise<{ readonly client: SealedClient; readonly device: KeyPair }> => {
  const fingerprint = await side.fingerprint()
  const client = await side.phone(fingerprint)
  const device = await side.device()
  const verdict = await client.pair(await side.code(), device, "Brian's iPad", fingerprint)
  if (verdict.kind !== "admitted") throw new Error(`the phone did not pair: ${verdict.why}`)
  return { client, device }
}

test("a daemon answers its health to a phone on a sealed line through the relay", async () => {
  const side = await answering(HEALTH)
  const client = await side.phone(await side.fingerprint())
  const answered = await client.request("GET", "/v1/health", null)
  expect([answered.status, answered.ended, jsonOf(answered.body)]).toEqual([200, "end", { ...HEALTH, wire: WIRE_MARK }])
  side.owner.stop()
})

test("a phone that has not paired is refused every procedure of the app's in words, and none runs; one that sends a body has its line closed", async () => {
  const side = await answering(HEALTH)
  const client = await side.phone(await side.fingerprint())
  const listed = await client.request("POST", "/v1/rpc/tendies.list", null)
  const roles = await client.request("POST", "/v1/rpc/roles.list", null)
  const stream = await client.request("GET", "/v1/data/stream", null)
  const refusal = { error: { kind: "unauthorized", why: PHONE_UNPAIRED } }
  const bodied = await client.request("POST", "/v1/rpc/tendies.list", {})
  expect([listed.status, jsonOf(listed.body), roles.status, stream.status, bodied.status, (await client.closed).code, side.calls]).toEqual([401, refusal, 401, 401, 0, REFUSED_CODE, []])
  side.owner.stop()
})

test("a phone that expects another daemon is refused at the seal", async () => {
  const side = await answering(HEALTH)
  const other = (await sealFingerprint(side.fake.world.crypto, (await side.fake.world.crypto.mint("agree")).publicJwk))!
  const client = await side.phone(other)
  expect((await client.closed).code).toBe(REFUSED_CODE)
  side.owner.stop()
})

test("a frame the phone sent once and sends again breaks the line", async () => {
  const side = await answering(HEALTH)
  const client = await side.phone(await side.fingerprint())
  await client.request("GET", "/v1/health", null)
  client.sendRaw(client.sentFrames()[0]!)
  expect((await client.closed).code).toBe(BROKEN_CODE)
  side.owner.stop()
})

test("an answer larger than one sealed frame reaches the phone whole, in pieces, within the relay's bounds", async () => {
  const large: DaemonHealth = { ...HEALTH, instance: "i".repeat(9 * 1024 * 1024) }
  const side = await answering(large)
  const client = await side.phone(await side.fingerprint())
  const answered = await client.request("GET", "/v1/health", null)
  expect([answered.status, answered.ended, (jsonOf(answered.body) as DaemonHealth).instance.length]).toEqual([200, "end", large.instance.length])
  side.owner.stop()
})

test("a paired phone calls a procedure on its list as the app, is refused one off the list in words naming it, and reads the data stream", async () => {
  const side = await answering(HEALTH)
  const { client } = await paired(side)
  const listed = await client.request("POST", "/v1/rpc/tendies.list", {})
  const roles = await client.request("POST", "/v1/rpc/roles.list", {})
  const lines = await client.firstLines("GET", "/v1/data/stream", null, 1)
  expect([listed.status, jsonOf(listed.body), roles.status, jsonOf(roles.body), side.calls, lines.length]).toEqual([
    200,
    [],
    403,
    { error: { kind: "unauthorized", why: "roles.list is not one a phone may call" } },
    ["tendies.list as app"],
    1,
  ])
  expect((await side.owner.devices()).map((one) => one.name)).toEqual(["Brian's iPad"])
  side.owner.stop()
})

test("a request aborted while its body comes gives back what it held: more than 7 MiB of bodies aborted in turn, and one more body is still taken", async () => {
  const side = await answering(HEALTH)
  const { client } = await paired(side)
  const piece = 2 * 1024 * 1024
  const healthy: number[] = []
  for (const id of [11, 12, 13, 14, 15]) {
    client.sendAsk({ kind: "request", id, method: "POST", path: "/v1/rpc/tendies.list", bytes: 2 * piece })
    client.sendPieces(id, new Uint8Array(piece))
    client.sendAsk({ kind: "abort", id })
    healthy.push((await client.request("GET", "/v1/health", null)).status)
  }
  const listed = await client.request("POST", "/v1/rpc/tendies.list", {})
  expect([healthy, listed.status]).toEqual([[200, 200, 200, 200, 200], 200])
  side.owner.stop()
})

test("a pairing code pairs once: a second phone with the same code is refused in words", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const code = await side.code()
  const first = await (await side.phone(fingerprint)).pair(code, await side.device(), "one", fingerprint)
  const second = await (await side.phone(fingerprint)).pair(code, await side.device(), "two", fingerprint)
  expect([first.kind, second]).toEqual(["admitted", { kind: "denied", why: "this pairing code no longer works" }])
  side.owner.stop()
})

test("a code tried a sixth time is refused, even when it is right", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const code = await side.code()
  const client = await side.phone(fingerprint)
  const device = await side.device()
  const wrong: unknown[] = []
  for (let tried = 0; tried < PAIRING_TRIES; tried += 1) wrong.push(await client.pair("AAAAAAAA", device, "guess", fingerprint))
  const right = await client.pair(code, device, "guess", fingerprint)
  expect([wrong, right]).toEqual([Array(PAIRING_TRIES).fill({ kind: "denied", why: "that is not the current pairing code" }), { kind: "denied", why: "this pairing code no longer works" }])
  expect(await side.owner.devices()).toEqual([])
  side.owner.stop()
})

test("a code older than ten minutes is refused in words", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const code = await side.code()
  side.fake.clock.hold(PAIRING_MS)
  const verdict = await (await side.phone(fingerprint)).pair(code, await side.device(), "late", fingerprint)
  expect(verdict).toEqual({ kind: "denied", why: "there is no pairing code now" })
  side.owner.stop()
})

test("a pairing signed for another daemon's seal is refused and spends no try", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const code = await side.code()
  const client = await side.phone(fingerprint)
  const device = await side.device()
  const other = (await sealFingerprint(side.fake.world.crypto, (await side.fake.world.crypto.mint("agree")).publicJwk))!
  const forOther = await client.pair(code, device, "mine", other)
  const forThis = await client.pair(code, device, "mine", fingerprint)
  expect([forOther, forThis.kind]).toEqual([{ kind: "denied", why: "the pairing was not signed for the computer" }, "admitted"])
  side.owner.stop()
})

test("a paired phone proves itself on a new line; a key never paired is refused", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const { device } = await paired(side)
  const again = await side.phone(fingerprint)
  const proved = await again.prove(device, fingerprint)
  const listed = await again.request("POST", "/v1/rpc/tendies.list", {})
  const stranger = await (await side.phone(fingerprint)).prove(await side.device(), fingerprint)
  expect([proved.kind, listed.status, stranger]).toEqual(["admitted", 200, { kind: "denied", why: "this pairing was revoked or never made" }])
  side.owner.stop()
})

test("a proof signed for one sealed session is refused on another, even passed on by a middle that holds the daemon's own keys", async () => {
  const side = await answering(HEALTH)
  const { crypto } = side.fake.world
  const { device } = await paired(side)
  const fingerprint = await side.fingerprint()
  const stolen = await phoneKeys(side.fake.world, FOLDER)
  const phoneSide = await phoneHello(crypto, fingerprint)
  const middleToPhone = await daemonSeal(crypto, stolen.agreement, phoneSide.hello)
  if (middleToPhone.kind !== "opened") throw new Error("the middle could not seal with the stolen key")
  const phoneSeal = await phoneSide.finish(middleToPhone.welcome)
  const middle = await side.phone(fingerprint)
  const nonce = await middle.challenge()
  const key = { kty: "EC" as const, crv: "P-256" as const, x: device.publicJwk.x!, y: device.publicJwk.y! }
  const signature = base64UrlOf(await crypto.sign(device.privateJwk, proveMessage(fingerprint, phoneSeal.session, nonce)))
  const passedOn = await middle.ask({ kind: "prove", key, signature })
  const listed = await middle.request("POST", "/v1/rpc/tendies.list", null)
  expect([passedOn.kind, listed.status, side.calls]).toEqual(["denied", 401, []])
  side.owner.stop()
})

test("a revoked phone's open line ends at once, and its next line is refused", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const { client, device } = await paired(side)
  const [one] = await side.owner.devices()
  const revoked = await side.owner.revoke(one!.id)
  const ended = await client.closed
  const next = await (await side.phone(fingerprint)).prove(device, fingerprint)
  expect([revoked.kind, ended, next.kind, await side.owner.devices()]).toEqual(["done", { code: REFUSED_CODE, reason: "this phone's pairing was revoked" }, "denied", []])
  expect(PHONE_REVOKED).toContain("revoked")
  side.owner.stop()
})

test("a phone that unpairs itself is gone from the daemon's list, hears the answer on its own line, and then that line ends; whatever it sends, no other phone is touched", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const leaving = await paired(side)
  const staying = await paired(side)
  const [left, stays] = await side.owner.devices()
  const unpaired = await leaving.client.request("POST", "/v1/rpc/phone.unpair", { device: stays!.id, machine: "local" })
  const ended = await leaving.client.closed
  const next = await (await side.phone(fingerprint)).prove(leaving.device, fingerprint)
  const listed = await staying.client.request("POST", "/v1/rpc/tendies.list", {})
  expect([unpaired.status, unpaired.ended, jsonOf(unpaired.body), ended, next.kind, (await side.owner.devices()).map((one) => one.id), listed.status]).toEqual([
    200,
    "end",
    { kind: "done", done: { unpaired: left!.id } },
    { code: DONE_CODE, reason: TOLD.lineDone },
    "denied",
    [stays!.id],
    200,
  ])
  side.owner.stop()
})

test("a phone that has not proved itself unpairs nothing", async () => {
  const side = await answering(HEALTH)
  await paired(side)
  const stranger = await side.phone(await side.fingerprint())
  const asked = await stranger.request("POST", "/v1/rpc/phone.unpair", null)
  expect([asked.status, jsonOf(asked.body), (await side.owner.devices()).length]).toEqual([401, { error: { kind: "unauthorized", why: PHONE_UNPAIRED } }, 1])
  side.owner.stop()
})

test("a new key forgets every phone: their lines end, and the old seal is refused", async () => {
  const side = await answering(HEALTH)
  const before = await side.fingerprint()
  const { client } = await paired(side)
  const rekeyed = await side.owner.rekey()
  await eventually(() => side.owner.state().kind, "up")
  const after = await side.fingerprint()
  const old = await side.phone(before)
  expect([rekeyed.kind, (await client.closed).code, after === before, await side.owner.devices(), (await old.closed).code]).toEqual(["done", REFUSED_CODE, false, [], REFUSED_CODE])
  side.owner.stop()
})

test("when a phone was last seen is written at most once a minute", async () => {
  const side = await answering(HEALTH)
  const { client } = await paired(side)
  const [first] = await side.owner.devices()
  side.fake.clock.hold(SEEN_EVERY_MS / 2)
  await client.request("POST", "/v1/rpc/tendies.list", {})
  const [soon] = await side.owner.devices()
  side.fake.clock.hold(SEEN_EVERY_MS)
  await client.request("POST", "/v1/rpc/tendies.list", {})
  const [later] = await side.owner.devices()
  expect([soon!.seen === first!.seen, later!.seen === first!.seen]).toEqual([true, false])
  side.owner.stop()
})

test("pairing answers a code, a link that carries the relay, the route, the code and the seal, and when it ends", async () => {
  const side = await answering(HEALTH)
  const started = await side.owner.pair()
  if (started.kind !== "read") throw new Error("pairing did not start")
  const link = new URL(started.answer.link)
  expect([link.protocol, link.host, link.searchParams.get("relay"), link.searchParams.get("code"), link.searchParams.get("seal"), started.answer.ends]).toEqual([
    "tend:",
    "pair",
    RELAY,
    started.answer.code,
    await side.fingerprint(),
    new Date(FAKE_START + PAIRING_MS).toISOString(),
  ])
  side.owner.stop()
})
