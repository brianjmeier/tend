import { afterEach, describe, expect, test } from "bun:test"

import type { Hand } from "../../../../packages/protocol/src/answer"
import { TendyId } from "../../../../packages/protocol/src/ids"
import type { Json } from "../../../../packages/protocol/src/decode"
import { FAKE_START, fakeWorld, seededRandom } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { handedLinkCredential, mintLinkCredential } from "../link/index"
import { reading, type Caller, type Handler } from "../serve/index"
import { pulse } from "../serve/pulse"
import { done } from "../../../../packages/tend/src/answers"
import { farServed, onceStarted, serveFar, ticksOf, type Procedure } from "./far"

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

const ASH = TendyId.spelled("t-ash")
const BIRCH = TendyId.spelled("t-birch")

const ran: { readonly name: string; readonly as: Caller; readonly input: unknown }[] = []

const socket: readonly Handler[] = [
  reading("tendies.state", "app", async (input, as) => {
    ran.push({ name: "tendies.state", as, input })
    return { kind: "read", answer: { kind: "idle" } } as const
  }),
  reading("tendies.end", "runtime", async (input, as) => {
    ran.push({ name: "tendies.end", as, input })
    return { kind: "read", answer: done("ended", input.tendy) }
  }),
  reading("tendies.told", "runtime", async (input, as) => {
    ran.push({ name: "tendies.told", as, input })
    return { kind: "read", answer: { kind: "told" as const, told: { brief: null, said: [] } } }
  }),
  reading("tools.call", "tendy", async (input, as) => {
    ran.push({ name: "tools.call", as, input })
    return { kind: "read", answer: done("called", "here") }
  }),
]

const nobodyClaims = (): readonly MachineId[] => []

const served = (runsOn: (tendy: TendyId) => readonly MachineId[]) => farServed(procedures, socket, noFrames, runsOn)

const call = (by: Hand, name: string, input: Json) => served(nobodyClaims).call(by, name, input, new AbortController().signal, home)

describe("what a daemon that is not Home serves over its link", () => {
  test("a call names its procedure, the hand it is made in and its input, and is answered by the function handed for it", async () => {
    heard.length = 0
    const by: Hand = { kind: "machine", machine: "local" }
    expect(await call(by, "tendies.list", { garden: "home" })).toEqual({ kind: "answered", value: ["t-ash"] })
    expect(heard).toEqual([{ by, input: { garden: "home" } }])
  })

  test("a call of its own in the person's hand hears the person, and in a Tendy's hand hears the machine the link comes from, as it always has", async () => {
    heard.length = 0
    await call({ kind: "person" }, "tendies.list", null)
    await call({ kind: "tendy", tendy: ASH }, "tendies.list", null)
    expect(heard.map((one) => one.by)).toEqual([{ kind: "person" }, { kind: "machine", machine: home }])
  })

  test("an unknown procedure is refused naming it", async () => {
    expect(await call({ kind: "person" }, "tendies.burn", null)).toEqual({ kind: "failed", why: "this machine serves no tendies.burn over its link: it serves tendies.list and its socket's own procedures" })
  })
})

describe("a procedure forwarded over the link", () => {
  test("is answered at the door its hand names: the person's at the app's, a Tendy's and Tend's at the runtime's, in that hand", async () => {
    ran.length = 0
    expect(await call({ kind: "person" }, "tendies.state", { tendy: "t-ash" })).toEqual({ kind: "answered", value: { kind: "read", answer: { kind: "idle" } } })
    expect(await call({ kind: "tendy", tendy: BIRCH }, "tendies.end", { tendy: "t-ash", why: "done" })).toEqual({ kind: "answered", value: { kind: "read", answer: { kind: "done", done: { ended: "t-ash" } } } })
    expect(await call({ kind: "tend" }, "tendies.told", { tendy: "t-ash" })).toEqual({ kind: "answered", value: { kind: "read", answer: { kind: "told", told: { brief: null, said: [] } } } })
    expect(ran).toEqual([
      { name: "tendies.state", as: { kind: "app" }, input: { tendy: ASH } },
      { name: "tendies.end", as: { kind: "runtime", hand: { kind: "tendy", tendy: BIRCH } }, input: { tendy: ASH, why: "done" } },
      { name: "tendies.told", as: { kind: "runtime", hand: { kind: "tend" } }, input: { tendy: ASH } },
    ])
  })

  test("a Tendy's hand is refused when that Tendy is hosted here or listed by any machine other than the sender, in words naming it and where it runs; listed by the sender alone or by nobody, it is believed", async () => {
    ran.length = 0
    const vm = "vm" as MachineId
    const end = (runsOn: readonly MachineId[]) => served((tendy) => (tendy === BIRCH ? runsOn : [])).call({ kind: "tendy", tendy: BIRCH }, "tendies.end", { tendy: "t-ash", why: "done" }, new AbortController().signal, home)
    const answers = [await end([devbox]), await end([vm]), await end([home, vm]), await end([home]), await end([])]
    expect(answers.map((one) => one.kind)).toEqual(["failed", "failed", "failed", "answered", "answered"])
    expect(answers.slice(0, 3)).toEqual([
      { kind: "failed", why: "local spoke in the hand of t-birch, which runs on devbox: a Tendy's hand is believed only from the machine that hosts it" },
      { kind: "failed", why: "local spoke in the hand of t-birch, which runs on vm: a Tendy's hand is believed only from the machine that hosts it" },
      { kind: "failed", why: "local spoke in the hand of t-birch, which runs on vm: a Tendy's hand is believed only from the machine that hosts it" },
    ])
    expect(ran.map((one) => one.as)).toEqual([{ kind: "runtime", hand: { kind: "tendy", tendy: BIRCH } }, { kind: "runtime", hand: { kind: "tendy", tendy: BIRCH } }])
  })

  test("one the daemon does not serve is refused in words, and nothing runs", async () => {
    ran.length = 0
    expect(await call({ kind: "person" }, "tendies.landed", { tendy: "t-ash" })).toEqual({ kind: "failed", why: "this machine serves no tendies.landed over its link: it serves tendies.list and its socket's own procedures" })
    expect(ran).toEqual([])
  })

  test("the person's hand never reaches the runtime's door, a Tendy's or Tend's never the app's, and no hand reaches the door of a Tendy's own program; nothing runs", async () => {
    ran.length = 0
    expect(await call({ kind: "tendy", tendy: ASH }, "tendies.state", { tendy: "t-ash" })).toEqual({ kind: "failed", why: "tendies.state is the app's to call, with its own credential" })
    expect(await call({ kind: "tend" }, "tendies.state", { tendy: "t-ash" })).toEqual({ kind: "failed", why: "tendies.state is the app's to call, with its own credential" })
    expect(await call({ kind: "person" }, "tendies.told", { tendy: "t-ash" })).toEqual({ kind: "failed", why: "tendies.told is the runtime's to call, in a Tendy's hand or Tend's" })
    expect(await call({ kind: "person" }, "tools.call", { call: "shelf.put", input: null })).toEqual({ kind: "failed", why: "tools.call is the Tendy's to call, with its own credential" })
    expect(await call({ kind: "tendy", tendy: ASH }, "tools.call", { call: "shelf.put", input: null })).toEqual({ kind: "failed", why: "tools.call is the Tendy's to call, with its own credential" })
    expect(ran).toEqual([])
  })

  test("one in a machine's own hand is run as no caller, and nothing runs", async () => {
    ran.length = 0
    expect(await call({ kind: "machine", machine: home }, "tendies.state", { tendy: "t-ash" })).toEqual({ kind: "failed", why: "this machine serves no tendies.state over its link in a machine's own hand: a procedure runs here in the person's hand, a Tendy's or Tend's" })
    expect(ran).toEqual([])
  })

  test("an input the procedure does not read is refused naming it, and nothing runs", async () => {
    ran.length = 0
    const refused = await call({ kind: "person" }, "tendies.state", { tendy: "t-ash", verbose: true })
    expect(refused.kind === "failed" && refused.why.startsWith("tendies.state was sent something it does not read: ")).toBe(true)
    expect(ran).toEqual([])
  })
})

describe("who serves far ends", () => {
  test("Home never serves far ends, credential or not", async () => {
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    const credential = mintLinkCredential({ random: seededRandom(1n) })
    expect(await serveFar({ machine: home, credential, socket: SOCKET, served: farServed(procedures, [], noFrames, nobodyClaims) }, world, report, life.signal)).toEqual({ kind: "not-serving", why: "Home serves no far ends: other machines are reached from Home, never the other way" })
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable")
  })

  test("a daemon that was handed no credential serves no far ends", async () => {
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    expect(await serveFar({ machine: devbox, credential: null, socket: SOCKET, served: farServed(procedures, [], noFrames, nobodyClaims) }, world, report, life.signal)).toEqual({ kind: "not-serving", why: "devbox was handed no link credential when it started, so it serves no far ends" })
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable")
  })

  test("a daemon on another machine, handed a credential, serves its link on the socket to a lane that proves it, as Home's machine", async () => {
    heard.length = 0
    const { world, sockets } = fakeWorld(FAKE_START)
    const life = new AbortController()
    const credential = handedLinkCredential("cd".repeat(32))
    if (credential === null) throw new Error("not a credential")
    expect((await serveFar({ machine: devbox, credential, socket: SOCKET, served: farServed(procedures, [], noFrames, nobodyClaims) }, world, report, life.signal)).kind).toBe("serving")
    const dialed = await sockets.dial(SOCKET)
    if (dialed.kind !== "dialed") throw new Error(dialed.why)
    const call = JSON.stringify({ kind: "call", id: "c-1", procedure: "tendies.list", input: null, by: null })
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
    const serving = await serveFar({ machine: devbox, credential, socket: SOCKET, served: farServed(procedures, [], noFrames, nobodyClaims) }, world, report, life.signal)
    if (serving.kind !== "serving") throw new Error("not serving")
    const dialed = await sockets.dial(SOCKET)
    if (dialed.kind !== "dialed") throw new Error(dialed.why)
    await dialed.wire.write(encoder.encode(`control\n${credential.line()}\n`))
    const reader = dialed.wire.incoming.getReader()
    const asked = serving.link.request({ kind: "tend" }, "tendies.told", { tendy: "t-near" }, null)
    const call = JSON.parse(decoder.decode((await reader.read()).value)) as { readonly kind: string; readonly id: string; readonly procedure: string; readonly input: Json; readonly by: Json }
    expect(call).toEqual({ kind: "call", id: call.id, procedure: "tendies.told", input: { tendy: "t-near" }, by: { kind: "tend" } })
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

describe("a daemon still starting", () => {
  test("refuses every call over its link in words, its own procedures and its socket's, and runs none; once started it answers them", async () => {
    heard.length = 0
    ran.length = 0
    let started = false
    const served = onceStarted(farServed(procedures, socket, noFrames, nobodyClaims), () => started)
    const signal = new AbortController().signal
    const early = [await served.call({ kind: "person" }, "tendies.list", null, signal, home), await served.call({ kind: "person" }, "tendies.state", { tendy: "t-ash" }, signal, home)]
    const ranEarly = [heard.length, ran.length]
    started = true
    const later = await served.call({ kind: "person" }, "tendies.state", { tendy: "t-ash" }, signal, home)
    expect([early, ranEarly]).toEqual([[
      { kind: "failed", why: "tendies.list did not run: this machine's daemon has not finished starting, so it answers nothing over its link yet" },
      { kind: "failed", why: "tendies.state did not run: this machine's daemon has not finished starting, so it answers nothing over its link yet" },
    ], [0, 0]])
    expect(later).toEqual({ kind: "answered", value: { kind: "read", answer: { kind: "idle" } } })
  })
})
