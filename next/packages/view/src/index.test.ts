import { describe, expect, test } from "bun:test"

import { AskId, GardenId, HOME, RoleName, SessionId, TendyId, type RoleInfo, type RoleId, type WorkState } from "../../protocol/src/index"
import { fixture } from "./fake"
import { boardOf, faceOf, paletteOf, type Face } from "./index"

const SINCE = "2026-11-11T11:00:00Z"

describe("a face", () => {
  const cases: readonly (readonly [string, WorkState, Face])[] = [
    ["working", { kind: "working", verb: "reading" }, { state: "working", dot: "none", pose: "working", word: "working" }],
    ["waiting on the person", { kind: "waitingOnYou", ask: AskId.spelled("ask-1"), since: SINCE }, { state: "needs", dot: "you", pose: "attentive", word: "needs you" }],
    ["stalled under an hour", { kind: "stalled", silentFor: 18 * 60_000 }, { state: "idle", dot: "stall", pose: "quiet", word: "silent 18 min" }],
    ["stalled for hours", { kind: "stalled", silentFor: 150 * 60_000 }, { state: "idle", dot: "stall", pose: "quiet", word: "silent 2 h" }],
    ["done and handed on", { kind: "done", handedTo: RoleName.spelled("reviewer") }, { state: "idle", dot: "none", pose: "presenting", word: "handed to reviewer" }],
    ["done", { kind: "done", handedTo: null }, { state: "idle", dot: "none", pose: "presenting", word: "done" }],
    ["waiting for a step", { kind: "waits", forStep: "spec" }, { state: "idle", dot: "none", pose: "quiet", word: "waits for spec" }],
    ["idle", { kind: "idle" }, { state: "idle", dot: "none", pose: "quiet", word: "idle" }],
    ["stopped by the daemon", { kind: "stoppedByDaemon" }, { state: "idle", dot: "none", pose: "quiet", word: "interrupted by a restart" }],
  ]

  cases.forEach(([name, state, face]) => {
    test(`resolves ${name}`, () => {
      expect(faceOf(state)).toEqual(face)
    })
  })
})

describe("a role's palette", () => {
  const role = (slot: number): RoleInfo => ({ id: `r-${slot}` as RoleId, name: "Role", slot, codeOnly: false, base: true, pickable: true })

  test("follows its slot and wraps after six", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((slot) => paletteOf(role(slot)))).toEqual(["role-1", "role-2", "role-3", "role-4", "role-5", "role-6", "role-1"])
  })
})

describe("the board a subject opens", () => {
  const data = fixture()

  test("Home opens Home's board", () => {
    expect(boardOf(data, { kind: "home" })).toBe(data.gardens.find((held) => held.garden.id === HOME)!.board)
  })

  test("a garden opens its own board", () => {
    const billing = GardenId.spelled("billing")
    expect(boardOf(data, { kind: "garden", garden: billing })).toBe(data.gardens.find((held) => held.garden.id === billing)!.board)
  })

  test("a Tendy opens its own board", () => {
    const tendy = data.tendies[1]!
    expect(boardOf(data, { kind: "agent", session: tendy.session })).toBe(tendy.board)
  })

  test("a garden or Tendy the data does not hold opens nothing", () => {
    expect(boardOf(data, { kind: "garden", garden: GardenId.spelled("gone") })).toBeNull()
    expect(boardOf(data, { kind: "agent", session: SessionId.spelled("s-gone") })).toBeNull()
  })

  test("a code Tendy and Settings have no board in the data", () => {
    expect(boardOf(data, { kind: "codeTendy", tendy: TendyId.spelled("pantry") })).toBeNull()
    expect(boardOf(data, { kind: "settings" })).toBeNull()
  })
})
