import { expect, test } from "bun:test"

import { done } from "../../../../packages/protocol/src/answer"
import { BuildId, type Health } from "../../../../packages/protocol/src/index"
import { RoleId, TendyId } from "../../../../packages/protocol/src/ids"
import { base32Of, fromBase64Url } from "../../../../packages/protocol/src/keys"
import { readLineAsk, readLineTold } from "../../../../packages/protocol/src/phone"
import { daemonSeal, decodePlain, encodePlainChunk, encodePlainControl, phoneHello, sealFingerprint, type Seal } from "../../../../packages/protocol/src/seal"
import type { Data } from "../../../../packages/view/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Cryptography, KeyPair, Serve } from "../../../../packages/world/src/index"
import { procedure, serve } from "../serve/index"
import { pulse } from "../serve/pulse"
import { BROKEN_CODE } from "./door"
import { fingerprintOf, phone, phoneKeys, phoneTurnOf, type Phone } from "./index"
import { TOLD, TOLD_RELAY } from "./told"
import { controlsCarried, endpointChunks, markersCarried, pipeBytes, pipeLines, textMarker, toldRelay, type Marker } from "./test-support/carried"
import { meddlingRelay, passThrough, type Carried, type InProcessRelay, type Meddle } from "./test-support/relay"
import { pipeAddressOf, sealedClient, type SealedClient } from "./test-support/phone"

const RELAY = "https://relay.test"
const FOLDER = "/daemon/phone"
const APP = "marker-app-credential-Pq8"
const NAME = "Marker phone name Zt5"
const INPUT = "marker-input-draft-Ka9"
const ANSWER = "marker-answer-draft-Vb3"
const STREAMED = "marker-stream-role-Hx4"
const REFUSAL = "roles.list is not one a phone may call"
const HEALTH: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("relay-test.1"), startedAt: "2026-11-23T09:00:00.000Z" }
const DATA: Data = {
  roles: [{ id: RoleId.spelled("builder"), name: STREAMED, slot: 0, pickable: true }],
  tendies: [],
  asks: [],
  drawn: [],
  pages: [],
  threads: [],
  published: [],
  waiting: [],
  machines: [],
  automations: [],
  deletions: [],
}
const TAG_BYTES = 16

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const settle = async (): Promise<void> => {
  for (let at = 0; at < 50; at += 1) await turn()
}

const eventually = async <T>(read: () => T, expected: T): Promise<void> => {
  for (let at = 0; at < 2_000 && !Bun.deepEquals(read(), expected); at += 1) await turn()
  expect(read()).toEqual(expected)
}

const frontDoor = (drafts: string[], served: string[]): Serve => {
  const inner = serve({
    held: (_name, work) => work(),
    holds: async () => ({ kind: "whole", status: 403, headers: [], body: new Uint8Array() }),
    health: HEALTH,
    app: APP,
    holder: () => null,
    procedures: [
      procedure("tendies.keepDraft", "app", async (input) => {
        drafts.push(input.draft)
        return done("kept", true)
      }),
      procedure("tendies.draft", "app", async () => ANSWER),
      procedure("roles.list", "app", async () => []),
    ],
    mcp: { list: async () => [], call: async () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "no tools" } }) as never },
    data: () => DATA,
    live: () => ({ kind: "refused", error: "unknown", why: "nothing to follow" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  })
  return (asked) => {
    served.push(asked.path)
    return inner(asked)
  }
}

type Answering = {
  readonly fake: FakeWorld
  readonly relay: InProcessRelay
  readonly owner: Phone
  readonly drafts: string[]
  readonly served: string[]
  readonly fingerprint: string
  phone(): Promise<SealedClient>
  pipes(): string
  code(): Promise<string>
}

const answering = async (meddle: Meddle): Promise<Answering> => {
  const fake = fakeWorld(FAKE_START)
  const { crypto } = fake.world
  const relay = meddlingRelay(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto }, meddle)
  const drafts: string[] = []
  const served: string[] = []
  const owner = phone({ world: fake.world, folder: FOLDER, serve: frontDoor(drafts, served), app: APP, changed: () => {}, report: () => {} })
  await owner.turn(phoneTurnOf("on", RELAY))
  await eventually(() => owner.state().kind, "up")
  const fingerprint = await fingerprintOf(fake.world, await phoneKeys(fake.world, FOLDER))
  const pipes = (): string => {
    const state = owner.state()
    if (state.kind !== "up") throw new Error("the phone is not up")
    return state.pipes
  }
  return {
    fake,
    relay,
    owner,
    drafts,
    served,
    fingerprint,
    pipes,
    phone: () => sealedClient(fake.lines, crypto, pipes(), fingerprint),
    code: async () => {
      const started = await owner.pair()
      if (started.kind !== "read") throw new Error("pairing did not start")
      return started.answer.code
    },
  }
}

const jsonOf = (body: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(body))

const bytesMarker = (name: string, bytes: Uint8Array | null): Marker => {
  if (bytes === null) throw new Error(`${name} is not base64url`)
  return { name, bytes }
}

const keyMarkers = (device: KeyPair): readonly Marker[] => [
  textMarker("the device's public key, x", device.publicJwk.x!),
  textMarker("the device's public key, y", device.publicJwk.y!),
  bytesMarker("the device's public key, x as bytes", fromBase64Url(device.publicJwk.x!)),
  bytesMarker("the device's public key, y as bytes", fromBase64Url(device.publicJwk.y!)),
]

const sealsWithOtherKeys = async (crypto: Cryptography): Promise<readonly Seal[]> => {
  const other = await crypto.mint("agree")
  const hello = await phoneHello(crypto, (await sealFingerprint(crypto, other.publicJwk))!)
  const daemon = await daemonSeal(crypto, other, hello.hello)
  if (daemon.kind !== "opened") throw new Error(daemon.why)
  return [daemon.seal, await hello.finish(daemon.welcome)]
}

const opensWith = async (seals: readonly Seal[], frame: Uint8Array): Promise<boolean> => {
  const opened = await Promise.all(seals.map((seal) => seal.open(frame).then(() => true, () => false)))
  return opened.some((one) => one)
}

const readable = (frame: Uint8Array, ids: ReadonlySet<number>): boolean => {
  const plain = decodePlain(frame)
  if (plain === null) return false
  if (plain.kind === "chunk") return ids.has(plain.id)
  return readLineAsk(plain.text) !== null || readLineTold(plain.text) !== null
}

type Shown = { readonly bytes: number; readonly version: number; readonly parts: readonly (readonly [string, number])[] }

const helloShown = (hello: Uint8Array, fingerprint: string): Shown => ({
  bytes: hello.length,
  version: hello[0]!,
  parts: [
    ["a one-time public key", hello[1] === 4 ? hello.subarray(1, 66).length : 0],
    ["the daemon's fingerprint", base32Of(hello.subarray(66)) === fingerprint ? hello.subarray(66).length : 0],
  ],
})

const welcomeShown = (welcome: Uint8Array, daemonPoint: Uint8Array): Shown => ({
  bytes: welcome.length,
  version: welcome[0]!,
  parts: [
    ["the daemon's static public key", Bun.deepEquals(welcome.subarray(1, 66), daemonPoint) ? 65 : 0],
    ["the daemon's one-time public key", welcome[66] === 4 && !Bun.deepEquals(welcome.subarray(66, 131), daemonPoint) ? 65 : 0],
    ["a proof", welcome.subarray(131).length],
  ],
})

test("a relay that records every frame it carries, on both doors, learns nothing of pairing, proving, calls, answers, the data stream or a refusal", async () => {
  const side = await answering(passThrough)
  const { crypto } = side.fake.world
  const device = await crypto.mint("sign")
  const code = await side.code()
  const first = await side.phone()
  const challengeOne = await first.challenge()
  const paired = await first.pair(code, device, NAME, side.fingerprint)
  const second = await side.phone()
  const challengeTwo = await second.challenge()
  const proved = await second.prove(device, side.fingerprint)
  const kept = await second.request("POST", "/v1/rpc/tendies.keepDraft", { tendy: TendyId.spelled("t-1"), draft: INPUT })
  const draft = await second.request("POST", "/v1/rpc/tendies.draft", { tendy: TendyId.spelled("t-1") })
  const streamed = await second.firstLines("GET", "/v1/data/stream", null, 1)
  const refused = await second.request("POST", "/v1/rpc/roles.list", {})
  await settle()
  const sentPlain = [first.plainSent(), second.plainSent()]
  const heardPlain = [first.plainHeard(), second.plainHeard()]
  side.owner.stop()
  await settle()

  expect([paired.kind, proved.kind, kept.status, side.drafts, jsonOf(draft.body), streamed[0]?.includes(STREAMED), refused.status, jsonOf(refused.body)]).toEqual([
    "admitted",
    "admitted",
    200,
    [INPUT],
    ANSWER,
    true,
    403,
    { error: { kind: "unauthorized", why: REFUSAL } },
  ])

  const carried: readonly Carried[] = side.relay.carried()
  const markers: readonly Marker[] = [
    textMarker("the pairing code", code),
    textMarker("the device's name", NAME),
    ...keyMarkers(device),
    textMarker("the first line's challenge", challengeOne),
    textMarker("the second line's challenge", challengeTwo),
    textMarker("a procedure's name", "tendies.keepDraft"),
    textMarker("another procedure's name", "tendies.draft"),
    textMarker("the refused procedure's name", "roles.list"),
    textMarker("a request's path", "/v1/rpc/"),
    textMarker("the data stream's path", "/v1/data/stream"),
    textMarker("the input", INPUT),
    textMarker("the answer", ANSWER),
    textMarker("the stream's content", STREAMED),
    textMarker("the refusal's words", REFUSAL),
    textMarker("the app's credential", APP),
  ]
  expect(markersCarried(carried, markers)).toEqual([])

  expect(controlsCarried(carried)).toEqual([
    "endpoint heard claim",
    "endpoint heard pipe-admitted",
    "endpoint sent challenge",
    "endpoint sent hello",
    "endpoint sent pipe-open",
  ])

  const lines = pipeLines(carried)
  const daemonPoint = (await crypto.point((await phoneKeys(side.fake.world, FOLDER)).agreement.publicJwk))!
  const others = await sealsWithOtherKeys(crypto)
  const ids = new Set(Array.from({ length: 32 }, (_, at) => at))
  const pipes = await Promise.all(
    lines.map(async (line, at) => {
      const fromPhone = pipeBytes(carried, line, "heard")
      const toPhone = pipeBytes(carried, line, "sent")
      const sealed = [...fromPhone.slice(1), ...toPhone.slice(1)]
      return {
        hello: helloShown(fromPhone[0]!, side.fingerprint),
        welcome: welcomeShown(toPhone[0]!, daemonPoint),
        fromPhone: fromPhone.slice(1).map((frame) => frame.length),
        toPhone: toPhone.slice(1).map((frame) => frame.length),
        toDaemonIsWhatThePhoneSent: Bun.deepEquals(endpointChunks(carried, "sent", at + 1), fromPhone),
        fromDaemonIsWhatThePhoneHeard: Bun.deepEquals(endpointChunks(carried, "heard", at + 1), toPhone),
        opened: (await Promise.all(sealed.map((frame) => opensWith(others, frame)))).filter((one) => one).length,
        read: sealed.filter((frame) => readable(frame, ids)).length,
      }
    }),
  )
  const hello: Shown = { bytes: 86, version: 1, parts: [["a one-time public key", 65], ["the daemon's fingerprint", 20]] }
  const welcome: Shown = { bytes: 147, version: 1, parts: [["the daemon's static public key", 65], ["the daemon's one-time public key", 65], ["a proof", TAG_BYTES]] }
  expect(pipes).toEqual(
    [0, 1].map((at) => ({
      hello,
      welcome,
      fromPhone: sentPlain[at]!.map((length) => length + TAG_BYTES),
      toPhone: heardPlain[at]!.map((length) => length + TAG_BYTES),
      toDaemonIsWhatThePhoneSent: true,
      fromDaemonIsWhatThePhoneHeard: true,
      opened: 0,
      read: 0,
    })),
  )
  expect(new Set(pipes.map((one) => one.fromPhone.length)).has(0)).toBe(false)

  expect(toldRelay(carried)).toEqual([TOLD.phoneOff])
})

test("every close a phone can provoke tells the relay only words on the daemon's own list, and nothing the phone sent", async () => {
  const side = await answering(passThrough)
  const { crypto } = side.fake.world
  const helloMarker = "marker-hello-Wd2"
  const controlMarker = "marker-control-Rf6"
  const pathMarker = "/marker-path-Jn1"
  const bytesMarkerText = "marker-bytes-Ys8"
  const rawMarker = "marker-raw-frame-Uc3"
  const nameMarker = "marker-name-Lp0"
  const closes: number[] = []
  const raw = await side.fake.lines.dial(pipeAddressOf(side.pipes()), { text: () => {}, bytes: () => {}, closed: (code) => closes.push(code) })
  if (raw.kind !== "open") throw new Error("the pipe did not open")
  raw.line.send(new TextEncoder().encode(helloMarker.padEnd(86, "!")))

  const notAControl = await side.phone()
  notAControl.sendPlain(encodePlainControl(JSON.stringify({ t: controlMarker })))
  const bodied = await side.phone()
  bodied.sendAsk({ kind: "request", id: 1, method: "POST", path: pathMarker, bytes: 10 })
  const stray = await side.phone()
  const badName = await stray.pair(await side.code(), await crypto.mint("sign"), `${nameMarker}\u0007`, side.fingerprint)
  stray.sendPlain(encodePlainChunk(99, new TextEncoder().encode(bytesMarkerText)))
  const unsealed = await side.phone()
  unsealed.sendRaw(new TextEncoder().encode(rawMarker.padEnd(40, "!")))

  const device = await crypto.mint("sign")
  const kept = await side.phone()
  const paired = await kept.pair(await side.code(), device, NAME, side.fingerprint)
  const nowhere = await kept.request("GET", pathMarker, null)
  const [one] = await side.owner.devices()
  await side.owner.revoke(one!.id)
  const ended = await Promise.all([notAControl.closed, bodied.closed, stray.closed, unsealed.closed, kept.closed])
  await settle()
  side.owner.stop()
  await settle()

  expect([badName.kind, paired.kind, nowhere.status, closes.length, ended.map((close) => close.code)]).toEqual(["denied", "admitted", 404, 1, [4400, 4403, 4400, 4400, 4403]])
  const carried = side.relay.carried()
  const saidByTheDaemon = carried.filter((one) => one.door === "endpoint" && one.way === "heard")
  const markers = [helloMarker, controlMarker, pathMarker, bytesMarkerText, rawMarker, nameMarker, NAME].map((text) => textMarker(text, text))
  expect([markersCarried(saidByTheDaemon, markers), markersCarried(carried, markers)]).toEqual([[], [helloMarker, rawMarker]])
  const told = toldRelay(carried)
  expect(told.filter((words) => !(TOLD_RELAY as readonly string[]).includes(words))).toEqual([])
  expect([...new Set(told)].sort()).toEqual(
    [
      "not a hello this seal knows",
      TOLD.notAControl,
      TOLD.strangerBody,
      TOLD.strayBytes,
      "The seal is broken: a frame that is not the next one from the other end.",
      TOLD.revoked,
      TOLD.phoneOff,
    ].sort(),
  )
})

const flipped = (frame: Uint8Array): Uint8Array => {
  const changed = frame.slice()
  changed[changed.length - 1]! ^= 1
  return changed
}

const swapping = (first: number): Meddle => {
  let held: Uint8Array | null = null
  return (way, frame, at) => {
    if (way !== "to-daemon") return [frame]
    if (at === first) {
      held = frame
      return []
    }
    if (at === first + 1 && held !== null) return [frame, held]
    return [frame]
  }
}

const atFirstRequest = (change: (frame: Uint8Array) => readonly Uint8Array[]): Meddle => (way, frame, at) => (way === "to-daemon" && at === 1 ? change(frame) : [frame])

const meddled: readonly (readonly [string, () => Meddle, readonly string[]])[] = [
  ["changes one bit of a sealed frame", () => atFirstRequest((frame) => [flipped(frame)]), []],
  ["drops a sealed frame", () => atFirstRequest(() => []), []],
  ["sends a sealed frame twice", () => atFirstRequest((frame) => [frame, frame]), ["/v1/health"]],
  ["swaps two sealed frames", () => swapping(1), []],
]

for (const [does, meddle, served] of meddled) {
  test(`a relay that ${does} has the line broken at the next frame, and nothing of what it meddled with served`, async () => {
    const side = await answering(meddle())
    const client = await side.phone()
    const answered = Promise.all([client.request("GET", "/v1/health", null), client.request("GET", "/v1/health", null)])
    const closed = await client.closed
    await answered
    expect([closed.code, side.served]).toEqual([BROKEN_CODE, [...served]])
    side.owner.stop()
  })
}
