import { expect, test } from "bun:test"

import { GARDENER, RoleId, type TendyId } from "../../protocol/src/index"
import type { MachineId } from "../../world/src/index"
import { CallName } from "./ids"
import { ambiguousTendy, callHash, coveredBy, coveredFor, findTendy, getTendy, peersOf, personCaller, seenBy, supervisorCaller, supervisorsOver, tendyCaller, toolCaller, treeBelow, wearerIn, weigh, type Picks, type RosterEntry, type Roster, type Ruled, type Ruling } from "./ports"

const entry = (id: string, name: string, parent: string | null, role: string, helping: string | null): RosterEntry => ({
  id: id as TendyId,
  name,
  role: RoleId.spelled(role),
  parent: parent as TendyId | null,
  machine: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: helping === null ? null : RoleId.spelled(helping),
})

const roster: Roster = {
  entries: [
    entry("t-home", "home", null, "gardener", null),
    entry("t-aaaa1111bbbb", "quiet fern", "t-home", "builder", null),
    entry("t-aaaa1111cccc", "t-aaaa1111bbbb-ish", "t-home", "builder", null),
    entry("t-dddd2222eeee", "Busy Moss", "t-aaaa1111bbbb", "builder", null),
    entry("t-ffff3333gggg", "late oak", "t-dddd2222eeee", "reviewer", null),
    entry("t-hhhh4444iiii", "safety reviewer", "t-aaaa1111bbbb", "reviewer", "safety"),
  ],
}

const tendy = (id: string): TendyId => id as TendyId

test("Roster get matches ids only, so a name that reads like an id never lands on another Tendy", () => {
  expect(getTendy(roster, tendy("t-aaaa1111bbbb"))?.name).toBe("quiet fern")
  expect(getTendy(roster, tendy("t-aaaa1111bbbb-ish"))).toBeNull()
  expect(findTendy(roster, "busy-moss")?.id).toBe(tendy("t-dddd2222eeee"))
})

test("an id's head of t- and eight characters names the one Tendy it starts; one that starts two names none, and ambiguous names them all", () => {
  expect(findTendy(roster, "t-dddd2222")?.id).toBe(tendy("t-dddd2222eeee"))
  expect(findTendy(roster, "t-dddd222")).toBeNull()
  expect(findTendy(roster, "t-aaaa1111")).toBeNull()
  expect(ambiguousTendy(roster, "t-aaaa1111")).toBe("t-aaaa1111 names 2 Tendies: quiet fern (t-aaaa1111bbbb), t-aaaa1111bbbb-ish (t-aaaa1111cccc). Name one by its full id.")
  expect(ambiguousTendy(roster, "t-dddd2222")).toBeNull()
})

test("a Tendy's peers stand in its garden or below it, never a supervisor's helper; Home's Tendy reads every Tendy", () => {
  expect(peersOf(roster, tendy("t-aaaa1111bbbb")).map((peer) => peer.id)).toEqual(["t-aaaa1111cccc", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy))
  expect(peersOf(roster, tendy("t-ffff3333gggg")).map((peer) => peer.id)).toEqual([])
  expect(peersOf(roster, tendy("t-home")).map((peer) => peer.role)).not.toContain(GARDENER)
  expect(peersOf(roster, tendy("t-home"))).toHaveLength(4)
})

test("a Tendy's roster leaves out every supervisor's helper; Tend's own hand sees them all", () => {
  expect(seenBy(roster, { kind: "tendy", tendy: tendy("t-aaaa1111bbbb") }).entries).toHaveLength(5)
  expect(seenBy(roster, { kind: "tendy", tendy: tendy("t-hhhh4444iiii") }).entries).toHaveLength(6)
  expect(seenBy(roster, { kind: "tend" }).entries).toHaveLength(6)
})

test("the supervisors over a Tendy are those it and every Tendy above it picked, nearest first, each role once", () => {
  const picks: Picks = new Map([
    [tendy("t-home"), [RoleId.spelled("safety")]],
    [tendy("t-aaaa1111bbbb"), [RoleId.spelled("safety"), RoleId.spelled("pacing")]],
  ])
  expect(supervisorsOver(roster, picks, tendy("t-ffff3333gggg"))).toEqual([
    { role: RoleId.spelled("safety"), by: tendy("t-aaaa1111bbbb") },
    { role: RoleId.spelled("pacing"), by: tendy("t-aaaa1111bbbb") },
  ])
  expect(supervisorsOver(roster, picks, tendy("t-aaaa1111cccc"))).toEqual([{ role: RoleId.spelled("safety"), by: tendy("t-home") }])
})

test("a supervisor covers the Tendy that picked it and every Tendy below, but not its own helpers", () => {
  expect(coveredBy(roster, tendy("t-aaaa1111bbbb")).map((covered) => covered.id)).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy))
})

test("a supervisor's hand reads what it covers while its garden's Tendy still picks it; a dropped pick, a Tendy, a tool and the person cover nothing", () => {
  const picker = tendy("t-aaaa1111bbbb")
  const picks: Picks = new Map([[picker, [RoleId.spelled("watcher")]]])
  const ids = (caller: Parameters<typeof coveredFor>[2]): readonly TendyId[] => coveredFor(roster, picks, caller).map((covered) => covered.id)
  expect(ids(supervisorCaller({ role: RoleId.spelled("watcher"), by: picker }))).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy))
  expect(ids(supervisorCaller({ role: RoleId.spelled("safety"), by: picker }))).toEqual([])
  expect(ids(supervisorCaller({ role: RoleId.spelled("watcher"), by: tendy("t-home") }))).toEqual([])
  expect(ids(tendyCaller(getTendy(roster, picker)!))).toEqual([])
  expect(ids(toolCaller(picker))).toEqual([])
  expect(ids(personCaller(picker))).toEqual([])
})

test("a tree lists each Tendy below once, even where parents loop", () => {
  const looped: Roster = { entries: [entry("t-1", "one", "t-2", "builder", null), entry("t-2", "two", "t-1", "builder", null)] }
  expect(treeBelow(looped, tendy("t-1")).map((below) => below.id)).toEqual([tendy("t-2")])
})

test("a call's hash is the same whatever order its input's fields came in", () => {
  const call = CallName.spelled("hours.now")
  expect(callHash(call, { a: 1, b: { c: 2, d: 3 } })).toBe(callHash(call, { b: { d: 3, c: 2 }, a: 1 }))
  expect(callHash(call, { a: 1 })).not.toBe(callHash(CallName.spelled("hours.then"), { a: 1 }))
})

test("a hand-off reaches the Tendy wearing the role in that garden: never a supervisor's helper, never the hand handing off", () => {
  const builder = RoleId.spelled("builder")
  const reviewer = RoleId.spelled("reviewer")
  expect(wearerIn(roster, tendy("t-home"), builder, { kind: "person" })?.id).toBe(tendy("t-aaaa1111bbbb"))
  expect(wearerIn(roster, tendy("t-home"), builder, { kind: "tendy", tendy: tendy("t-aaaa1111bbbb") })?.id).toBe(tendy("t-aaaa1111cccc"))
  expect(wearerIn(roster, tendy("t-dddd2222eeee"), reviewer, { kind: "person" })?.id).toBe(tendy("t-ffff3333gggg"))
  expect(wearerIn(roster, tendy("t-aaaa1111bbbb"), reviewer, { kind: "person" })).toBeNull()
  expect(wearerIn(roster, tendy("t-home"), reviewer, { kind: "person" })).toBeNull()
})

const safety = RoleId.spelled("safety")
const lenient = RoleId.spelled("lenient")
const allow = (reason: string): Ruling => ({ kind: "allow", reason, words: null })
const ruled = (by: RoleId, ruling: Ruling): Ruled => ({ by, ruling })

test("a call no supervisor ruled on is allowed, and one every supervisor allows runs under each of their reasons", () => {
  expect(weigh([])).toEqual({ kind: "allowed", allowed: [] })
  expect(weigh([ruled(safety, allow("it reads")), ruled(lenient, allow("always"))])).toEqual({
    kind: "allowed",
    allowed: [
      { reason: "it reads", by: safety, words: null },
      { reason: "always", by: lenient, words: null },
    ],
  })
})

test("one refusal refuses the call in its own words, whoever else allowed it", () => {
  const heard = [ruled(lenient, allow("always")), ruled(safety, { kind: "refuse", reason: "it writes" }), ruled(lenient, { kind: "refuse", reason: "second" })]
  expect(weigh(heard)).toEqual({ kind: "refused", reason: "it writes", by: safety })
})

test("a caller says once what it acts as: a Tendy in its garden, a supervisor for the Tendy that picked it, a tool on its own, or the person in the garden they pressed on", () => {
  const moss = getTendy(roster, tendy("t-dddd2222eeee"))!
  expect(tendyCaller(moss)).toEqual({ kind: "tendy", who: { kind: "tendy", tendy: moss.id }, role: RoleId.spelled("builder"), garden: tendy("t-aaaa1111bbbb") })
  expect(tendyCaller(getTendy(roster, tendy("t-home"))!).garden).toBe(tendy("t-home"))
  expect(supervisorCaller({ role: safety, by: moss.id })).toEqual({ kind: "supervisor", who: { kind: "tend" }, role: safety, garden: moss.id })
  expect(toolCaller(tendy("t-home"))).toEqual({ kind: "tool", who: { kind: "tend" }, role: null, garden: tendy("t-home") })
  expect(personCaller(moss.id)).toEqual({ kind: "person", who: { kind: "person" }, role: null, garden: moss.id })
})
