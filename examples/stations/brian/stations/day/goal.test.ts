import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
import { describe, expect, test } from "bun:test"

import { attachGoal, createGoal, goalOf, reviseGoal } from "./goal"
import { planRow, toLater } from "./later"
import { decodeState, EMPTY_STATE, encodeState } from "./memory"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const block = (id: string) => ({ id, name: { kind: "text" as const, line: id, isResolving: false }, start: at("13:00"), end: at("14:00"), reason: "", repository: "tend" })

describe("independent Goals", () => {
  test("several Goals can belong to the same repository and each keeps its own revisions", () => {
    const first = createGoal([], { id: "g-one", line: "Make Day useful", repository: "tend", at: at("09:00") })
    const two = createGoal(first, { id: "g-two", line: "Reduce review time", repository: "tend", at: at("09:05") })
    const revised = reviseGoal(two, "g-one", "Make Day useful every morning", at("10:00"))
    expect(revised.map((goal) => [goal.id, goal.line, goal.revision])).toEqual([["g-one", "Make Day useful every morning", 2], ["g-two", "Reduce review time", 1]])
    expect(goalOf(revised, "g-one")?.history.map((entry) => entry.line)).toEqual(["Make Day useful", "Make Day useful every morning"])
    expect(goalOf(revised, "g-two")?.history.map((entry) => entry.line)).toEqual(["Reduce review time"])
  })

  test("any number of blocks can share one Goal; each block has at most one and its attachment is undoable", () => {
    const goals = createGoal([], { id: "g-one", line: "Make Day useful", repository: "tend", at: at("09:00") })
    const initial = { ...EMPTY_STATE, goals, blocks: [block("a"), block("b")] }
    const one = attachGoal(initial, "a", "g-one", at("10:00"))
    const both = attachGoal(one, "b", "g-one", at("10:01"))
    expect(both.blocks.map((entry) => entry.goalId)).toEqual(["g-one", "g-one"])
    const undone = steppedState(both, stepOf(both.undo, "undo"), at("10:02"), testIds)
    expect(undone.blocks.map((entry) => entry.goalId)).toEqual(["g-one", undefined])
    expect(attachGoal(both, "a", null, at("10:03")).blocks[0]!.goalId).toBeUndefined()
    expect(() => attachGoal(initial, "a", "g-missing", at("10:00"))).toThrow("There is no Goal g-missing to attach.")
  })

  test("Goals and block attachments survive a save and restart", () => {
    const goals = createGoal([], { id: "g-one", line: "Make Day useful", repository: "tend", at: at("09:00") })
    const attached = attachGoal({ ...EMPTY_STATE, goals, blocks: [block("a")] }, "a", "g-one", at("10:00"))
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(attached)))).goals).toEqual(goals)
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(attached)))).blocks[0]!.goalId).toBe("g-one")
  })

  test("a stored Goal id is unique and an attached block must name one that stands", () => {
    const goals = createGoal([], { id: "g-one", line: "Make Day useful", at: at("09:00") })
    const written = encodeState({ ...EMPTY_STATE, goals, blocks: [{ ...block("a"), goalId: "g-one" }] })
    expect(() => decodeState({ ...written, goals: [written.goals[0], written.goals[0]] })).toThrow("day.json holds two Goals with id g-one.")
    expect(() => decodeState({ ...written, blocks: [{ ...written.blocks[0]!, goalId: "g-missing" }] })).toThrow("Block a names a Goal g-missing that is not in day.json.")
  })

  test("a block keeps its Goal when moved through Later and planned again", () => {
    const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
    const goals = createGoal([], { id: "g-one", line: "Make Day useful", repository: "tend", at: at("09:00") })
    const attached = attachGoal({ ...EMPTY_STATE, goals, blocks: [block("a")] }, "a", "g-one", at("10:00"))
    const moved = toLater(attached, "a", at("10:05"))
    expect(moved.state.later[0]!.goalId).toBe("g-one")
    const restored = decodeState(JSON.parse(JSON.stringify(encodeState(moved.state))))
    const planned = planRow(restored, "a", { start: at("09:00"), end: at("17:00") }, clock, at("11:00"))
    expect(planned.state.blocks[0]!.goalId).toBe("g-one")
  })
})
