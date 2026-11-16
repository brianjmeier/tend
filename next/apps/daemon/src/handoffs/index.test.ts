import { describe, expect, test } from "bun:test"

import { closest, GARDENER, RoleId, TendyId, type Answer, type Hand } from "../../../../packages/protocol/src/index"
import { done, doneAll, queued, refused } from "../../../../packages/tend/src/answers"
import { defineRole, type Role } from "../../../../packages/tend/src/declare"
import type { CallName } from "../../../../packages/tend/src/ids"
import { personCaller, tendyCaller, wearerIn, type Caller, type RosterEntry } from "../../../../packages/tend/src/ports"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/index"
import { report as reportOf, type Work } from "../../../../packages/tend/src/work"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { localMachine } from "../../../../packages/world/src/index"
import { openWriter, type Writer } from "../state/index"
import { handOffLetter, handoffPart, handoffParts, handoffs, WAITING_CAP, type Handoffs } from "./index"

const HOME = TendyId.spelled("t-home")
const LEAD = TendyId.spelled("t-lead")
const FERN = TendyId.spelled("t-fern")
const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const DIR = "/bench/state"
const NOTES_ADD = "notes.add" as CallName

const role = (id: string, tools: readonly string[]): Role =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const ROLES = [role(GARDENER, []), role("builder", []), role("reviewer", []), role("scribe", [NOTES_ADD])]

const entry = (id: TendyId, name: string, wears: string, parent: TendyId | null): RosterEntry => ({ id, name, role: RoleId.spelled(wears), parent, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null })

const REVIEWER = RoleId.spelled("reviewer")
const WORK: Work = { title: "Review the shelf", brief: "Read the change to the shelf.", report: null }

type Sent = { readonly from: Hand; readonly to: TendyId; readonly body: string; readonly key: string }

type Bench = {
  readonly fake: FakeWorld
  readonly roster: FakeRoster
  readonly writer: Writer
  readonly module: Handoffs
  readonly sent: Sent[]
  readonly reports: string[]
  refuseNext(why: string): void
  reopen(): Promise<Bench>
  stop(): Promise<void>
}

const settle = async (): Promise<void> => {
  for (let flush = 0; flush < 100; flush += 1) await Promise.resolve()
}

const benchOn = async (fake: FakeWorld, roster: FakeRoster): Promise<Bench> => {
  const opened = await openWriter(fake.world, DIR, "the hand-offs bench", [])
  if (opened.kind !== "opened") throw new Error(`the bench state did not open: ${opened.kind}`)
  const sent: Sent[] = []
  const reports: string[] = []
  const refusals: string[] = []
  const life = new AbortController()
  const book = new Map(ROLES.map((one) => [one.id, one]))
  const module = handoffs({
    world: fake.world,
    writer: opened.writer,
    lookup: fakeLookup(roster),
    roles: { role: (id) => book.get(id) ?? null, roles: () => [...book.keys()] },
    calls: () => [NOTES_ADD],
    send: async (from, to, body, key): Promise<Answer> => {
      const why = refusals.shift()
      if (why !== undefined) return refused("gone", why)
      sent.push({ from, to, body, key })
      return done("mailed", to)
    },
    report: (what, error) => reports.push(`${what}: ${error instanceof Error ? error.message : String(error)}`),
    life: life.signal,
  })
  const stop = async (): Promise<void> => {
    life.abort()
    await module.look()
    await opened.writer.close()
  }
  return {
    fake,
    roster,
    writer: opened.writer,
    module,
    sent,
    reports,
    refuseNext: (why) => refusals.push(why),
    reopen: async () => {
      await stop()
      return benchOn(fake, roster)
    },
    stop,
  }
}

const bench = (entries: readonly RosterEntry[]): Promise<Bench> =>
  benchOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, "home", GARDENER, null), entry(LEAD, "lead sprout", "builder", HOME), ...entries]))

const callerOf = (b: Bench, tendy: TendyId): Caller => tendyCaller(b.roster.roster().entries.find((one) => one.id === tendy)!)

const delivered = async (b: Bench): Promise<readonly Sent[]> => {
  await settle()
  await b.module.look()
  return b.sent
}

const fromLead = (to: TendyId, body: string): Pick<Sent, "from" | "to" | "body"> => ({ from: { kind: "tendy", tendy: LEAD }, to, body })

const LETTER = handOffLetter("lead sprout", REVIEWER, WORK, false)

const pick = ({ from, to, body }: Sent): Pick<Sent, "from" | "to" | "body"> => ({ from, to, body })

describe("a hand-off goes to the Tendy wearing the role in the caller's garden", () => {
  test("with a wearer standing there, it is mailed to it at once in the hander's hand, and the answer names the role and who was reached", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME)])
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    await b.stop()
    expect(answer).toEqual(doneAll({ handedTo: "reviewer", reached: FERN }))
    expect(b.sent.map(pick)).toEqual([fromLead(FERN, LETTER)])
    expect(LETTER).toBe("lead sprout handed this work to reviewer, the role you wear.\n\nTitle: Review the shelf\n\nBrief:\nRead the change to the shelf.")
    expect(handoffParts(b.writer.doc(), HOME)).toEqual([])
  })

  test("the letter carries the report when the work has one", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME)])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, { ...WORK, report: reportOf("The shelf holds jam.") })
    await b.stop()
    expect(b.sent.map((one) => one.body)).toEqual([`${LETTER}\n\nReport:\nThe shelf holds jam.`])
  })

  test("a wearer in another garden, a helper wearing the role and the hander itself are not reached", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", LEAD), { ...entry(MOSS, "moss sprout", "reviewer", HOME), helping: RoleId.spelled("safety") }])
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(LEAD, "lead sprout", "reviewer", HOME))
    const self = await delivered(b)
    const again = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    await b.stop()
    expect([answer, again]).toEqual([queued("someone wearing reviewer in the garden of home", "role"), queued("someone wearing reviewer in the garden of home", "role")])
    expect(self).toEqual([])
  })

  test("with two wearers, the first on the roster is reached, which is the shared rule's choice", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME), entry(MOSS, "moss sprout", "reviewer", HOME)])
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    const chosen = wearerIn(b.roster.roster(), HOME, REVIEWER, { kind: "tendy", tendy: LEAD })
    await b.stop()
    expect([answer, chosen?.id]).toEqual([doneAll({ handedTo: "reviewer", reached: FERN }), FERN])
    expect(b.sent.map((one) => one.to)).toEqual([FERN])
  })

  test("a role nobody declares is refused as unknown with the closest names, and a brief naming a call the role does not pick is refused; neither is kept", async () => {
    const b = await bench([])
    const unknown = await b.module.handOff(callerOf(b, LEAD), RoleId.spelled("reviewr"), WORK)
    const foreign = await b.module.handOff(callerOf(b, LEAD), REVIEWER, { ...WORK, brief: "Write each finding down with `notes.add`." })
    const picked = await b.module.handOff(callerOf(b, LEAD), RoleId.spelled("scribe"), { ...WORK, brief: "Write each finding down with `notes.add`." })
    await b.stop()
    expect(unknown).toEqual(refused({ kind: "unknown", closest: closest("reviewr", ROLES.map((one) => one.id)) }, "no role is called reviewr"))
    expect(closest("reviewr", ROLES.map((one) => one.id))[0]).toBe("reviewer")
    expect(foreign).toEqual(refused("invalid", "the brief names `notes.add`, which reviewer does not pick"))
    expect(picked.kind).toBe("queued")
  })

  test("a refused letter answers the refusal, not done, and nothing is kept", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME)])
    b.refuseNext("fern sprout has ended; mail to it is not delivered")
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    await b.stop()
    expect(answer).toEqual(refused("gone", "fern sprout has ended; mail to it is not delivered"))
    expect([b.sent, handoffParts(b.writer.doc(), HOME)]).toEqual([[], []])
  })

  test("the person's hand-off comes from Tend, naming the person", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME)])
    await b.module.handOff(personCaller(HOME), REVIEWER, WORK)
    await b.stop()
    expect(b.sent.map(pick)).toEqual([{ from: { kind: "tend" }, to: FERN, body: handOffLetter("the person", REVIEWER, WORK, false) }])
  })
})

describe("a hand-off with nobody wearing the role waits, and is kept", () => {
  test("it is on the state document before the queued answer returns, which names the garden's Tendy, and it is delivered once when a Tendy wearing the role starts there", async () => {
    const b = await bench([])
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    const kept = handoffParts(b.writer.doc(), HOME)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const first = [...(await delivered(b))]
    b.roster.put(entry(MOSS, "moss sprout", "reviewer", HOME))
    const after = await delivered(b)
    await b.stop()
    expect(answer).toEqual(queued("someone wearing reviewer in the garden of home", "role"))
    expect(kept).toEqual([handoffPart(HOME)])
    expect(first.map(pick)).toEqual([fromLead(FERN, LETTER)])
    expect(after.map(pick)).toEqual([fromLead(FERN, LETTER)])
    expect(handoffParts(b.writer.doc(), HOME)).toEqual([])
  })

  test("a Tendy that starts wearing the role while the hand-off is being kept still gets it, with no later change to the roster", async () => {
    const b = await bench([])
    const handing = b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const answer = await handing
    await b.stop()
    expect(answer.kind).toBe("queued")
    expect(b.sent.map(pick)).toEqual([fromLead(FERN, LETTER)])
  })

  test("it is delivered when a Tendy in that garden changes to the role", async () => {
    const b = await bench([entry(FERN, "fern sprout", "builder", HOME)])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    expect((await delivered(b)).map(pick)).toEqual([fromLead(FERN, LETTER)])
    await b.stop()
  })

  test("it is delivered when a Tendy wearing the role is given that garden as its new parent", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", LEAD)])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    expect((await delivered(b)).map(pick)).toEqual([fromLead(FERN, LETTER)])
    await b.stop()
  })

  test("it is delivered when a Tendy wearing the role is restored there", async () => {
    const b = await bench([entry(FERN, "fern sprout", "reviewer", HOME)])
    b.roster.remove(FERN)
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    expect((await delivered(b)).map(pick)).toEqual([fromLead(FERN, LETTER)])
    await b.stop()
  })

  test("it is kept across a reopen of the state document, and delivered once by the module opened on it", async () => {
    const first = await bench([])
    await first.module.handOff(callerOf(first, LEAD), REVIEWER, WORK)
    const second = await first.reopen()
    second.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const sent = [...(await delivered(second))]
    const third = await second.reopen()
    const again = await delivered(third)
    await third.stop()
    expect([first.sent, sent.map(pick), again]).toEqual([[], [fromLead(FERN, LETTER)], []])
  })

  test("a wearer standing when the module opens is reached at once", async () => {
    const first = await bench([])
    await first.module.handOff(callerOf(first, LEAD), REVIEWER, WORK)
    await first.stop()
    first.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const second = await benchOn(first.fake, first.roster)
    const sent = await delivered(second)
    await second.stop()
    expect(sent.map(pick)).toEqual([fromLead(FERN, LETTER)])
  })

  test("if the hander has ended when it is delivered, the letter is from Tend and names who handed it", async () => {
    const b = await bench([])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.remove(LEAD)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const sent = await delivered(b)
    await b.stop()
    expect(sent.map(pick)).toEqual([{ from: { kind: "tend" }, to: FERN, body: handOffLetter("lead sprout", REVIEWER, WORK, true) }])
    expect(handOffLetter("lead sprout", REVIEWER, WORK, true)).toStartWith("lead sprout handed this work to reviewer, the role you wear, and has ended since, so Tend brings it.\n\n")
  })

  test("a waiting letter that is refused is dropped, reported, and its hander is told in words", async () => {
    const b = await bench([])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.refuseNext("its conversation is closed")
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const sent = [...(await delivered(b))]
    b.roster.put(entry(MOSS, "moss sprout", "reviewer", HOME))
    const after = await delivered(b)
    await b.stop()
    expect(sent.map(pick)).toEqual([{ from: { kind: "tend" }, to: LEAD, body: 'The work "Review the shelf" you handed to reviewer was not delivered to fern sprout, who wears it now: its conversation is closed' }])
    expect(after.length).toBe(1)
    expect(b.reports).toEqual(['the work "Review the shelf" handed to reviewer was not delivered to fern sprout: its conversation is closed'])
  })

  test("a garden holds at most the cap of waiting hand-offs: the next is refused in words and not kept, while another garden still keeps one", async () => {
    const b = await bench([entry(FERN, "fern sprout", "builder", LEAD)])
    const caller = callerOf(b, LEAD)
    for (let n = 0; n < WAITING_CAP; n += 1) await b.module.handOff(caller, REVIEWER, { ...WORK, title: `Review ${n}` })
    const over = await b.module.handOff(caller, REVIEWER, WORK)
    const elsewhere = await b.module.handOff(callerOf(b, FERN), REVIEWER, WORK)
    b.roster.put(entry(MOSS, "moss sprout", "reviewer", HOME))
    const sent = await delivered(b)
    await b.stop()
    expect(over).toEqual(refused("invalid", "the garden of home already holds 100 hand-offs waiting for a role nobody there wears, so this one was not kept: start a Tendy wearing one of those roles there first"))
    expect(elsewhere.kind).toBe("queued")
    expect(sent.map((one) => one.body.split("\n\n")[1])).toEqual(Array.from({ length: WAITING_CAP }, (_, n) => `Title: Review ${n}`))
  })

  test("the forget of a garden's Tendy names its waiting hand-offs, and once they are gone nothing is delivered there", async () => {
    const b = await bench([])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    const named = handoffParts(b.writer.doc(), HOME)
    await b.writer.commit((doc) => new Map(handoffParts(doc, HOME).map((part) => [part, null] as const)))
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const sent = await delivered(b)
    await b.stop()
    expect([named, sent, handoffParts(b.writer.doc(), LEAD)]).toEqual([[handoffPart(HOME)], [], []])
  })

  test("waiting hand-offs that do not read are left, reported, and refuse a new one in words", async () => {
    const b = await bench([])
    await b.writer.commit(() => new Map([[handoffPart(HOME), { garden: HOME, waiting: "not a list" }]]))
    const answer = await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    b.roster.put(entry(FERN, "fern sprout", "reviewer", HOME))
    const sent = await delivered(b)
    await b.stop()
    expect(answer.kind === "refused" ? answer.refusal.why : answer.kind).toStartWith("the hand-offs already waiting in the garden of home do not read, so this one was not kept: ")
    expect(sent).toEqual([])
    expect(b.reports.length).toBeGreaterThan(0)
    expect(b.reports.every((one) => one.startsWith(`the hand-offs waiting at ${handoffPart(HOME)} do not read`))).toBe(true)
  })

  test("a delivery tried again, as after a crash before its removal was written, carries the same key, made from the hand-off's own id", async () => {
    const b = await bench([])
    await b.module.handOff(callerOf(b, LEAD), REVIEWER, WORK)
    const kept = b.writer.doc().part(handoffPart(HOME))
    b.roster.put(entry(REED, "reed sprout", "reviewer", HOME))
    await delivered(b)
    await b.writer.commit(() => new Map([[handoffPart(HOME), kept]]))
    const sent = await delivered(b)
    await b.stop()
    expect(sent.length).toBe(2)
    expect(sent[0]!.key).toStartWith("handoff-")
    expect(sent[1]!.key).toBe(sent[0]!.key)
  })
})
