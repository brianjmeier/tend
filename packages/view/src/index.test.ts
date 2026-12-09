import { describe, expect, test } from "bun:test"

import { AskId, RoleId, TendyId, type RoleInfo, type WorkState } from "../../protocol/src/index"
import { fixture } from "./fake"
import { activityOf, boardOf, faceOf, offeredFirstOf, type Activity, type Face } from "./index"

const SINCE = "2026-11-11T11:00:00Z"

describe("a face", () => {
  const cases: readonly (readonly [string, WorkState, Face])[] = [
    ["working", { kind: "working", verb: "reading" }, { state: "working", dot: "none", pose: "working", word: "working" }],
    ["waiting on the person", { kind: "waitingOnYou", ask: AskId.spelled("ask-1"), since: SINCE }, { state: "needs", dot: "you", pose: "attentive", word: "needs you" }],
    ["stalled under an hour", { kind: "stalled", silentFor: 18 * 60_000 }, { state: "idle", dot: "stall", pose: "quiet", word: "silent 18 min" }],
    ["stalled for hours", { kind: "stalled", silentFor: 150 * 60_000 }, { state: "idle", dot: "stall", pose: "quiet", word: "silent 2 h" }],
    ["waiting for a step", { kind: "waits", forStep: "spec" }, { state: "idle", dot: "none", pose: "quiet", word: "waits for spec" }],
    ["idle", { kind: "idle" }, { state: "idle", dot: "none", pose: "quiet", word: "idle" }],
    ["stopped by the daemon", { kind: "stoppedByDaemon", revival: { kind: "untried" } }, { state: "idle", dot: "none", pose: "quiet", word: "interrupted by a restart" }],
    ["stopped by the daemon, its revival refused", { kind: "stoppedByDaemon", revival: { kind: "refused", why: "its role is gone" } }, { state: "idle", dot: "none", pose: "quiet", word: "not revived after a restart" }],
    ["held for an agent", { kind: "held", until: { kind: "checking" } }, { state: "idle", dot: "none", pose: "quiet", word: "waiting for an agent" }],
  ]

  cases.forEach(([name, state, face]) => {
    test(`resolves ${name}`, () => {
      expect(faceOf(state)).toEqual(face)
    })
  })
})

describe("what a Tendy is doing", () => {
  const of = (id: string) => activityOf(fixture(), TendyId.spelled(id))

  test("a turn in flight is working, a silent, held or cut Tendy is stuck, and every other is resting", () => {
    expect([of("t-moss"), of("t-ember"), of("t-dusk-otter"), of("t-quiet-heron"), of("t-tidal-wren")]).toEqual(["working", "stuck", "resting", "resting", "resting"])
    const turned = (state: WorkState): Activity => {
      const data = fixture()
      const otter = TendyId.spelled("t-dusk-otter")
      return activityOf({ tendies: data.tendies.map((tendy) => (tendy.id === otter ? { ...tendy, state } : tendy)) }, otter)
    }
    expect([turned({ kind: "stalled", silentFor: 18 * 60_000 }), turned({ kind: "held", until: { kind: "checking" } }), turned({ kind: "stoppedByDaemon", revival: { kind: "untried" } })]).toEqual(["stuck", "stuck", "stuck"])
  })

  test("a Tendy whose helper is at work is working, whatever it is itself", () => {
    expect([of("t-fern"), of("t-reed")]).toEqual(["working", "resting"])
  })
})

describe("the role Start a Tendy offers first", () => {
  const role = (id: string, offeredFirst: boolean, pickable: boolean): RoleInfo => ({ id: RoleId.spelled(id), name: id, palette: "role-1", offeredFirst, pickable, worksIn: "folder" })

  test("is the one pickable role that says so, wherever it sits; none is offered first when no pickable role says it, or when two do", () => {
    expect([
      offeredFirstOf([role("fixer", false, true), role("planner", true, true), role("reviewer", false, true)]),
      offeredFirstOf([role("planner", true, false), role("fixer", false, true)]),
      offeredFirstOf([role("planner", true, true), role("builder", true, true)]),
      offeredFirstOf([]),
    ]).toEqual([RoleId.spelled("planner"), null, null, null])
  })
})

describe("the board a subject opens", () => {
  const data = fixture()

  test("Home opens the board of the one Tendy with no parent", () => {
    expect(boardOf(data, { kind: "home" })).toBe(data.tendies.find((tendy) => tendy.parent === null)!.board)
  })

  test("a Tendy opens its own board", () => {
    const tendy = data.tendies[1]!
    expect(boardOf(data, { kind: "tendy", tendy: tendy.id })).toBe(tendy.board)
  })

  test("a Tendy the data does not hold, and Settings, open nothing", () => {
    expect(boardOf(data, { kind: "tendy", tendy: TendyId.spelled("t-gone") })).toBeNull()
    expect(boardOf(data, { kind: "settings" })).toBeNull()
  })
})
