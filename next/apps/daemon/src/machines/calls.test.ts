import { afterEach, describe, expect, test } from "bun:test"

import { fakePipe } from "../../../../packages/pipe/src/fake"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { RoleId, TendyId, type Answer, type GateAnswer, type Json, type ProgramCall } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import { CallName } from "../../../../packages/tend/src/ids"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { farLink, mintLinkCredential, type Served } from "../link/index"
import { farServed } from "./far"
import type { Listed } from "../registry/index"
import { FAR_JUDGE, homeServes, toHome, type TendyCalls } from "./calls"
import { linksServing } from "./index"
import { homeTurns, spokenHere, type HomeTurns } from "./turns"

const devbox = "devbox" as MachineId
const vm = "vm" as MachineId
const home = "local" as MachineId
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const servesNothing: Served = { call: async () => ({ kind: "failed", why: "nothing" }), frames: async function* () {} }

const entry = (id: string, name: string, machine: MachineId): RosterEntry => ({ id: TendyId.spelled(id), name, role: RoleId.spelled("builder"), parent: null, machine, worktree: null, state: { kind: "idle" }, helping: null, result: null })

const GARDENER = entry("t-home", "Home Gardener", home)
const ON_DEVBOX = entry("t-far", "Plum", devbox)
const ON_VM = entry("t-vm", "Fig", vm)

const SHELF: readonly Listed[] = [{ call: CallName.spelled("shelf.put"), mcp: "shelf_put", says: "Puts an item on the shelf.", input: { type: "object" } }]

const COMMAND: ProgramCall = { tool: "Bash", input: { command: "ls" }, call: "command", subject: "ls", cwd: "/work" }

type Ran = { readonly as: TendyId; readonly what: string }

const homeRuns = (ran: Ran[], hold: Promise<void>): TendyCalls => ({
  call: async (tendy, call) => {
    ran.push({ as: tendy, what: call.call })
    await hold
    return done("ran", call.call)
  },
  judge: async (tendy, call) => {
    ran.push({ as: tendy, what: call.tool })
    return { kind: "allow" }
  },
  tools: async () => SHELF,
})

const STRAY = TendyId.spelled("t-stray")

const turnsAtHome = (life: AbortController): HomeTurns => homeTurns({ own: fakeTurnEvents(), host: () => ({ kind: "here" }), link: () => null, clock: manualClock(FAKE_START), signal: life.signal })

const bench = async (machine: MachineId) => {
  const clock = manualClock(FAKE_START)
  const pipe = fakePipe()
  const credential = mintLinkCredential({ random: seededRandom(21n) })
  const life = new AbortController()
  const ran: Ran[] = []
  const free = Promise.withResolvers<void>()
  free.resolve()
  const turns = turnsAtHome(life)
  const there = fakeTurnEvents()
  const links = linksServing(credential, farServed(homeServes(() => ({ entries: [GARDENER, ON_DEVBOX, ON_VM] }), homeRuns(ran, free.promise), (tendy) => (tendy === STRAY ? "Thistle" : null), turns.spoken), [], async function* () {}), { clock, ids: seqIds() }, report, life.signal)
  const linked = farLink(pipe.serve(machine), home, credential, servesNothing, { clock, ids: seqIds() }, report, life.signal).home
  const far = toHome(linked, spokenHere(there, report, life.signal))
  links.add(machine, pipe)
  await settle()
  return { clock, pipe, links, life, ran, far, turns, there, linked }
}

const call = { call: "shelf.put", input: { item: "jam" } }

describe("a Tendy's call passed from its machine to Home", () => {
  test("a Tendy Home's listing places on the calling machine is run at Home as that Tendy", async () => {
    const { far, ran, life } = await bench(devbox)
    expect(await far.call(ON_DEVBOX.id, call, life.signal)).toEqual(done("ran", "shelf.put"))
    expect(await far.judge(ON_DEVBOX.id, COMMAND, life.signal)).toEqual({ kind: "allow" })
    expect(await far.tools(ON_DEVBOX.id)).toEqual(SHELF)
    expect(ran).toEqual([{ as: ON_DEVBOX.id, what: "shelf.put" }, { as: ON_DEVBOX.id, what: "Bash" }])
    life.abort()
  })

  test("Home's own Tendy, another machine's Tendy and a Tendy Home does not know are each refused in words, by name, and nothing runs", async () => {
    const { far, ran, life } = await bench(devbox)
    const refusedWhy = async (tendy: TendyId): Promise<string> => {
      const answer = await far.call(tendy, call, life.signal)
      return answer.kind === "refused" ? answer.refusal.why : "ran"
    }
    expect(await refusedWhy(GARDENER.id)).toBe("Home Gardener is Home's own Tendy, so devbox makes no call as it")
    expect(await refusedWhy(ON_VM.id)).toBe("Fig runs on vm, so devbox makes no call as it")
    expect(await refusedWhy(TendyId.spelled("t-nobody"))).toBe("no Tendy t-nobody is on Home's roster, so devbox makes no call as it")
    expect(await refusedWhy(STRAY)).toBe("Thistle is not on Home's roster: Home never placed it on devbox, so devbox makes no call as it")
    const judged: GateAnswer = await far.judge(GARDENER.id, COMMAND, life.signal)
    expect(judged).toEqual({ kind: "refuse", reason: "Home Gardener is Home's own Tendy, so devbox makes no call as it" })
    expect(await far.tools(ON_VM.id)).toEqual([])
    expect(ran).toEqual([])
    life.abort()
  })

  test("the machine is the link's, not the input's: the same Tendy called from vm's link is vm's to call, and devbox's is refused there", async () => {
    const { far, ran, life } = await bench(vm)
    const fromVm = await far.call(ON_VM.id, call, life.signal)
    const asDevbox = await far.call(ON_DEVBOX.id, call, life.signal)
    expect(fromVm).toEqual(done("ran", "shelf.put"))
    expect(asDevbox.kind === "refused" ? asDevbox.refusal.why : "ran").toBe("Plum runs on devbox, so vm makes no call as it")
    expect(ran).toEqual([{ as: ON_VM.id, what: "shelf.put" }])
    life.abort()
  })
})

describe("Home hears the person speak to a Tendy on devbox by the count its calls carry", () => {
  test("a call and a command each carry how many times the person has spoken in the Tendy's conversation on devbox, and Home hears one person-said each time that count changes", async () => {
    const { far, turns, there, life } = await bench(devbox)
    const heard: TendyId[] = []
    const hearing = async (): Promise<void> => {
      for await (const { tendy, event } of turns.subscribe(life.signal)) if (event.kind === "person-said") heard.push(tendy)
    }
    void hearing()
    await far.call(ON_DEVBOX.id, call, life.signal)
    const first = [...heard]
    await far.judge(ON_DEVBOX.id, COMMAND, life.signal)
    const same = [...heard]
    there.send(ON_DEVBOX.id, { kind: "person-said" })
    there.send(ON_DEVBOX.id, { kind: "started" })
    there.send(ON_DEVBOX.id, { kind: "person-said" })
    await settle()
    await far.judge(ON_DEVBOX.id, COMMAND, life.signal)
    expect([first, same, heard]).toEqual([[ON_DEVBOX.id], [ON_DEVBOX.id], [ON_DEVBOX.id, ON_DEVBOX.id]])
    life.abort()
  })

  test("Home hears the person-said before it judges the call that carried it", async () => {
    const { far, turns, ran, life } = await bench(devbox)
    const hearer = turns.subscribe(life.signal)[Symbol.asyncIterator]()
    const answer = far.judge(ON_DEVBOX.id, COMMAND, life.signal)
    const got = await hearer.next()
    const judgedBefore = [...ran]
    const taken = hearer.next()
    expect([got.value, judgedBefore, await answer, ran]).toEqual([{ tendy: ON_DEVBOX.id, event: { kind: "person-said" } }, [], { kind: "allow" }, [{ as: ON_DEVBOX.id, what: "Bash" }]])
    life.abort()
    await taken
  })

  test("a call or a command sent without the count is not read at Home, and nothing runs", async () => {
    const { linked, ran, life } = await bench(devbox)
    const judged = await linked.request(FAR_JUDGE, { tendy: ON_DEVBOX.id, ask: COMMAND } as unknown as Json, life.signal)
    const called = await linked.request("tools.call", { tendy: ON_DEVBOX.id, ask: call }, life.signal)
    const whys = [judged, called].map((one) => (one.kind === "answered" ? one.kind : one.fault.reason))
    expect(whys.every((why) => why.includes("Home does not read what devbox sent") && why.includes("spoken"))).toBe(true)
    expect(ran).toEqual([])
    life.abort()
  })
})

describe("a Tendy's call while Home cannot be reached", () => {
  const cutFor = async (ms: number) => {
    const made = await bench(devbox)
    expect(await made.far.tools(ON_DEVBOX.id)).toEqual(SHELF)
    made.links.remove(devbox)
    await settle()
    made.clock.advance(ms)
    await settle()
    return made
  }

  test("a call and a command answer that Home is unreachable and when Home tries again, never as a supervisor's refusal; the list of tools is the last Home sent", async () => {
    const { far, ran, life, clock } = await cutFor(20_000)
    const since = new Date(clock.now() - 20_000).toISOString()
    const answer: Answer = await far.call(ON_DEVBOX.id, call, life.signal)
    const judged = await far.judge(ON_DEVBOX.id, COMMAND, life.signal)
    expect(answer).toEqual({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: `shelf.put did not run: Home is unreachable: it has not reached this machine since ${since}, and Home tries this machine again in 11 s` } })
    expect(judged).toEqual({ kind: "refuse", reason: `Bash did not run: Home is unreachable: it has not reached this machine since ${since}, and Home tries this machine again in 11 s` })
    expect(await far.tools(ON_DEVBOX.id)).toEqual(SHELF)
    expect(ran).toEqual([])
    life.abort()
  })
})

describe("a call Home took before it was lost", () => {
  test("answers that it was sent and may have run, and never that it did not run", async () => {
    const clock = manualClock(FAKE_START)
    const pipe = fakePipe()
    const credential = mintLinkCredential({ random: seededRandom(23n) })
    const life = new AbortController()
    const ran: Ran[] = []
    const held = Promise.withResolvers<void>()
    const links = linksServing(credential, farServed(homeServes(() => ({ entries: [ON_DEVBOX] }), homeRuns(ran, held.promise), () => null, turnsAtHome(life).spoken), [], async function* () {}), { clock, ids: seqIds() }, report, life.signal)
    const far = toHome(farLink(pipe.serve(devbox), home, credential, servesNothing, { clock, ids: seqIds() }, report, life.signal).home, () => 0)
    links.add(devbox, pipe)
    await settle()
    const answer = far.call(ON_DEVBOX.id, call, life.signal)
    await settle()
    links.remove(devbox)
    await settle()
    clock.advance(20_000)
    await settle()
    const heard = await answer
    expect(heard.kind === "refused" ? heard.refusal.kind : heard.kind).toEqual({ kind: "unreachable" })
    expect(heard.kind === "refused" ? heard.refusal.why : heard.kind).toMatch(/^shelf\.put was sent to Home and its answer did not come back, so it may have run: Home is unreachable: it has not reached this machine since .+, and Home tries this machine again in \d+ s$/)
    expect(ran).toEqual([{ as: ON_DEVBOX.id, what: "shelf.put" }])
    held.resolve()
    life.abort()
  })
})

describe("a call resent across a redial", () => {
  test("runs once at Home and is answered once", async () => {
    const clock = manualClock(FAKE_START)
    const pipe = fakePipe()
    const credential = mintLinkCredential({ random: seededRandom(22n) })
    const life = new AbortController()
    const ran: Ran[] = []
    const free = Promise.withResolvers<void>()
    const links = linksServing(credential, farServed(homeServes(() => ({ entries: [ON_DEVBOX] }), homeRuns(ran, free.promise), () => null, turnsAtHome(life).spoken), [], async function* () {}), { clock, ids: seqIds() }, report, life.signal)
    const far = toHome(farLink(pipe.serve(devbox), home, credential, servesNothing, { clock, ids: seqIds() }, report, life.signal).home, () => 0)
    links.add(devbox, pipe)
    await settle()
    const answer = far.call(ON_DEVBOX.id, call, life.signal)
    await settle()
    pipe.cut(devbox)
    await settle()
    clock.advance(1_000)
    await settle()
    free.resolve()
    await settle()
    expect(await answer).toEqual(done("ran", "shelf.put"))
    expect(ran).toEqual([{ as: ON_DEVBOX.id, what: "shelf.put" }])
    life.abort()
  })
})
