import { expect, test } from "bun:test"

import { phone, phoneTurnOf } from "../../../apps/daemon/src/phone/index"
import { procedure, serve } from "../../../apps/daemon/src/serve/index"
import { pulse } from "../../../apps/daemon/src/serve/pulse"
import { fromBase64Url } from "../../protocol/src/keys"
import { BuildId, TendyId, type DaemonHealth, type LiveLine } from "../../protocol/src/index"
import { readPairingLink } from "../../protocol/src/phone"
import { parsePipeAck, parseRouteControl } from "../../protocol/src/relay"
import { WIRE_MARK } from "../../protocol/src/wire"
import type { Data } from "../../view/src/index"
import { fixture } from "../../view/src/fake"
import { FAKE_START, fakeWorld } from "../../world/src/fake"
import { recordingRelay, type Carried } from "../test-support/relay"
import { isRefused } from "./index"
import { pairFrom } from "./pairing"
import { relayClient } from "./relay"

const RELAY = "https://relay.test"
const APP = "the-app-credential"
const OURS = { wire: WIRE_MARK, version: "0.1.1" }
const HEALTH: DaemonHealth = { status: "ready", instance: "instance-1", build: BuildId.spelled("0.1.1+relay-proof"), startedAt: "2026-11-23T09:00:00.000Z" }
const STAND: LiveLine = { kind: "stand", epoch: "e-1", n: 0, page: { rows: [], older: null, newer: null }, open: [], queued: [] }

const NAME = "Phone named Zq7Kp4Wm"
const ASKED = "t-asked-Rv3Hn8Xc2Lq"
const ANSWERED = "answered Bm5Tj9Ds6Gy"
const STREAMED = "streamed Fw2Nc7Qk4Pz"
const CALLED = "tendies.draft"
const REFUSED_CALL = "settings.list"
const REFUSED_WORDS = "is not one a phone may call"

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 4_000 && !read(); at += 1) await turn()
  expect(read()).toBe(true)
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

const base64Of = (bytes: Uint8Array, url: boolean): string => {
  const plain = Buffer.from(bytes).toString("base64")
  return url ? plain.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") : plain
}

const shapesOf = (raw: Uint8Array): readonly Uint8Array[] => {
  const encoded = [false, true].flatMap((url) =>
    [0, 1, 2].map((shift) => {
      const shifted = new Uint8Array(shift + raw.length)
      shifted.set(raw, shift)
      const text = base64Of(shifted, url)
      return utf8(text.slice(shift === 0 ? 0 : 4, text.length - 4))
    }),
  )
  return [raw, ...encoded]
}

const holds = (frame: Uint8Array, shape: Uint8Array): boolean => {
  for (let at = 0; at + shape.length <= frame.length; at += 1) {
    if (shape.every((byte, step) => frame[at + step] === byte)) return true
  }
  return false
}

const bytesOf = (carried: Carried): Uint8Array => (typeof carried.frame === "string" ? utf8(carried.frame) : carried.frame)

const seenIn = (carried: readonly Carried[], markers: Readonly<Record<string, Uint8Array>>): readonly string[] =>
  Object.entries(markers)
    .filter(([, raw]) => shapesOf(raw).some((shape) => carried.some((one) => holds(bytesOf(one), shape))))
    .map(([name]) => name)

test("the relay carries nothing it can read: pairing, proving, a call, its answer, the data stream and a refusal ride sealed, and every text frame is the relay's own", async () => {
  const fake = fakeWorld(FAKE_START)
  const relay = recordingRelay(fake.lines, RELAY, { clock: fake.clock, random: fake.world.random, crypto: fake.world.crypto })
  const asked: unknown[] = []
  const streamed: Data = { ...fixture(), tendies: fixture().tendies.map((tendy, at) => (at === 0 ? { ...tendy, name: STREAMED } : tendy)) }
  const front = serve({
    held: (_name, work) => work(),
    holds: async () => ({ kind: "whole", status: 403, headers: [], body: new Uint8Array() }),
    health: HEALTH,
    app: APP,
    holder: () => null,
    procedures: [
      procedure(CALLED, "app", async (input) => {
        asked.push(input)
        return ANSWERED
      }),
    ],
    mcp: { list: async () => [], call: async () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "no tools" } }) as never },
    data: () => streamed,
    live: () => ({
      kind: "follows",
      lines: (async function* () {
        yield STAND
      })(),
    }),
    pulse: pulse(),
    closing: new AbortController().signal,
  })
  const owner = phone({ world: fake.world, folder: "/daemon/phone", serve: front, app: APP, changed: () => {}, report: () => {} })
  await owner.turn(phoneTurnOf("on", RELAY))
  await until(() => owner.state().kind === "up")
  const started = await owner.pair()
  if (started.kind !== "read") throw new Error("pairing did not start")
  const link = readPairingLink(started.answer.link)
  if (link === null) throw new Error("the daemon's link does not read")
  const reach = { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }

  const paired = await pairFrom(started.answer.link, NAME, reach, OURS, () => {}, new AbortController().signal)
  if (paired.kind !== "paired") throw new Error(`the phone did not pair: ${JSON.stringify(paired)}`)
  const client = relayClient(paired.pairing, reach, OURS)
  await until(() => client.state().kind === "up")
  const answer = await client.call(CALLED, { tendy: TendyId.spelled(ASKED) })
  const seen: Data[] = []
  const stop = new AbortController()
  const reading = client.data(stop.signal, (data) => seen.push(data))
  await until(() => seen.length === 1)
  stop.abort()
  await reading
  const refused = await client.call(REFUSED_CALL, {})
  client.stop()
  owner.stop()
  relay.stop()

  const { x, y } = paired.pairing.key.publicJwk
  if (x === undefined || y === undefined) throw new Error("the phone's key has no point")
  const carried = relay.carried()
  const markers: Readonly<Record<string, Uint8Array>> = {
    "the pairing code": utf8(link.code),
    "the device's name": utf8(NAME),
    "the key's x": utf8(x),
    "the key's y": utf8(y),
    "the key's x as bytes": fromBase64Url(x) ?? new Uint8Array(),
    "the key's y as bytes": fromBase64Url(y) ?? new Uint8Array(),
    "the call's name": utf8(CALLED),
    "the call's path": utf8(`/v1/rpc/${CALLED}`),
    "the stream's path": utf8("/v1/data/stream"),
    "the input": utf8(ASKED),
    "the answer": utf8(ANSWERED),
    "the stream's content": utf8(STREAMED),
    "the refused call": utf8(REFUSED_CALL),
    "the refusal's words": utf8(REFUSED_WORDS),
  }
  const texts = carried.flatMap((one) => (typeof one.frame === "string" ? [one.frame] : []))

  expect([answer, asked, seen[0]?.tendies[0]?.name, isRefused(refused) ? refused.why : "answered"]).toEqual([ANSWERED, [{ tendy: ASKED }], STREAMED, `${REFUSED_CALL} ${REFUSED_WORDS}`])
  expect([carried.filter((one) => one.door === "pipe").length > 20, carried.filter((one) => one.door === "endpoint").length > 20, Object.values(markers).every((raw) => raw.length >= 8)]).toEqual([true, true, true])
  expect(seenIn(carried, markers)).toEqual([])
  expect(texts.filter((text) => parseRouteControl(text) === null && parsePipeAck(text) === null)).toEqual([])
  expect(seenIn([{ door: "pipe", way: "heard", frame: `{"name":"${NAME}"}` }, { door: "pipe", way: "heard", frame: utf8(`x${base64Of(utf8(ANSWERED), true)}x`) }], markers)).toEqual(["the device's name", "the answer"])
})
