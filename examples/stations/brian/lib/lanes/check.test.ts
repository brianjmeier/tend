import { describe, expect, test } from "bun:test"

import { blindSpotsOf, check, movedPathsOf, pinnedReadsOf, statesOf, type Model } from "../rules-engine/check"
import { decide, rule, wait } from "../rules-engine/rules"

type Ticket = { owed: boolean; handled: boolean; muted: boolean; since: boolean }
type Subject = { facts: { owed: boolean; pinned: string }; memory: { handled: boolean; muted: boolean } }

const SPACE = { owed: [false, true], handled: [false, true], muted: [false, true], since: [false, true] } as const
const model: Model<Ticket, Subject> = {
  space: SPACE,
  isPossible: (state) => state.handled || !state.since,
  concrete: (state) => ({ facts: { owed: state.owed, pinned: "always" }, memory: { handled: state.handled, muted: state.muted } }),
}

const isOwed = rule<Subject>("isOwed", "nothing owed", (subject) => subject.facts.owed)
const isNotMuted = wait<Subject>("isNotMuted", "muted", (subject) => !subject.memory.muted)
const isNotHandled = rule<Subject>("isNotHandled", "handled", (subject) => !subject.memory.handled)
const isPinnedAsAlways = rule<Subject>("isPinnedAsAlways", "pinned moved", (subject) => subject.facts.pinned === "always")
const LANE = [isOwed, isNotMuted, isNotHandled]

describe("a decision", () => {
  test("starts where every rule holds, else names the first that refuses", () => {
    expect(decide(LANE, { facts: { owed: true, pinned: "" }, memory: { handled: false, muted: false } }, "me")).toEqual({ kind: "start" })
    expect(decide(LANE, { facts: { owed: true, pinned: "" }, memory: { handled: true, muted: true } }, "me")).toEqual({ kind: "refused", rule: isNotMuted })
  })
})

describe("the states", () => {
  test("are every combination of the dimensions' values, each once", () => {
    const states = [...statesOf(SPACE)]
    expect(states).toHaveLength(16)
    expect(new Set(states.map((state) => JSON.stringify(state))).size).toBe(16)
  })
})

describe("a property", () => {
  test("names every possible state that breaks it, with why", () => {
    const [verdict] = check(model, [{
      name: "no silent stall",
      violation: (state, subject) => {
        const decision = decide(LANE, subject, "me")
        return state.owed && state.since && decision.kind === "refused" && decision.rule.name === "isNotHandled" ? "handled, though owed since" : null
      },
    }])
    expect(verdict!.checked).toBe(12)
    expect(verdict!.violations).toEqual([{ state: { owed: true, handled: true, muted: false, since: true }, why: "handled, though owed since" }])
  })
})

describe("a blind spot", () => {
  test("is two states the property needs decided apart that reach the rules as one subject", () => {
    const blind = blindSpotsOf(model, (state) => {
      if (!state.owed || state.muted || !state.handled) return "either"
      return state.since ? "start" : "hold"
    }, (subject) => JSON.stringify(subject))
    expect(blind).toEqual([{ starts: { owed: true, handled: true, muted: false, since: true }, holds: { owed: true, handled: true, muted: false, since: false } }])
  })
})

describe("fidelity", () => {
  test("a rule that reads a field no dimension moves is named with the field", () => {
    const states = [...statesOf(SPACE)].filter(model.isPossible)
    const moved = movedPathsOf(model, states, (subject) => subject)
    const reads = new Map([
      [isOwed.name, new Set(["facts.owed"])],
      [isNotMuted.name, new Set(["memory.muted"])],
      [isNotHandled.name, new Set(["memory.handled"])],
      [isPinnedAsAlways.name, new Set(["facts.pinned"])],
    ])
    expect([...moved].sort()).toEqual(["facts.owed", "memory.handled", "memory.muted"])
    expect(Object.fromEntries(pinnedReadsOf(reads, moved))).toEqual({ isPinnedAsAlways: ["facts.pinned"] })
  })
})
