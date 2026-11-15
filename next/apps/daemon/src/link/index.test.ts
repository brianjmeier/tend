import { afterEach, describe, expect, test } from "bun:test"

import type { Hand } from "../../../../packages/protocol/src/answer"
import type { Json } from "../../../../packages/protocol/src/decode"
import { TendyId } from "../../../../packages/protocol/src/ids"
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake"
import type { Lane, Pipe } from "../../../../packages/pipe/src/index"
import { FAKE_START, manualClock, seededRandom, seqIds, type ManualClock } from "../../../../packages/world/src/fake"
import { parseMachineId, type MachineId } from "../../../../packages/world/src/index"
import {
  AWAY_AFTER_MS,
  BULK_AT,
  PING_LIMIT_MS,
  PING_WAIT_MS,
  PROOF_LINE_MAX,
  PROVE_WAIT_MS,
  REDIAL_MS,
  handedLinkCredential,
  link,
  mintLinkCredential,
  serveLink,
  type Away,
  type Forwarded,
  type Frame,
  type Link,
  type LinkCredential,
  type LinkState,
  type Served,
} from "./index"

const devbox = parseMachineId("devbox") as MachineId
const vm = parseMachineId("vm") as MachineId
const laptop = parseMachineId("laptop") as MachineId
const person: Hand = { kind: "person" }
const tendy: Hand = { kind: "tendy", tendy: TendyId.spelled("t-ash") }
const encoder = new TextEncoder()
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  let gone = 0
  while (gone < ms) {
    const step = Math.min(1_000, ms - gone)
    clock.advance(step)
    gone += step
    await settle()
  }
}

type Counted = Pipe & { opens(lane: Lane): number }

const counted = (pipe: Pipe): Counted => {
  const opened: Lane[] = []
  return {
    open: (machine, lane, signal) => {
      opened.push(lane)
      return pipe.open(machine, lane, signal)
    },
    run: (machine, script, signal) => pipe.run(machine, script, signal),
    opens: (lane) => opened.filter((each) => each === lane).length,
  }
}

type Heard = { readonly by: Hand; readonly procedure: string; readonly input: Json }

type Far = {
  readonly served: Served
  readonly heard: Heard[]
  readonly aborted: string[]
  release(procedure: string, value: Json): void
  show(frame: Frame): void
}

const far = (): Far => {
  const heard: Heard[] = []
  const aborted: string[] = []
  const held = new Map<string, (value: Json) => void>()
  const log: Frame[] = []
  const wakers = new Set<() => void>()
  const served: Served = {
    call: async (by, procedure, input, signal) => {
      heard.push({ by, procedure, input })
      signal.addEventListener("abort", () => aborted.push(procedure), { once: true })
      if (procedure === "fail") return { kind: "failed", why: "the worktree is held by t-birch" }
      if (procedure === "echo") return { kind: "answered", value: input }
      const value = await new Promise<Json>((resolve) => held.set(procedure, resolve))
      return { kind: "answered", value }
    },
    frames: async function* (from, signal) {
      let at = from
      while (!signal.aborted) {
        const next = log.find((frame) => frame.revision > at)
        if (next === undefined) {
          await new Promise<void>((resolve) => {
            wakers.add(resolve)
            signal.addEventListener("abort", () => resolve(), { once: true })
          })
        }
        if (next !== undefined) {
          at = next.revision
          yield next
        }
      }
    },
  }
  return {
    served,
    heard,
    aborted,
    release: (procedure, value) => {
      held.get(procedure)?.(value)
      held.delete(procedure)
    },
    show: (frame) => {
      log.push(frame)
      for (const wake of [...wakers]) wake()
      wakers.clear()
    },
  }
}

type Bench = {
  readonly clock: ManualClock
  readonly fake: FakePipe
  readonly pipe: Counted
  readonly credential: LinkCredential
  readonly far: Far
  readonly near: Link
  readonly states: LinkState[]
  readonly life: AbortController
  readonly served: Promise<void>
}

const bench = async (setUp: (fake: FakePipe) => void): Promise<Bench> => {
  const clock = manualClock(FAKE_START)
  const fake = fakePipe()
  const pipe = counted(fake)
  const credential = mintLinkCredential({ random: seededRandom(7n) })
  const farEnd = far()
  const life = new AbortController()
  const served = serveLink(fake.serve(devbox), laptop, credential, farEnd.served, { clock }, report, life.signal)
  setUp(fake)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const states: LinkState[] = []
  near.watch((state) => states.push(state), life.signal)
  await settle()
  return { clock, fake, pipe, credential, far: farEnd, near, states, life, served }
}

const up = (): Promise<Bench> => bench(() => undefined)

const settled = async <T>(promise: Promise<T>): Promise<{ readonly kind: "settled"; readonly value: T } | { readonly kind: "waiting" } | { readonly kind: "rejected" }> => {
  let found: { readonly kind: "settled"; readonly value: T } | { readonly kind: "waiting" } | { readonly kind: "rejected" } = { kind: "waiting" }
  promise.then(
    (value) => { found = { kind: "settled", value } },
    () => { found = { kind: "rejected" } },
  )
  await settle()
  return found
}

const answered = (value: Json): Forwarded => ({ kind: "answered", value })

const letsGoAtOnce = (fake: FakePipe): void => {
  void (async () => {
    const reader = fake.serve(devbox).getReader()
    let next = await reader.read()
    while (!next.done) {
      await next.value.channel.outgoing.close()
      next = await reader.read()
    }
  })()
}

const takesAndSaysNothing = (fake: FakePipe): void => {
  void (async () => {
    const reader = fake.serve(devbox).getReader()
    let next = await reader.read()
    while (!next.done) next = await reader.read()
  })()
}

describe("liveness comes from bytes and pings, never from a slow request", () => {
  test("a request that takes ten minutes on a link that keeps answering pings leaves the link connected", async () => {
    const { clock, near, far: farEnd, pipe, states } = await up()
    expect(near.state().kind).toBe("connected")
    const asked = near.request(tendy, "slow", "build it", null)
    await pass(clock, 10 * 60_000)
    expect(near.state().kind).toBe("connected")
    expect(states.map((state) => state.kind)).toEqual(["connected"])
    expect(pipe.opens("control")).toBe(1)
    farEnd.release("slow", "built")
    expect(await asked).toEqual(answered("built"))
  })

  test("a link whose far end goes silent is down within the ping limit, every waiting request answered a fault naming the machine and the procedure", async () => {
    const { clock, fake, near } = await up()
    const first = near.request(tendy, "slow", null, null)
    const second = near.request(person, "other", null, null)
    await settle()
    fake.stall(devbox)
    await pass(clock, PING_LIMIT_MS - 1_000)
    expect(near.state().kind).toBe("connected")
    await pass(clock, 1_000)
    const state = near.state()
    expect(state.kind).toBe("down")
    if (state.kind === "down") expect(state.why).toContain("devbox went silent")
    for (const [asked, procedure] of [[first, "slow"], [second, "other"]] as const) {
      const answer = await asked
      expect(answer.kind).toBe("fault")
      if (answer.kind === "fault") {
        expect(answer.fault.machine).toBe(devbox)
        expect(answer.fault.procedure).toBe(procedure)
      }
    }
  })

  test("eight requests their callers drop leave the link connected and dial nothing more", async () => {
    const { clock, near, pipe } = await up()
    const callers = [...Array(8).keys()].map(() => new AbortController())
    const asked = callers.map((caller) => near.request(tendy, "slow", null, caller.signal).catch(() => "dropped"))
    await settle()
    for (const caller of callers) caller.abort()
    expect(await Promise.all(asked)).toEqual(Array(8).fill("dropped"))
    await pass(clock, 5 * 60_000)
    expect(near.state().kind).toBe("connected")
    expect(pipe.opens("control")).toBe(1)
  })

  test("a link gone silent redials once on its schedule, not before", async () => {
    const { clock, fake, near, pipe } = await up()
    fake.stall(devbox)
    await pass(clock, PING_LIMIT_MS)
    expect(near.state().kind).toBe("down")
    expect(pipe.opens("control")).toBe(1)
    await pass(clock, REDIAL_MS[0] ?? 0)
    expect(pipe.opens("control")).toBe(2)
  })
})

describe("a lane let go of before it says anything is a dial that failed", () => {
  test("the link is down and redials at 1, 2, 4, 8, 16 and then every 30 s", async () => {
    const { clock, near, pipe, states } = await bench(letsGoAtOnce)
    const state = near.state()
    expect(state.kind).toBe("down")
    if (state.kind === "down") {
      expect(state.why).toContain("nothing is serving there")
      expect(Date.parse(state.retryAt) - clock.now()).toBe(1_000)
    }
    const opens = [pipe.opens("control")]
    for (const wait of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      await pass(clock, wait - 1_000)
      expect(pipe.opens("control")).toBe(opens.length)
      await pass(clock, 1_000)
      opens.push(pipe.opens("control"))
    }
    expect(opens).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(states.some((each) => each.kind === "connected")).toBe(false)
  })

  test("a machine that takes the lane and whose daemon never answers is never read as reached", async () => {
    const { clock, near, states } = await bench(takesAndSaysNothing)
    expect(near.state().kind).toBe("dialing")
    await pass(clock, PING_WAIT_MS)
    const state = near.state()
    expect(state.kind).toBe("down")
    if (state.kind === "down") expect(state.why).toContain("did not answer")
    await pass(clock, 5 * 60_000)
    expect(states.some((each) => each.kind === "connected")).toBe(false)
  })

  test("the person's redial dials at once, past the wait the redials have grown to", async () => {
    const { clock, near, pipe } = await bench(letsGoAtOnce)
    await pass(clock, 31_000)
    const before = pipe.opens("control")
    near.redial()
    await settle()
    expect(pipe.opens("control")).toBe(before + 1)
  })

  test("the person's redial probes a link that is up: a far end gone silent reads down a ping's wait later", async () => {
    const { clock, fake, near } = await up()
    fake.stall(devbox)
    near.redial()
    await pass(clock, PING_WAIT_MS)
    expect(near.state().kind).toBe("down")
  })
})

describe("a request carries an id", () => {
  test("sent again after a reconnect under the same id it is answered once and run once at the far end", async () => {
    const { fake, near, far: farEnd, pipe } = await up()
    const asked = near.request(tendy, "slow", "once", null)
    await settle()
    fake.cut(devbox)
    await settle()
    expect(pipe.opens("control")).toBe(2)
    expect(near.state().kind).toBe("connected")
    farEnd.release("slow", "ran")
    expect(await asked).toEqual(answered("ran"))
    expect(farEnd.heard.map((each) => each.procedure)).toEqual(["slow"])
  })

  test("a call the far end finished while its answer was lost is answered from what it kept, not run again", async () => {
    const { fake, near, far: farEnd } = await up()
    const asked = near.request(tendy, "slow", null, null)
    await settle()
    fake.stall(devbox)
    farEnd.release("slow", "kept")
    await settle()
    fake.cut(devbox)
    await settle()
    fake.flow(devbox)
    await settle()
    expect(await asked).toEqual(answered("kept"))
    expect(farEnd.heard).toHaveLength(1)
  })

  test("ids count per authenticated link: the same id on two links runs on each", async () => {
    const clock = manualClock(FAKE_START)
    const fake = fakePipe()
    const credential = mintLinkCredential({ random: seededRandom(3n) })
    const farEnd = far()
    const life = new AbortController()
    void serveLink(fake.serve(devbox), laptop, credential, farEnd.served, { clock }, report, life.signal)
    void serveLink(fake.serve(vm), laptop, credential, farEnd.served, { clock }, report, life.signal)
    const toDevbox = link(devbox, fake, credential, { clock, ids: seqIds() }, report, life.signal)
    const toVm = link(vm, fake, credential, { clock, ids: seqIds() }, report, life.signal)
    await settle()
    expect(await toDevbox.request(tendy, "echo", 1, null)).toEqual(answered(1))
    expect(await toVm.request(tendy, "echo", 2, null)).toEqual(answered(2))
    expect(farEnd.heard.map((each) => each.input)).toEqual([1, 2])
    life.abort()
  })
})

describe("a request its caller drops", () => {
  test("sends a cancel for its id: the far end's call sees its signal abort, and the link stays up", async () => {
    const { clock, near, far: farEnd } = await up()
    const caller = new AbortController()
    const asked = near.request(tendy, "slow", null, caller.signal)
    await settle()
    caller.abort()
    expect(await settled(asked)).toEqual({ kind: "rejected" })
    await settle()
    expect(farEnd.aborted).toEqual(["slow"])
    await pass(clock, 2 * PING_LIMIT_MS)
    expect(near.state().kind).toBe("connected")
    expect(await near.request(tendy, "echo", "still", null)).toEqual(answered("still"))
  })
})

describe("the credential", () => {
  test("a lane that cannot prove it is dropped before any call is read", async () => {
    const { fake, far: farEnd } = await up()
    const opened = await fake.open(devbox, "control", null)
    if (opened.kind !== "opened") throw new Error("no lane")
    const call = JSON.stringify({ kind: "call", id: "x-1", procedure: "echo", input: null, person: true })
    await opened.channel.outgoing.send(encoder.encode(`not-the-credential\n${call}\n`))
    const reader = opened.channel.incoming.getReader()
    expect((await settled(reader.read())).kind).toBe("settled")
    expect(farEnd.heard).toHaveLength(0)
  })

  test("a lane that sends more than a credential's length with no line end is dropped at once, long before the proving wait is out", async () => {
    const { fake } = await up()
    const opened = await fake.open(devbox, "control", null)
    if (opened.kind !== "opened") throw new Error("no lane")
    const reader = opened.channel.incoming.getReader()
    const read = reader.read()
    await opened.channel.outgoing.send(encoder.encode("x".repeat(PROOF_LINE_MAX)))
    await settle()
    expect((await settled(read)).kind).toBe("waiting")
    await opened.channel.outgoing.send(encoder.encode("x"))
    await settle()
    expect(await read).toEqual({ done: true, value: undefined })
  })

  test("a lane that says nothing is dropped once the proving wait is out", async () => {
    const { clock, fake } = await up()
    const opened = await fake.open(devbox, "control", null)
    if (opened.kind !== "opened") throw new Error("no lane")
    const reader = opened.channel.incoming.getReader()
    const read = reader.read()
    await settle()
    await pass(clock, PROVE_WAIT_MS - 1_000)
    expect((await settled(read)).kind).toBe("waiting")
    await pass(clock, 1_000)
    expect(await read).toEqual({ done: true, value: undefined })
  })

  test("a link holding another credential never reads connected", async () => {
    const clock = manualClock(FAKE_START)
    const fake = fakePipe()
    const life = new AbortController()
    void serveLink(fake.serve(devbox), laptop, mintLinkCredential({ random: seededRandom(1n) }), far().served, { clock }, report, life.signal)
    const near = link(devbox, fake, mintLinkCredential({ random: seededRandom(2n) }), { clock, ids: seqIds() }, report, life.signal)
    await settle()
    expect(near.state().kind).toBe("down")
    life.abort()
  })

  test("it proves only its own line, and never shows that line when written out", () => {
    const credential = mintLinkCredential({ random: seededRandom(9n) })
    const line = credential.line()
    expect(line).toMatch(/^[0-9a-f]{64}$/)
    expect(credential.proves(encoder.encode(line))).toBe(true)
    expect(credential.proves(encoder.encode(line.slice(0, 63)))).toBe(false)
    expect(credential.proves(encoder.encode(`${line}0`))).toBe(false)
    expect(credential.proves(encoder.encode(`${line.slice(0, 63)}${line.endsWith("0") ? "1" : "0"}`))).toBe(false)
    expect(JSON.stringify(credential)).not.toContain(line)
    expect(mintLinkCredential({ random: seededRandom(10n) }).line()).not.toBe(line)
  })

  test("a credential handed on a line proves what the one minted for it proves, and a line that is not one is refused", () => {
    const minted = mintLinkCredential({ random: seededRandom(11n) })
    const handed = handedLinkCredential(minted.line())
    if (handed === null) throw new Error("the minted line was refused")
    expect(handed.line()).toBe(minted.line())
    expect(handed.proves(encoder.encode(minted.line()))).toBe(true)
    expect(handed.proves(encoder.encode(mintLinkCredential({ random: seededRandom(12n) }).line()))).toBe(false)
    expect(JSON.stringify(handed)).not.toContain(minted.line())
    expect([handedLinkCredential(""), handedLinkCredential(minted.line().slice(1)), handedLinkCredential(`${minted.line()}\n`), handedLinkCredential(minted.line().toUpperCase().replace(/[0-9]/g, "A"))]).toEqual([null, null, null, null])
  })
})

describe("a forwarded call acts as the machine that sent it", () => {
  test("the far end hears the person only when the near end asked by the person's hand, else that machine's hand, never a hand the input names", async () => {
    const { near, far: farEnd } = await up()
    await near.request(person, "echo", null, null)
    await near.request(tendy, "echo", null, null)
    await near.request({ kind: "tend" }, "echo", { hand: { kind: "person" } }, null)
    expect(farEnd.heard.map((each) => each.by)).toEqual([person, { kind: "machine", machine: laptop }, { kind: "machine", machine: laptop }])
  })
})

describe("a large request", () => {
  test("travels on the bulk lane and never queues in front of the control lane's calls", async () => {
    const { near, far: farEnd, pipe } = await up()
    const large = near.request(tendy, "slow", "x".repeat(BULK_AT), null)
    await settle()
    expect(pipe.opens("bulk")).toBe(1)
    expect(await near.request(tendy, "echo", "small", null)).toEqual(answered("small"))
    expect((await settled(large)).kind).toBe("waiting")
    farEnd.release("slow", "large done")
    expect(await large).toEqual(answered("large done"))
  })

  test("a large request its caller drops is cancelled at the far end", async () => {
    const { near, far: farEnd } = await up()
    const caller = new AbortController()
    const large = near.request(tendy, "slow", "x".repeat(BULK_AT), caller.signal)
    await settle()
    caller.abort()
    expect(await settled(large)).toEqual({ kind: "rejected" })
    expect(farEnd.aborted).toEqual(["slow"])
  })
})

describe("a fault", () => {
  test("a far end's refusal crosses with machine, procedure and reason, and no wait", async () => {
    const { near } = await up()
    expect(await near.request(tendy, "fail", null, null)).toEqual({
      kind: "fault",
      fault: { machine: devbox, procedure: "fail", reason: "the worktree is held by t-birch", waitMs: null },
    })
  })

  test("a request to a link that is down is answered at once with why and the wait before the next try", async () => {
    const { clock, near } = await bench((fake) => fake.refuse(devbox, { kind: "refused", why: "the host key changed" }))
    await pass(clock, 500)
    expect(await near.request(tendy, "echo", null, null)).toEqual({
      kind: "fault",
      fault: { machine: devbox, procedure: "echo", reason: "devbox refused the connection: the host key changed", waitMs: 500 },
    })
  })
})

describe("the stream", () => {
  test("resumes from a revision after a drop: no frame is missed and none is repeated", async () => {
    const { fake, near, far: farEnd, pipe, life } = await up()
    const reading = near.frames(0, life.signal)[Symbol.asyncIterator]()
    const seen: number[] = []
    const take = async (count: number): Promise<void> => {
      for (let each = 0; each < count; each += 1) {
        const next = await reading.next()
        if (!next.done) seen.push(next.value.revision)
      }
    }
    for (const revision of [1, 2, 3]) farEnd.show({ revision, body: { revision } })
    await take(3)
    fake.cut(devbox)
    await settle()
    for (const revision of [4, 5, 6]) farEnd.show({ revision, body: { revision } })
    await take(3)
    expect(seen).toEqual([1, 2, 3, 4, 5, 6])
    expect(pipe.opens("streams")).toBe(2)
  })
})

describe("signed out", () => {
  test("a machine that answers signed out reads signed-out with the reason and is not redialed until someone says to try again", async () => {
    const { clock, fake, near, pipe } = await bench((at) => at.refuse(devbox, { kind: "signed-out" }))
    const state = near.state()
    expect(state.kind).toBe("signed-out")
    if (state.kind === "signed-out") expect(state.why).toContain("sign in to devbox again")
    await pass(clock, 60 * 60_000)
    expect(pipe.opens("control")).toBe(1)
    fake.admit(devbox)
    near.redial()
    await settle()
    expect(near.state().kind).toBe("connected")
  })
})

describe("out of reach", () => {
  test("unreachable says why", async () => {
    const clock = manualClock(FAKE_START)
    const near = link(devbox, fakePipe(), mintLinkCredential({ random: seededRandom(4n) }), { clock, ids: seqIds() }, report, new AbortController().signal)
    await settle()
    const state = near.state()
    expect(state.kind).toBe("down")
    if (state.kind === "down") expect(state.why).toBe("no connection to devbox could be opened")
  })

  test("a machine out of reach for ten minutes is reported once, with the cause", async () => {
    const { clock, near, life } = await bench(letsGoAtOnce)
    const reported: Away[] = []
    near.away((away) => reported.push(away), life.signal)
    await pass(clock, AWAY_AFTER_MS - 1_000)
    expect(reported).toHaveLength(0)
    await pass(clock, 1_000)
    expect(reported).toEqual([{ machine: devbox, since: new Date(FAKE_START).toISOString(), why: "devbox let the connection go before its daemon answered: nothing is serving there" }])
    await pass(clock, AWAY_AFTER_MS)
    expect(reported).toHaveLength(1)
  })
})

describe("stopping", () => {
  test("ends both ends with no timer left armed and every waiting request answered", async () => {
    const { clock, near, far: farEnd, life, served } = await up()
    const small = near.request(tendy, "slow", null, null)
    const reading = near.frames(0, new AbortController().signal)[Symbol.asyncIterator]()
    const frame = reading.next()
    await settle()
    life.abort()
    await settle()
    const answer = await small
    expect(answer.kind).toBe("fault")
    if (answer.kind === "fault") expect(answer.fault.reason).toBe("the link to devbox was stopped")
    expect((await frame).done).toBe(true)
    expect(farEnd.aborted).toEqual(["slow"])
    expect((await settled(served)).kind).toBe("settled")
    expect(clock.pending()).toEqual([])
  })

  test("a large request waiting when the link stops is answered too", async () => {
    const { near, life } = await up()
    const large = near.request(tendy, "slow", "x".repeat(BULK_AT), null)
    await settle()
    life.abort()
    const answer = await large
    expect(answer.kind).toBe("fault")
  })
})
