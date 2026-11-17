import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { GARDENER, RoleId, TendyId, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { worktreeActs } from "../worktrees/acts"
import { admission } from "../../../../packages/tend/src/admission"
import { openTend } from "../../../../packages/tend/src/tend"
import type { Picks, RosterEntry } from "../../../../packages/tend/src/ports"
import { fakeLookup, fakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { localMachine } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { loadRegistry } from "../registry/index"
import { openWriter } from "../state/index"
import { runtime } from "./index"
import { roleBookOf } from "./ports"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")
const HOME = TendyId.spelled("t-home")
const BUILDER = TendyId.spelled("t-builder")

const entry = (id: TendyId, role: string, parent: TendyId | null): RosterEntry => ({ id, name: id, role: RoleId.spelled(role), parent, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null, result: null })


const composed = async (picks: Picks, more: readonly RosterEntry[]) => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  const starts: string[] = []
  const held: string[] = []
  const world = fakeWorld(FAKE_START).world
  const roster = fakeRoster([entry(HOME, GARDENER, null), entry(BUILDER, "builder", HOME), ...more])
  const opened = await openWriter(world, "/state", "the runtime test", [])
  if (opened.kind !== "opened") throw new Error(opened.kind)
  const runner = runtime({
    world,
    registry: () => loaded.registry,
    lookup: fakeLookup(roster),
    picks: () => picks,
    admit: admission(roster.roster, () => roleBookOf(loaded.registry)),
    turns: fakeTurnEvents(),
    safety: () => "reviewing",
    writer: opened.writer,
    worktree: worktreeActs(fakeLookup(roster), fakeRepo()),
    report: () => {},
    start: async (by, parent, role, brief) => {
      starts.push(`${by.kind === "tendy" ? by.tendy : by.kind} started ${role} under ${parent}: ${brief}`)
      return done("started", "t-new")
    },
    end: async (_by, tendy) => done("ended", tendy),
    takeRole: async () => refused("unreachable", "no role is taken on this bench"),
    leaveResult: async () => refused("unreachable", "no result is left on this bench"),
    proposeName: async () => refused("unreachable", "no name is proposed on this bench"),
    resultOf: async () => refused("unreachable", "no result is read on this bench"),
    setting: () => null,
    mail: async (from, to) => done("mailed", { from: from.kind, to }),
    told: async () => ({ kind: "told", told: { brief: null, said: [] } }),
    ask: async () => refused("unreachable", "no asks in this test"),
    withdraw: async () => refused("unreachable", "no asks in this test"),
    close: async () => refused("unreachable", "no asks in this test"),
    draw: async () => refused("unreachable", "no draws in this test"),
    page: async () => refused("unreachable", "no draws in this test"),
    propose: async () => refused("unreachable", "no proposals in this test"),
    comments: { reply: async () => refused("unreachable", "no comments in this test"), resolve: async () => refused("unreachable", "no comments in this test"), threads: () => [] },
    held: (name, work) => {
      held.push(name)
      return work()
    },
    listened: () => {},
  })
  const calls = { call: (tendy: TendyId, call: string, input: Json) => runner.call(tendy, call, input, null) }
  return { calls, starts, runner, held }
}

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
const valueOf = (answer: Answer): Json => (answer.kind === "done" ? answer.done : null)

describe("the runtime's one call", () => {
  test("runs an action the Tendy's role picks, as that Tendy, and what it stores is there for the next call", async () => {
    const { calls } = await composed(new Map(), [])
    const put = await calls.call(BUILDER, "shelf.put", { item: "jam" })
    const peek = await calls.call(BUILDER, "shelf.peek", {})
    expect([valueOf(put), valueOf(peek)]).toEqual([{ items: ["jam"] }, { items: ["jam"] }])
  })

  test("an action that runs is held under its call's name, and a call refused before it runs holds nothing", async () => {
    const { calls, held } = await composed(new Map(), [])
    await calls.call(BUILDER, "shelf.put", { item: "jam" })
    await calls.call(BUILDER, "shelf.count", {})
    await calls.call(BUILDER, "shelf.put", { item: 3 })
    expect(held).toEqual(["shelf.put"])
  })

  test("refuses a call the role does not pick, a name that is no call, an input of the wrong shape and a Tendy not on the roster, which answers unknown", async () => {
    const { calls } = await composed(new Map(), [])
    const answers = await Promise.all([
      calls.call(BUILDER, "shelf.count", {}),
      calls.call(BUILDER, "shelf", {}),
      calls.call(BUILDER, "shelf.put", { item: 3 }),
      calls.call(TendyId.spelled("t-gone"), "shelf.peek", {}),
    ])
    expect(answers.map(kindOf)).toEqual(["denied", "invalid", "invalid", "unknown"])
  })

  test("a supervisor picked over the Tendy rules before the action runs: it lets a read through and keeps a write from running", async () => {
    const { calls } = await composed(new Map([[HOME, [RoleId.spelled("safety")]]]), [])
    const read = await calls.call(BUILDER, "shelf.peek", {})
    const write = await calls.call(BUILDER, "shelf.put", { item: "poison" })
    const after = await calls.call(BUILDER, "shelf.peek", {})
    expect([valueOf(read), kindOf(write), valueOf(after)]).toEqual([{ items: [] }, "denied", { items: [] }])
    expect(write.kind === "refused" ? write.refusal.why : "").toContain("safety refused shelf.put: Safety keeps poison off the shelf.")
  })

  test("an action's own start reaches the roster as the calling Tendy's, and its mail goes out in that Tendy's hand", async () => {
    const { calls, starts } = await composed(new Map(), [])
    const started = await calls.call(BUILDER, "crew.start", { role: "reviewer", brief: "look it over", place: "inside" })
    const mailed = await calls.call(BUILDER, "crew.mail", { to: "t-home", body: "hello" })
    expect([kindOf(started), starts, kindOf(mailed)]).toEqual(["done", [`${BUILDER} started reviewer under ${BUILDER}: look it over`], "done"])
    expect(valueOf(mailed)).toEqual({ mailed: { from: "tendy", to: "t-home" } })
  })
})

describe("what a supervisor's hand covers", () => {
  const SAFETY = RoleId.spelled("safety")
  const BELOW = TendyId.spelled("t-below")

  test("a picked supervisor's hand reads the Tendy that picked it and those below; a Tendy's hand reads nothing; once the pick is dropped, the supervisor's hand reads nothing", async () => {
    const picks = new Map([[BUILDER, [SAFETY]]])
    const { runner } = await composed(picks, [entry(BELOW, "builder", BUILDER)])
    const supervisor = openTend(runner.supervisorHand({ role: SAFETY, by: BUILDER }, { kind: "caller" })).tend
    const builder = openTend(runner.tendyHand(entry(BUILDER, "builder", HOME), { kind: "role", role: RoleId.spelled("builder") }, { kind: "caller" })).tend
    const before = [supervisor.covered().map((one) => one.id), builder.covered()]
    picks.delete(BUILDER)
    expect([...before, supervisor.covered()]).toEqual([[BUILDER, BELOW], [], []])
  })
})
