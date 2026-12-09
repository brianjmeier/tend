import { expect, test } from "bun:test"

import { GARDENER, RoleId, ToolkitId, type TendyId } from "../../protocol/src/index"
import type { MachineId } from "../../world/src/index"
import { defineToolkit, type Covers, type Toolkit } from "./toolkit"
import { done } from "./answers"
import { CallName } from "./ids"
import { ambiguousTendy, callHash, coveredBy, coveredFor, findTendy, gardensAbove, getTendy, peersOf, personCaller, seenBy, supervisorCaller, supervisorsOver, tendyCaller, toolkitCaller, treeBelow, weigh, type RosterEntry, type Roster, type Ruled, type Ruling } from "./ports"

const entry = (id: string, name: string, parent: string | null, role: string, helping: string | null): RosterEntry => ({
  id: id as TendyId,
  name,
  role: RoleId.spelled(role),
  parent: parent as TendyId | null,
  machine: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: helping === null ? null : ToolkitId.spelled(helping),
  turns: 0,
  result: null, runsOn: null,
})

const roster: Roster = {
  entries: [
    entry("t-home", "home", null, "gardener", null),
    entry("t-aaaa1111bbbb", "quiet fern", "t-home", "builder", null),
    entry("t-aaaa1111cccc", "t-aaaa1111bbbb-ish", "t-home", "builder", null),
    entry("t-dddd2222eeee", "Busy Moss", "t-aaaa1111bbbb", "builder", null),
    entry("t-ffff3333gggg", "late oak", "t-dddd2222eeee", "reviewer", null),
    entry("t-hhhh4444iiii", "safety reviewer", "t-aaaa1111bbbb", "reviewer", "safety-rules"),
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

const supervising = (id: string, covers: Covers | null): Toolkit =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    needs: "Needs nothing beside it.",
    settings: [],
    secrets: [],
    tools: { kept: { says: "Reads its store.", input: {}, onlyReads: true, call: async (tend) => done("kept", await tend.store.get("kept")) } },
    listens: [],
    words: {}, publishes: {},
    base: false,
    supervises: covers === null ? null : { covers, supervisors: [{ id: "all", when: async () => true, then: async () => ({ kind: "allow", reason: "seen", words: null }) }], helpers: [] },
    skills: [],
    components: {},
    ended: async () => {},
  })

const owners = (toolkits: readonly Toolkit[], of: string): readonly (readonly [string, string])[] => supervisorsOver(roster, toolkits, tendy(of)).map((one) => [one.toolkit, one.owner])

test("the gardens above a Tendy run from the one it stands in up to Home, and Home has none", () => {
  expect(gardensAbove(roster, tendy("t-ffff3333gggg"))).toEqual(["t-dddd2222eeee", "t-aaaa1111bbbb", "t-home"].map(tendy))
  expect(gardensAbove(roster, tendy("t-home"))).toEqual([])
})

test("every supervising toolkit is over every Tendy's calls, once with that Tendy as its owner; a toolkit that supervises nothing is over none", () => {
  const toolkits = [supervising("safety", "owner"), supervising("quiet", null), supervising("pacing", "owner")]
  expect(owners(toolkits, "t-aaaa1111bbbb")).toEqual([["safety", "t-aaaa1111bbbb"], ["pacing", "t-aaaa1111bbbb"]])
  expect(owners(toolkits, "t-ffff3333gggg")).toEqual([["safety", "t-ffff3333gggg"], ["pacing", "t-ffff3333gggg"]])
  expect(owners(toolkits, "t-home")).toEqual([["safety", "t-home"], ["pacing", "t-home"]])
})

test("a toolkit that covers its garden is over a call once more for each garden above the caller, with that garden's Tendy as its owner: one deep and three deep", () => {
  const toolkits = [supervising("safety", "owner"), supervising("goal", "garden")]
  expect(owners(toolkits, "t-aaaa1111bbbb")).toEqual([["safety", "t-aaaa1111bbbb"], ["goal", "t-aaaa1111bbbb"], ["goal", "t-home"]])
  expect(owners(toolkits, "t-ffff3333gggg")).toEqual([["safety", "t-ffff3333gggg"], ["goal", "t-ffff3333gggg"], ["goal", "t-dddd2222eeee"], ["goal", "t-aaaa1111bbbb"], ["goal", "t-home"]])
})

test("a supervisor covers the Tendy that owns it and every Tendy below, but not its own helpers", () => {
  expect(coveredBy(roster, tendy("t-aaaa1111bbbb")).map((covered) => covered.id)).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy))
})

test("a supervisor's hand reads what its toolkit covers: its owner alone, or its owner's garden; a Tendy, a tool and the person cover nothing", () => {
  const fern = tendy("t-aaaa1111bbbb")
  const ids = (caller: Parameters<typeof coveredFor>[1]): readonly TendyId[] => coveredFor(roster, caller).map((covered) => covered.id)
  expect(ids(supervisorCaller(roster, { toolkit: ToolkitId.spelled("safety"), owner: fern, covers: "owner" }))).toEqual([fern])
  expect(ids(supervisorCaller(roster, { toolkit: ToolkitId.spelled("goal"), owner: fern, covers: "garden" }))).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy))
  expect(ids(tendyCaller(getTendy(roster, fern)!))).toEqual([])
  expect(ids(toolkitCaller(fern))).toEqual([])
  expect(ids(personCaller(fern))).toEqual([])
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

const safety = ToolkitId.spelled("safety")
const lenient = ToolkitId.spelled("lenient")
const allow = (reason: string): Ruling => ({ kind: "allow", reason, words: null })
const ruled = (by: ToolkitId, ruling: Ruling): Ruled => ({ by, ruling })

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

const spoken = (reason: string): Ruling => ({ kind: "refuse", reason, stands: "until the person speaks" })
const stated = (reason: string): Ruling => ({ kind: "refuse", reason, stands: "while what it read is so" })

test("one refusal refuses the call in its own words, whoever else allowed it", () => {
  const heard = [ruled(lenient, allow("always")), ruled(safety, spoken("it writes")), ruled(lenient, spoken("second"))]
  expect(weigh(heard)).toEqual({ kind: "refused", reason: "it writes", by: safety, stands: "until the person speaks" })
})

test("a refusal rests on what it read only when every refusal heard does; one that stands until the person speaks makes the call's refusal stand, in either order, and its reason is the one shown", () => {
  const holds = ToolkitId.spelled("holds")
  expect(weigh([ruled(lenient, allow("always")), ruled(holds, stated("a hold is on")), ruled(holds, stated("another hold is on"))])).toEqual({ kind: "refused", reason: "a hold is on", by: holds, stands: "while what it read is so" })
  expect(weigh([ruled(holds, stated("a hold is on")), ruled(safety, spoken("it writes"))])).toEqual({ kind: "refused", reason: "it writes", by: safety, stands: "until the person speaks" })
  expect(weigh([ruled(safety, spoken("it writes")), ruled(holds, stated("a hold is on"))])).toEqual({ kind: "refused", reason: "it writes", by: safety, stands: "until the person speaks" })
})

test("a refusal whose stands is neither of the two is still a refusal, and stands until the person speaks", () => {
  const garbled = { kind: "refuse", reason: "not now", stands: "for a while" } as never
  expect(weigh([ruled(lenient, allow("always")), ruled(safety, garbled)])).toEqual({ kind: "refused", reason: "not now", by: safety, stands: "until the person speaks" })
})

test("a caller says once what it acts as: a Tendy in its garden, a supervisor of its toolkit for one owner in the garden that owner stands in, a tool on its own, or the person in the garden they pressed on", () => {
  const moss = getTendy(roster, tendy("t-dddd2222eeee"))!
  expect(tendyCaller(moss)).toEqual({ kind: "tendy", who: { kind: "tendy", tendy: moss.id }, role: RoleId.spelled("builder"), garden: tendy("t-aaaa1111bbbb") })
  expect(tendyCaller(getTendy(roster, tendy("t-home"))!).garden).toBe(tendy("t-home"))
  expect(supervisorCaller(roster, { toolkit: safety, owner: moss.id, covers: "owner" })).toEqual({ kind: "supervisor", who: { kind: "tend" }, toolkit: safety, owner: moss.id, covers: "owner", role: null, garden: tendy("t-aaaa1111bbbb") })
  expect(supervisorCaller(roster, { toolkit: safety, owner: tendy("t-home"), covers: "owner" }).garden).toBe(tendy("t-home"))
  expect(toolkitCaller(tendy("t-home"))).toEqual({ kind: "toolkit", who: { kind: "tend" }, role: null, garden: tendy("t-home") })
  expect(personCaller(moss.id)).toEqual({ kind: "person", who: { kind: "person" }, role: null, garden: moss.id })
})
