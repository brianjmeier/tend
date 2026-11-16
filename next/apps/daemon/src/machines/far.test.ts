import { afterEach, describe, expect, test } from "bun:test"

import type { Hand } from "../../../../packages/protocol/src/answer"
import type { Json } from "../../../../packages/protocol/src/decode"
import { FAKE_START, fakeWorld, seededRandom } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { handedLinkCredential, mintLinkCredential } from "../link/index"
import { pulse } from "../serve/pulse"
import { farServed, serveFar, ticksOf, type Procedure } from "./far"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const SOCKET = "/far/.tend/link.sock"
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const heard: { readonly by: Hand; readonly input: Json }[] = []

const procedures: Readonly<Record<string, Procedure>> = {
  "tendies.list": async (by, input) => {
    heard.push({ by, input })
    return { kind: "answered", value: ["t-ash"] }
  },
}

const noFrames = async function* () {}

describe("what a daemon that is not Home serves over its link", () => {
  test("a call names its procedure, the hand it is made in and its input, and is answered by the function handed for it", async () => {
    heard.length = 0
    const served = farServed(procedures, noFrames)
    const by: Hand = { kind: "machine", machine: "local" }
    expect(await served.call(by, "tendies.list", { garden: "home" }, new AbortController().signal)).toEqual({ kind: "answered", value: ["t-ash"] })
    expect(heard).toEqual([{ by, input: { garden: "home" } }])
  })

  test("an unknown procedure is refused naming it", async () => {
    const served = farServed(procedures, noFrames)
    expect(await served.call({ kind: "person" }, "tendies.burn", null, new AbortController().signal)).toEqual({ kind: "failed", why: "this machine serves no tendies.burn over its link: it serves tendies.list" })
  })
})

describe("who serves far ends", () => {
  test("Home never serves far ends, credential or not", async () => {
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    const credential = mintLinkCredential({ random: seededRandom(1n) })
    expect(await serveFar({ machine: home, credential, socket: SOCKET, served: farServed(procedures, noFrames) }, world, report, life.signal)).toEqual({ kind: "not-serving", why: "Home serves no far ends: other machines are reached from Home, never the other way" })
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable")
  })

  test("a daemon that was handed no credential serves no far ends", async () => {
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    expect(await serveFar({ machine: devbox, credential: null, socket: SOCKET, served: farServed(procedures, noFrames) }, world, report, life.signal)).toEqual({ kind: "not-serving", why: "devbox was handed no link credential when it started, so it serves no far ends" })
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable")
  })

  test("a daemon on another machine, handed a credential, serves its link on the socket to a lane that proves it, as Home's machine", async () => {
    heard.length = 0
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    const credential = handedLinkCredential("cd".repeat(32))
    if (credential === null) throw new Error("not a credential")
    expect((await serveFar({ machine: devbox, credential, socket: SOCKET, served: farServed(procedures, noFrames) }, world, report, life.signal)).kind).toBe("serving")
    const dialed = await sockets.dial(SOCKET)
    if (dialed.kind !== "dialed") throw new Error(dialed.why)
    const call = JSON.stringify({ kind: "call", id: "c-1", procedure: "tendies.list", input: null, person: false })
    await dialed.wire.write(encoder.encode(`control\n${credential.line()}\n${call}\n`))
    const reader = dialed.wire.incoming.getReader()
    const answer = await reader.read()
    expect(decoder.decode(answer.value)).toBe(`${JSON.stringify({ kind: "answer", id: "c-1", value: ["t-ash"] })}\n`)
    expect(heard).toEqual([{ by: { kind: "machine", machine: "local" }, input: null }])
    life.abort()
    await Promise.resolve()
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable")
  })
})

describe("a daemon that is not Home calls Home", () => {
  test("on the lane Home dialled, and is answered there", async () => {
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    const credential = handedLinkCredential("ef".repeat(32))
    if (credential === null) throw new Error("not a credential")
    const serving = await serveFar({ machine: devbox, credential, socket: SOCKET, served: farServed(procedures, noFrames) }, world, report, life.signal)
    if (serving.kind !== "serving") throw new Error("not serving")
    const dialed = await sockets.dial(SOCKET)
    if (dialed.kind !== "dialed") throw new Error(dialed.why)
    await dialed.wire.write(encoder.encode(`control\n${credential.line()}\n`))
    const reader = dialed.wire.incoming.getReader()
    const asked = serving.home.request("tools.call", { tool: "shelf" }, null)
    const call = JSON.parse(decoder.decode((await reader.read()).value)) as { readonly kind: string; readonly id: string; readonly procedure: string; readonly input: Json }
    expect(call).toEqual({ kind: "call", id: call.id, procedure: "tools.call", input: { tool: "shelf" } })
    await dialed.wire.write(encoder.encode(`${JSON.stringify({ kind: "answer", id: call.id, value: "done" })}\n`))
    expect(await asked).toEqual({ kind: "answered", value: "done" })
    life.abort()
  })
})

describe("the frames a daemon that is not Home serves", () => {
  test("each is a bare tick carrying the pulse of its roster as the revision, from the revision asked for on", async () => {
    const moved = pulse()
    moved.touch()
    const stop = new AbortController()
    const frames = ticksOf(moved)(0, stop.signal)[Symbol.asyncIterator]()
    const first = await frames.next()
    moved.touch()
    moved.touch()
    const second = await frames.next()
    const later = ticksOf(moved)(3, stop.signal)[Symbol.asyncIterator]().next()
    moved.touch()
    const third = await later
    stop.abort()
    expect([first.value, second.value, third.value, (await frames.next()).done]).toEqual([{ revision: 1, body: null }, { revision: 3, body: null }, { revision: 4, body: null }, true])
  })
})
