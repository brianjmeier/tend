import { expect, test } from "bun:test"

import { GardenId, HOME, HOME_ROLE, RoleId, type SessionId } from "../../protocol/src/index"
import type { MachineId } from "../../world/src/index"
import { CallName } from "./ids"
import { ambiguousSession, callHash, findSession, getSession, peersOf, settledBy, treeBelow, type RosterEntry, type Roster } from "./ports"

const entry = (id: string, callsign: string, garden: string, parent: string | null, role: string): RosterEntry => ({
  id: id as SessionId,
  callsign,
  role: RoleId.spelled(role),
  garden: GardenId.spelled(garden),
  host: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  parent: parent as SessionId | null,
})

const roster: Roster = {
  entries: [
    entry("s-aaaa1111bbbb", "quiet fern", "plans", null, "builder"),
    entry("s-aaaa1111cccc", "s-aaaa1111bbbb-ish", "plans", null, "builder"),
    entry("s-dddd2222eeee", "Busy Moss", "errands", "s-aaaa1111bbbb", "builder"),
    entry("s-ffff3333gggg", "late oak", "errands", null, "builder"),
  ],
}

test("Roster get matches ids only, so a callsign that reads like an id never lands on another session", () => {
  expect(getSession(roster, "s-aaaa1111bbbb" as SessionId)?.callsign).toBe("quiet fern")
  expect(getSession(roster, "s-aaaa1111bbbb-ish" as SessionId)).toBeNull()
  expect(findSession(roster, "busy-moss")?.id).toBe("s-dddd2222eeee" as SessionId)
})

test("an id's head of s- and eight characters names the one session it starts; one that starts two names none, and ambiguous names them all", () => {
  expect(findSession(roster, "s-dddd2222")?.id).toBe("s-dddd2222eeee" as SessionId)
  expect(findSession(roster, "s-dddd222")).toBeNull()
  expect(findSession(roster, "s-aaaa1111")).toBeNull()
  expect(ambiguousSession(roster, "s-aaaa1111")).toBe(
    "s-aaaa1111 names 2 sessions: quiet fern (s-aaaa1111bbbb), s-aaaa1111bbbb-ish (s-aaaa1111cccc). Name one by its full id.",
  )
  expect(ambiguousSession(roster, "s-dddd2222")).toBeNull()
})

test("a read of another session reaches only one in the caller's garden or below it; Home's own Tendy reads every garden", () => {
  expect(peersOf(roster, "s-aaaa1111bbbb" as SessionId).map((peer) => peer.id)).toEqual(["s-aaaa1111cccc", "s-dddd2222eeee"] as SessionId[])
  expect(peersOf(roster, "s-ffff3333gggg" as SessionId).map((peer) => peer.id)).toEqual(["s-dddd2222eeee"] as SessionId[])
  const home: Roster = { entries: [...roster.entries, entry("s-home0000home", "home", HOME, null, HOME_ROLE)] }
  expect(peersOf(home, "s-home0000home" as SessionId)).toHaveLength(4)
})

test("a tree lists each session below once, even where parents loop", () => {
  const looped: Roster = { entries: [entry("s-1", "one", "g", "s-2", "builder"), entry("s-2", "two", "g", "s-1", "builder")] }
  expect(treeBelow(looped, "s-1" as SessionId).map((below) => below.id)).toEqual(["s-2"] as SessionId[])
})

test("a call's hash is the same whatever order its input's fields came in", () => {
  const call = CallName.spelled("hours.now")
  expect(callHash(call, { a: 1, b: { c: 2, d: 3 } })).toBe(callHash(call, { b: { d: 3, c: 2 }, a: 1 }))
  expect(callHash(call, { a: 1 })).not.toBe(callHash(CallName.spelled("hours.then"), { a: 1 }))
})

test("a reviewer's settle names no hand: the host stamps the settling caller's", () => {
  const by = { kind: "session", session: "s-9" as SessionId } as const
  expect(settledBy({ kind: "allow", reason: "reads only", words: null }, by)).toEqual({ kind: "allow", reason: "reads only", by, words: null })
  expect(settledBy({ kind: "refuse", reason: "pushes to main" }, by)).toEqual({ kind: "refuse", reason: "pushes to main", by })
})
