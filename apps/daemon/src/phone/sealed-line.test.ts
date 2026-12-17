import { expect, test } from "bun:test"

import { generateKeyPairSync } from "node:crypto"
import inputs from "../../../../packages/protocol/fixtures/procedure-inputs.json"
import { openTicket, pushKey } from "../../../../packages/protocol/src/notifications"
import { CallId, BuildId, TendyId, type DaemonHealth, type Row } from "../../../../packages/protocol/src/index"
import { base64UrlOf } from "../../../../packages/protocol/src/keys"
import { proveMessage } from "../../../../packages/protocol/src/phone"
import { phoneHello, sealFingerprint } from "../../../../packages/protocol/src/seal"
import { welcomed } from "../../../../packages/protocol/test-support/handshake"
import { wireHealthPath, WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { done } from "../../../../packages/tend/src/answers"
import { MARK_0_1_76 } from "./wire-0-1-76"
import { BEFORE_STALLS, BEFORE_SWITCHES, PICKING_MARKS, PRIOR_MARKS } from "./wires"
import { fixture } from "../../../../packages/view/src/fake"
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
const DATA: Data = { roles: [], tendies: [], asks: [], answered: [], drawn: [], pages: [], threads: [], waiting: [], machines: [], automations: [], repositories: [], descriptions: [], views: [], appearances: [], homesAway: [], moves: [], machineRoles: [], snoozes: [], backyards: [] }
const HEALTH: DaemonHealth = { status: "ready", instance: "instance-1", build: BuildId.spelled("phone-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }
const TOOL_ROW: Row = {
  n: 1,
  at: "2026-11-23T09:00:00.000Z",
  row: { kind: "tool", tool: "Bash", called: { kind: "program", does: "shell", title: "Bash", gist: "ls", served: null }, input: { kind: "said", input: { command: "ls" } }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 } },
}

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
      procedure("tendies.unpin", "app", async ({ tendy }, as) => {
        calls.push(`unpin ${tendy} as ${as.kind}`)
        return done("unpinned", tendy)
      }),
      procedure("gardens.press", "app", async ({ tendy }, as) => {
        calls.push(`press ${tendy} as ${as.kind}`)
        return done("pressed", tendy)
      }),
      procedure("models.recents", "app", async (_input, as) => {
        calls.push(`recents as ${as.kind}`)
        return []
      }),
      procedure("tendies.transcript", "app", async () => ({ rows: [TOOL_ROW], older: null, newer: null })),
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
  const verdict = await client.pair(await side.code(), device, "Rowan's iPad", fingerprint)
  if (verdict.kind !== "admitted") throw new Error(`the phone did not pair: ${verdict.why}`)
  return { client, device }
}

const healthOf = async (client: SealedClient, path: string): Promise<readonly [number, unknown]> => {
  const answered = await client.request("GET", path, null)
  return [answered.status, answered.status === 200 ? (jsonOf(answered.body) as { readonly wire: unknown }).wire : jsonOf(answered.body)]
}

const toolRowOf = async (client: SealedClient): Promise<readonly string[]> => {
  const answered = await client.request("POST", "/v1/rpc/tendies.transcript", { tendy: "t-1", at: null })
  return Object.keys((jsonOf(answered.body) as { readonly rows: readonly { readonly row: object }[] }).rows[0]!.row).sort()
}

const THEN_ROW = ["cut", "edits", "input", "kind", "outcome", "output", "tool"]
const NOW_ROW = ["called", ...THEN_ROW].sort()

test("a daemon answers its health to a phone on a sealed line through the relay: asked plainly, in 0.1.76's mark; asked for this wire, in its own, which a plain ask after does not take back", async () => {
  const side = await answering(HEALTH)
  const client = await side.phone(await side.fingerprint())
  const plain = await client.request("GET", "/v1/health", null)
  const asked = await healthOf(client, wireHealthPath(WIRE_MARK))
  const again = await healthOf(client, "/v1/health")
  expect([plain.status, plain.ended, jsonOf(plain.body), asked, again]).toEqual([200, "end", { ...HEALTH, wire: MARK_0_1_76 }, [200, WIRE_MARK], [200, WIRE_MARK]])
  side.owner.stop()
})

test("any wire a phone asks for is answered with the one this daemon serves it, never the one asked", async () => {
  const side = await answering(HEALTH)
  const client = await side.phone(await side.fingerprint())
  expect([await healthOf(client, wireHealthPath("aaaaaaaaaaaaa")), await healthOf(client, wireHealthPath(MARK_0_1_76))]).toEqual([
    [200, WIRE_MARK],
    [200, WIRE_MARK],
  ])
  side.owner.stop()
})

test("a path near the asked health is refused at the door as before: unpaired to a stranger, served nowhere to a paired phone", async () => {
  const side = await answering(HEALTH)
  const near = [`/v1/health?wire=${WIRE_MARK.toUpperCase()}`, `/v1/health?wire=${WIRE_MARK}&x=1`, "/v1/health?", `/v1/rpc/tendies.list?wire=${WIRE_MARK}`]
  const statuses = (client: SealedClient): Promise<number[]> => Promise.all(near.map(async (path) => (await client.request("GET", path, null)).status))
  const stranger = await statuses(await side.phone(await side.fingerprint()))
  const { client } = await paired(side)
  expect([stranger, await statuses(client), side.calls]).toEqual([[401, 401, 401, 401], [404, 404, 404, 404], []])
  side.owner.stop()
})

test("a phone that proves after only a plain health is answered in 0.1.76's shapes, and asking for this wire once proved does not switch it", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const client = await side.phone(fingerprint)
  const plain = await healthOf(client, "/v1/health")
  const verdict = await client.pair(await side.code(), await side.device(), "an older phone", fingerprint)
  const before = await toolRowOf(client)
  const asked = await healthOf(client, wireHealthPath(WIRE_MARK))
  const after = await toolRowOf(client)
  expect([plain, verdict.kind, before, asked, after]).toEqual([[200, MARK_0_1_76], "admitted", THEN_ROW, [200, MARK_0_1_76], THEN_ROW])
  side.owner.stop()
})

test("a phone that asks for this wire before it proves, or asks no health at all, is answered in this wire's shapes", async () => {
  const side = await answering(HEALTH)
  const fingerprint = await side.fingerprint()
  const asking = await side.phone(fingerprint)
  await healthOf(asking, "/v1/health")
  await healthOf(asking, wireHealthPath(WIRE_MARK))
  await asking.pair(await side.code(), await side.device(), "a phone that asks", fingerprint)
  const { client: silent } = await paired(side)
  expect([await toolRowOf(asking), await toolRowOf(silent), await healthOf(silent, "/v1/health")]).toEqual([NOW_ROW, NOW_ROW, [200, WIRE_MARK]])
  side.owner.stop()
})

const cardPress = { tendy: "t-1", word: "Show", what: "Show the forecast", done: { kind: "pressed" } }

test("the current phone, and one from before the ladder or before stalls, can pick a route and press a card after its plain then versioned health exchange", async () => {
  const side = await answering(HEALTH)
  try {
    const fingerprint = await side.fingerprint()
    const device = await side.device()
    for (const [first, mark] of [[true, WIRE_MARK], [false, WIRE_MARK], [false, BEFORE_SWITCHES], [false, BEFORE_STALLS]] as const) {
      const client = await side.phone(fingerprint)
      expect(await healthOf(client, "/v1/health")).toEqual([200, MARK_0_1_76])
      expect(await healthOf(client, wireHealthPath(mark))).toEqual([200, mark])
      expect(await healthOf(client, "/v1/health")).toEqual([200, mark])
      const verdict = first ? await client.pair(await side.code(), device, "phone", fingerprint) : await client.prove(device, fingerprint)
      expect(verdict.kind).toBe("admitted")
      await healthOf(client, wireHealthPath(PRIOR_MARKS[0]))
      expect((await client.request("POST", "/v1/rpc/models.recents", {})).status).toBe(200)
      expect((await client.request("POST", "/v1/rpc/tendies.unpin", { tendy: "t-1" })).status).toBe(200)
      expect((await client.request("POST", "/v1/rpc/gardens.press", cardPress)).status).toBe(200)
      expect(side.calls.splice(0)).toEqual(["recents as app", "unpin t-1 as app", "press t-1 as app"])
      client.close()
    }
  } finally {
    side.owner.stop()
  }
})

test("older, silent and unknown phone connections cannot acquire the new calls after proving", async () => {
  const side = await answering(HEALTH)
  try {
    const fingerprint = await side.fingerprint()
    const { client: initial, device } = await paired(side)
    initial.close()
    for (const mark of [null, "plain", MARK_0_1_76, ...PRIOR_MARKS.filter((one) => !PICKING_MARKS.includes(one)), "aaaaaaaaaaaaa"]) {
      const client = await side.phone(fingerprint)
      if (mark !== null) {
        await healthOf(client, "/v1/health")
        if (mark !== "plain") await healthOf(client, wireHealthPath(mark))
      }
      expect((await client.prove(device, fingerprint)).kind).toBe("admitted")
      await healthOf(client, wireHealthPath(WIRE_MARK))
      for (const name of ["tendies.unpin", "gardens.press", "models.recents", "tendies.hosting", "tendies.picks", "tendies.pin", "models.recent", "models.askAgain"] as const) {
        const response = await client.request("POST", `/v1/rpc/${name}`, inputs[name])
        expect(response.status, `${mark} ${name}`).toBe(403)
      }
      expect((await client.request("POST", "/v1/rpc/tendies.list", {})).status).toBe(200)
      expect(side.calls.splice(0)).toEqual(["tendies.list as app"])
      client.close()
    }
  } finally {
    side.owner.stop()
  }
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
  const other = await sealFingerprint(side.fake.world.crypto, (await side.fake.world.crypto.mint("agree")).public)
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
  expect((await side.owner.devices()).map((one) => one.name)).toEqual(["Rowan's iPad"])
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
  const other = await sealFingerprint(side.fake.world.crypto, (await side.fake.world.crypto.mint("agree")).public)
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
  const middleToPhone = await welcomed(crypto, stolen.agreement, phoneSide.hello)
  const phoneSeal = (await phoneSide.finish(middleToPhone.welcome)).seal
  const middle = await side.phone(fingerprint)
  const nonce = await middle.challenge()
  const key = base64UrlOf(device.public)
  const signature = base64UrlOf(await crypto.sign(device.secret, proveMessage(fingerprint, phoneSeal.session, nonce)))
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

test("only an admitted phone registers its own push address and a token never appears in a listing", async () => {
  const side = await answering(HEALTH)
  const stranger = await side.phone(await side.fingerprint())
  const path = "/v1/rpc/phone.push"
  expect((await stranger.request("POST", path, null)).status).toBe(401)
  const { client } = await paired(side)
  expect((await client.request("POST", path, { kind: "off", device: "other" })).status).toBe(400)
  const address = { kind: "fcm", key: "A".repeat(43), token: "private-token" }
  side.fake.env.set("TEND_FCM_CREDENTIALS", "/config/push.json")
  const reply = await client.request("POST", path, address)
  expect(jsonOf(reply.body)).toEqual({ kind: "done", done: { push: "fcm" } })
  expect(JSON.stringify(await side.owner.shown())).not.toContain(address.token)
  expect(JSON.stringify(await side.owner.devices())).not.toContain(address.key)
  expect((await client.request("POST", path, { kind: "off" })).status).toBe(200)
  side.owner.stop()
})

for (const previous of ["cstacmnl6vuky", "5safrvgzu66na", "xpzxd3suzlxtm", "n6jqaehej3aug", "enliaz2yywdp6", "t44dgbbybswtk"]) {
  test(`a phone built on ${previous}, before or after snoozes, keeps its wire through pairing and receives the same rows`, async () => {
    const side = await answering(HEALTH)
    const fingerprint = await side.fingerprint()
    const client = await side.phone(fingerprint)
    expect(await healthOf(client, wireHealthPath(previous))).toEqual([200, previous])
    await client.pair(await side.code(), await side.device(), "phone", fingerprint)
    expect(await healthOf(client, "/v1/health")).toEqual([200, previous])
    expect(await toolRowOf(client)).toEqual(NOW_ROW)
    side.owner.stop()
  })
}

test("a sleeping phone gets a sealed route for the asking Tendy after disconnecting from the relay", async () => {
  const side = await answering(HEALTH)
  const { client, device } = await paired(side)
  const { fake, owner } = side
  const token = "test-android-endpoint"
  const key = await pushKey(fake.world.crypto, device.secret, (await owner.devices())[0]!.id)
  const account = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const privateKey = account.privateKey.export({ type: "pkcs8", format: "pem" })
  const json = (data: unknown) => new TextEncoder().encode(JSON.stringify(data))
  fake.env.set("TEND_FCM_CREDENTIALS", "/admin/push.json")
  await fake.files.writePrivate("/admin/push.json", json({ project_id: "test", client_email: "sender@example.test", private_key: privateKey }))
  const register = await client.request("POST", "/v1/rpc/phone.push", { kind: "fcm", token, key })
  expect(register.status).toBe(200)
  client.close()
  const url = "https://fcm.googleapis.com/v1/projects/test/messages:send"
  fake.http.respond("POST", "https://oauth2.googleapis.com/token", { kind: "response", status: 200, headers: [], body: json({ access_token: "only-for-this-test" }) })
  fake.http.respond("POST", url, { kind: "response", status: 200, headers: [], body: json({}) })
  const from = TendyId.spelled("t-asking-builder")
  const notify = owner.notifyWhenIdle(() => false)
  const running: Promise<void>[] = []
  notify(() => DATA, () => { throw new Error("nothing was open") })
  notify(() => ({ ...DATA, asks: [{ ...fixture().asks[0]!, from, id: CallId.spelled("ask-123"), changes: [], overdue: false }] }), (job) => running.push(job(new AbortController().signal)))
  fake.clock.advance(2000)
  await Promise.all(running)
  const request = fake.http.sent().find((one) => one.url === url)
  const body = new TextDecoder().decode(request?.body)
  expect(body).not.toContain(from)
  expect(body).not.toContain(key)
  const { message } = JSON.parse(body)
  expect(message.token).toBe(token)
  expect(await openTicket(fake.world.crypto, key, message.data.ticket)).toBe(from)
  owner.stop()
})
