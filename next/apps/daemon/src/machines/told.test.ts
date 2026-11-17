import { afterEach, describe, expect, test } from "bun:test"

import { TendyId, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import type { Said, Telling, Words } from "../../../../packages/tend/src/ports"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import { farServed, type Procedure } from "./far"
import type { Host } from "./forward"
import { TENDIES_TOLD, toldCalls, toldOverLink } from "./told"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const STRAY = TendyId.spelled("t-stray")
const FAR_ROOT = TendyId.spelled("t-far-root")
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const FAR_TOLD: Telling = {
  kind: "told",
  told: {
    brief: "Stock the shelf on devbox.\nJam first, then pickles.",
    said: [
      { line: "start with the jam", answered: "On it: jam first.", at: "2026-11-16T09:00:00.000Z" },
      { line: "and «the pickles» — after", answered: null, at: "2026-11-16T09:05:00.000Z" },
    ],
  },
}

const NEAR_TOLD: Telling = { kind: "told", told: { brief: null, said: [] } }

const rosterWords = (own: TendyId, telling: Telling): Words => ({
  told: async (tendy) => (tendy === own ? telling : { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: `no Tendy ${tendy} is on the roster` } }),
})

type Served = Readonly<Record<string, Procedure>>

type Setup = { readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly serve: (words: Words) => Served; readonly far: Telling }

const AS_IS: Setup = { before: () => {}, serve: (words) => toldOverLink(words, { machine: devbox, hosts: (tendy) => tendy === FAR || tendy === FAR_ROOT, root: FAR_ROOT }), far: FAR_TOLD }

type Bench = {
  readonly calls: Words
  readonly heard: Hand[]
  readonly reached: MachineId[]
  readonly asked: TendyId[]
  readonly pipe: ReturnType<typeof fakePipe>
  readonly near: Link
  readonly life: AbortController
}

const bench = (setup: Setup): Bench => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  setup.before(pipe)
  const life = new AbortController()
  const heard: Hand[] = []
  const reached: MachineId[] = []
  const asked: TendyId[] = []
  const procedures = setup.serve(rosterWords(FAR, setup.far))
  const heardBy = Object.fromEntries(Object.entries(procedures).map(([name, procedure]) => [name, (by: Hand, input: Json, signal: AbortSignal) => {
    heard.push(by)
    return procedure(by, input, signal)
  }]))
  void serveLink(pipe.serve(devbox), home, credential, farServed(heardBy, [], async function* () {}), { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [STRAY]: { kind: "away", machine: devbox }, [FAR_ROOT]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const here: Words = {
    told: async (tendy) => {
      asked.push(tendy)
      return rosterWords(NEAR, NEAR_TOLD).told(tendy)
    },
  }
  const calls = toldCalls({
    host: (tendy) => hosts[tendy] ?? { kind: "here" },
    here,
    link: (machine) => {
      reached.push(machine)
      return machine === devbox ? near : null
    },
    clock,
    signal: life.signal,
  })
  return { calls, heard, reached, asked, pipe, near, life }
}

const whyOf = (telling: Telling): string => (telling.kind === "refused" ? telling.refusal.why : "")

describe("what a Tendy on another machine was told is read on that machine", () => {
  test("the brief and the person's lines of a Tendy on devbox arrive as devbox read them", async () => {
    const b = bench(AS_IS)
    await settle()
    const telling = await b.calls.told(FAR)
    expect([telling, b.asked]).toEqual([FAR_TOLD, []])
    b.life.abort()
  })

  test("devbox answers only about a Tendy it hosts, and never about its own root, in the peer rule's words", async () => {
    const b = bench(AS_IS)
    await settle()
    const tellings = [await b.calls.told(STRAY), await b.calls.told(FAR_ROOT)]
    expect(tellings).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: "devbox hosts no Tendy t-stray, so it answers no tendies.told about it from a peer: a peer forwards only what is about a Tendy this machine hosts" } },
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: "devbox answers no tendies.told about its own root from a peer: what is this machine's own is asked on this machine" } },
    ])
    b.life.abort()
  })

  test("the read reaches devbox in the reading machine's own hand, never the person's", async () => {
    const b = bench(AS_IS)
    await settle()
    await b.calls.told(FAR)
    expect(b.heard).toEqual([{ kind: "machine", machine: home }])
    b.life.abort()
  })

  test("an input devbox does not read is refused naming the procedure", async () => {
    const served = farServed(AS_IS.serve(rosterWords(FAR, FAR_TOLD)), [], async function* () {})
    const answer = await served.call({ kind: "machine", machine: home }, TENDIES_TOLD, { tendy: FAR, also: true }, new AbortController().signal, home)
    expect(answer.kind === "failed" ? answer.why.startsWith("tendies.told was sent something it does not read: ") : answer).toBe(true)
  })
})

describe("a Tendy here and a Tendy that ended", () => {
  test("a Tendy here is read from this machine's own roster and never touches a link", async () => {
    const b = bench(AS_IS)
    await settle()
    const telling = await b.calls.told(NEAR)
    expect([telling, b.asked, b.reached, b.heard]).toEqual([NEAR_TOLD, [NEAR], [], []])
    b.life.abort()
  })

  test("a Tendy that ended on devbox is refused gone by its name without asking devbox", async () => {
    const b = bench(AS_IS)
    const telling = await b.calls.told(GONE)
    expect([telling, b.reached]).toEqual([{ kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } }, []])
    b.life.abort()
  })
})

describe("a link that does not carry the read", () => {
  test("a link that is down answers the machine refusal, naming devbox and the procedure", async () => {
    const b = bench(AS_IS)
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    expect(await b.calls.told(FAR)).toEqual({ kind: "refused", refusal: { kind: { kind: "machine", fault: { id: devbox, procedure: TENDIES_TOLD, reason: { kind: "unreachable" }, waited: 0 } }, why: "the link to devbox is down, so tendies.told got no answer" } })
    b.life.abort()
  })

  test("a machine signed out answers so, and says to sign in again", async () => {
    const b = bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    await settle()
    expect(whyOf(await b.calls.told(FAR))).toBe("devbox is signed out, so tendies.told did not reach it; sign in to devbox again")
    b.life.abort()
  })

  test("no link to the machine: the machine refusal, and nothing is sent", async () => {
    const calls = toldCalls({ host: () => ({ kind: "away", machine: "studio" as MachineId }), here: rosterWords(NEAR, NEAR_TOLD), link: () => null, clock: manualClock(FAKE_START), signal: new AbortController().signal })
    expect(whyOf(await calls.told(FAR))).toBe("the link to studio is down, so tendies.told got no answer")
  })

  test("an answer this machine cannot read is refused in words naming devbox and the procedure", async () => {
    const b = bench({ ...AS_IS, serve: () => ({ [TENDIES_TOLD]: async () => ({ kind: "answered", value: { kind: "told", told: { brief: "jam", said: "all of it" } } }) }) })
    await settle()
    const telling = await b.calls.told(FAR)
    expect([telling.kind === "refused" ? telling.refusal.kind.kind : telling.kind, whyOf(telling).startsWith("devbox answered tendies.told with something this machine does not read: ")]).toEqual(["invalid", true])
    b.life.abort()
  })
})

describe("how much crosses", () => {
  test("a conversation of eight thousand lines, about sixteen megabytes, crosses whole in one answer and the link stays up", async () => {
    const said: Said[] = Array.from({ length: 8_000 }, (_, n) => ({ line: `line ${n} ${"j".repeat(1_000)}`, answered: `answer ${n} ${"p".repeat(1_000)}`, at: "2026-11-16T09:00:00.000Z" }))
    const long: Telling = { kind: "told", told: { brief: "a long day on devbox", said } }
    const b = bench({ ...AS_IS, far: long })
    await settle()
    const telling = await b.calls.told(FAR)
    const after = await b.calls.told(FAR)
    expect([telling.kind === "told" ? telling.told.said.length : telling.kind, telling, after.kind, b.near.state().kind]).toEqual([8_000, long, "told", "connected"])
    b.life.abort()
  })
})
