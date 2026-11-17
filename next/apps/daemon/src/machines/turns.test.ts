import { afterEach, describe, expect, test } from "bun:test"

import { TendyId, type Hand, type Json, type Refusal } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { fakeTurnEvents, type FakeTurnEvents } from "../../../../packages/programs/src/fake"
import type { TurnEvents } from "../../../../packages/programs/src/index"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import { farServed, type Procedure } from "./far"
import type { Host } from "./forward"
import { homeTurns, spokenHere, TURNS_STOP, turnsOverLink, type HomeTurns } from "./turns"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const OTHER = TendyId.spelled("t-other")
const GONE = TendyId.spelled("t-gone")
const PERSON: Hand = { kind: "person" }
const TEND: Hand = { kind: "tend" }
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

type Heard = { readonly tendy: TendyId; readonly kind: string }

const hearing = (turns: Pick<TurnEvents, "subscribe">, signal: AbortSignal): Heard[] => {
  const heard: Heard[] = []
  const loop = async (): Promise<void> => {
    for await (const { tendy, event } of turns.subscribe(signal)) heard.push({ tendy, kind: event.kind })
  }
  void loop()
  return heard
}

type Stopped = { readonly tendy: TendyId; readonly by: Hand }

type FarSide = { readonly own: FakeTurnEvents; readonly stops: Stopped[]; readonly serve: (own: Pick<TurnEvents, "stop">) => Readonly<Record<string, Procedure>> }

type Bench = {
  readonly turns: HomeTurns
  readonly own: FakeTurnEvents
  readonly far: FarSide
  readonly heardBy: Hand[]
  readonly reached: MachineId[]
  readonly pipe: ReturnType<typeof fakePipe>
  readonly near: Link
  readonly life: AbortController
}

const stopsOf = (own: FakeTurnEvents, stops: Stopped[], answer: Refusal | null): Pick<TurnEvents, "stop"> => ({
  stop: async (tendy, by) => {
    stops.push({ tendy, by })
    await own.stop(tendy, by)
    return answer
  },
})

type Setup = { readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly serve: (own: Pick<TurnEvents, "stop">) => Readonly<Record<string, Procedure>>; readonly answer: Refusal | null }

const AS_IS: Setup = { before: () => {}, serve: turnsOverLink, answer: null }

const bench = (setup: Setup): Bench => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(13n) })
  const pipe = fakePipe()
  setup.before(pipe)
  const life = new AbortController()
  const far: FarSide = { own: fakeTurnEvents(), stops: [], serve: setup.serve }
  const heardBy: Hand[] = []
  const reached: MachineId[] = []
  const procedures = setup.serve(stopsOf(far.own, far.stops, setup.answer))
  const witnessed = Object.fromEntries(Object.entries(procedures).map(([name, procedure]) => [name, (by: Hand, input: Json, signal: AbortSignal) => {
    heardBy.push(by)
    return procedure(by, input, signal)
  }]))
  void serveLink(pipe.serve(devbox), home, credential, farServed(witnessed, [], async function* () {}), { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const own = fakeTurnEvents()
  const turns = homeTurns({
    own,
    host: (tendy) => hosts[tendy] ?? { kind: "here" },
    link: (machine) => {
      reached.push(machine)
      return machine === devbox ? near : null
    },
    clock,
    signal: life.signal,
  })
  return { turns, own, far, heardBy, reached, pipe, near, life }
}

describe("Home hears the person speak to a Tendy on another machine by the count each of its calls carries", () => {
  test("a count that differs from the last one tells one person-said for that Tendy, heard by the time it is told; the same count again tells none", async () => {
    const b = bench(AS_IS)
    const heard = hearing(b.turns, b.life.signal)
    await b.turns.spoken(FAR, 1)
    const once = [...heard]
    await b.turns.spoken(FAR, 1)
    await b.turns.spoken(FAR, 3)
    expect([once, heard]).toEqual([[{ tendy: FAR, kind: "person-said" }], [{ tendy: FAR, kind: "person-said" }, { tendy: FAR, kind: "person-said" }]])
    b.life.abort()
  })

  test("a told person-said is answered only once its hearer has taken it and asked for the next event", async () => {
    const b = bench(AS_IS)
    await settle()
    const hearer = b.turns.subscribe(b.life.signal)[Symbol.asyncIterator]()
    const told = b.turns.spoken(FAR, 1)
    const got = await hearer.next()
    await b.turns.stop(FAR, TEND)
    const before = Bun.peek.status(told)
    const after = hearer.next()
    await told
    expect([got.value, before]).toEqual([{ tendy: FAR, event: { kind: "person-said" } }, "pending"])
    b.life.abort()
    await after
  })

  test("the first count Home sees for a Tendy tells one person-said, even when it is nought, and each Tendy is counted apart", async () => {
    const b = bench(AS_IS)
    const heard = hearing(b.turns, b.life.signal)
    await b.turns.spoken(FAR, 0)
    await b.turns.spoken(OTHER, 2)
    await b.turns.spoken(FAR, 0)
    expect(heard).toEqual([{ tendy: FAR, kind: "person-said" }, { tendy: OTHER, kind: "person-said" }])
    b.life.abort()
  })

  test("Home's own conversations are heard among them, and the told person-said reaches every hearer before it is answered", async () => {
    const b = bench(AS_IS)
    const first = hearing(b.turns, b.life.signal)
    const second = hearing(b.turns, b.life.signal)
    b.own.send(NEAR, { kind: "started" })
    await b.turns.spoken(FAR, 1)
    const told = [first.filter((one) => one.tendy === FAR), second.filter((one) => one.tendy === FAR)]
    await settle()
    expect(told).toEqual([[{ tendy: FAR, kind: "person-said" }], [{ tendy: FAR, kind: "person-said" }]])
    expect([first, second].map((one) => [...one].sort((x, y) => x.tendy.localeCompare(y.tendy)))).toEqual([
      [{ tendy: FAR, kind: "person-said" }, { tendy: NEAR, kind: "started" }],
      [{ tendy: FAR, kind: "person-said" }, { tendy: NEAR, kind: "started" }],
    ])
    b.life.abort()
  })

  test("a hearer that stops hearing, or was never heard from, holds no count back", async () => {
    const b = bench(AS_IS)
    const gone = new AbortController()
    b.turns.subscribe(gone.signal)
    const broke = async (): Promise<void> => {
      for await (const _ of b.turns.subscribe(b.life.signal)) break
    }
    const breaking = broke()
    const told = b.turns.spoken(FAR, 1)
    gone.abort()
    await told
    await breaking
    await b.turns.spoken(FAR, 2)
    b.life.abort()
  })
})

describe("the linked side counts the person speaking in its own conversations", () => {
  test("each person-said of a Tendy's conversation counts once for that Tendy, and nothing else counts", async () => {
    const own = fakeTurnEvents()
    const life = new AbortController()
    const spoken = spokenHere(own, report, life.signal)
    own.send(FAR, { kind: "person-said" })
    own.send(FAR, { kind: "started" })
    own.send(FAR, { kind: "person-said" })
    own.send(OTHER, { kind: "person-said" })
    await settle()
    expect([spoken(FAR), spoken(OTHER), spoken(NEAR)]).toEqual([2, 1, 0])
    life.abort()
  })
})

describe("Home stops the turn of a Tendy here or away", () => {
  test("a Tendy here is stopped in Home's own conversations and never touches a link", async () => {
    const b = bench(AS_IS)
    const heard = hearing(b.own, b.life.signal)
    expect(await b.turns.stop(NEAR, TEND)).toBeNull()
    await settle()
    expect([heard, b.reached, b.heardBy, b.far.stops]).toEqual([[{ tendy: NEAR, kind: "stopped" }], [], [], []])
    b.life.abort()
  })

  test("a Tendy on devbox is stopped there with the hand that stopped it, over the link", async () => {
    const b = bench(AS_IS)
    await settle()
    const asTend = await b.turns.stop(FAR, TEND)
    const asPerson = await b.turns.stop(FAR, PERSON)
    expect([asTend, asPerson, b.far.stops, b.heardBy]).toEqual([null, null, [{ tendy: FAR, by: TEND }, { tendy: FAR, by: PERSON }], [{ kind: "machine", machine: home }, { kind: "person" }]])
    b.life.abort()
  })

  test("devbox's own refusal to stop arrives as devbox answered it", async () => {
    const refusing: Refusal = { kind: { kind: "gone" }, why: "Plum has no conversation here" }
    const b = bench({ ...AS_IS, answer: refusing })
    await settle()
    expect(await b.turns.stop(FAR, TEND)).toEqual(refusing)
    b.life.abort()
  })

  test("a turns.stop devbox cannot read is refused naming the procedure", async () => {
    const served = farServed(turnsOverLink(fakeTurnEvents()), [], async function* () {})
    const answer = await served.call({ kind: "machine", machine: home }, TURNS_STOP, { tendy: FAR }, new AbortController().signal, home)
    expect(answer.kind === "failed" ? answer.why.startsWith("turns.stop was sent something it does not read: ") : answer).toBe(true)
  })
})

describe("a stop that does not reach the Tendy", () => {
  test("a Tendy that ended on devbox is refused gone by its name, and nothing is sent", async () => {
    const b = bench(AS_IS)
    expect([await b.turns.stop(GONE, TEND), b.reached]).toEqual([{ kind: { kind: "gone" }, why: "builder 4 has ended on devbox" }, []])
    b.life.abort()
  })

  test("a link that is down answers the machine refusal, naming devbox and the procedure", async () => {
    const b = bench(AS_IS)
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    expect(await b.turns.stop(FAR, TEND)).toEqual({ kind: { kind: "machine", fault: { id: devbox, procedure: TURNS_STOP, reason: { kind: "unreachable" }, waited: 0 } }, why: "the link to devbox is down, so turns.stop got no answer" })
    expect(b.far.stops).toEqual([])
    b.life.abort()
  })

  test("a machine signed out answers so, and says to sign in again", async () => {
    const b = bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    await settle()
    expect((await b.turns.stop(FAR, TEND))?.why).toBe("devbox is signed out, so turns.stop did not reach it; sign in to devbox again")
    b.life.abort()
  })

  test("Home has no link to the machine: the machine refusal, and nothing is sent", async () => {
    const turns = homeTurns({ own: fakeTurnEvents(), host: () => ({ kind: "away", machine: "studio" as MachineId }), link: () => null, clock: manualClock(FAKE_START), signal: new AbortController().signal })
    expect((await turns.stop(FAR, TEND))?.why).toBe("the link to studio is down, so turns.stop got no answer")
  })

  test("an answer Home cannot read is refused in words naming devbox and the procedure", async () => {
    const b = bench({ ...AS_IS, serve: () => ({ [TURNS_STOP]: async () => ({ kind: "answered", value: { stopped: "maybe" } }) }) })
    await settle()
    const answer = await b.turns.stop(FAR, TEND)
    expect([answer?.kind.kind, answer?.why.startsWith("devbox answered turns.stop with something Home does not read: ")]).toEqual(["invalid", true])
    b.life.abort()
  })
})
