import { describe, expect, test } from "bun:test"

import { BuildId, RoleId, TendyId, type Answer } from "../../protocol/src/index"
import { fakeWorld } from "../../world/src/fake"
import { localMachine } from "../../world/src/index"
import { doneAll } from "./answers"
import { ListenerId } from "./ids"
import { personCaller, toolkitCaller, type Caller, type MadeBy } from "./ports"
import { GIVEN_BY_A_TENDY, openTend, parsePlace, PLACES, placeWords, type Host, type Store, type Tend } from "./tend"

describe("a start's place", () => {
  test("reads inside and beside, and nothing else", () => {
    expect([...PLACES, "Inside", "below", ""].map(parsePlace)).toEqual(["inside", "beside", null, null, null])
  })

  test("words for a place that is neither name both", () => {
    expect(placeWords("below")).toBe('a start\'s place is inside or beside, not "below": inside starts the Tendy in your own garden, beside starts it next to you in the garden you stand in')
  })

  test("a start and a start under a key name their place: without one they do not compile", () => {
    const unplaced = (tend: Tend) => [
      // @ts-expect-error
      tend.start("planner", "Plan the week."),
      // @ts-expect-error
      tend.startOnce("week", "planner", "Plan the week."),
      // @ts-expect-error
      tend.start("planner", "Plan the week.", "below"),
    ]
    expect(typeof unplaced).toBe("function")
  })
})

describe("a Tend", () => {
  test("takes a role for its caller alone: takeRole names a role and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.takeRole("fixer", "t-other")
    expect(typeof another).toBe("function")
  })

  test("leaves a result for its caller alone: leaveResult names an outcome and words and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.leaveResult("approved", "fine", "t-other")
    expect(typeof another).toBe("function")
  })

  test("hands no work to a role: there is no handOff to call", () => {
    const handing = (tend: Tend) =>
      // @ts-expect-error
      tend.handOff("reviewer", { title: "Review the shelf", brief: "Read it.", report: null })
    expect(typeof handing).toBe("function")
  })
})

describe("a give", () => {
  const TENDY = TendyId.spelled("t-quiet-heron")
  const ROLE = RoleId.spelled("builder")
  const store: Store = { get: async () => null, put: async () => ({ kind: "written" }), remove: async () => ({ kind: "written" }), keys: async () => [], update: async () => ({ kind: "written" }) }
  const asked: string[] = []
  const host = new Proxy({} as Host, {
    get: (_target, verb) => (_tend: Tend, path: string, label: string | null) => {
      asked.push(`${String(verb)} ${path} ${String(label)}`)
      return Promise.resolve(doneAll({ id: "g-1", name: "sheet.csv", bytes: 4 }))
    },
  })
  const tendy: Caller = { kind: "tendy", who: { kind: "tendy", tendy: TENDY }, role: ROLE, garden: TENDY }
  const opened = (caller: Caller, madeBy: MadeBy): Tend => openTend({ host, caller, madeBy, machine: localMachine(), build: BuildId.spelled("test.1"), world: fakeWorld(0).world, store, allowed: [], toolkit: null }).tend

  test("is a Tendy's own call: a listener's hand, the person and a toolkit's own hand are refused in words, and only the Tendy's reaches the daemon", async () => {
    const refusedOf = (answer: Answer): string => (answer.kind === "refused" ? `${answer.refusal.kind.kind}: ${answer.refusal.why}` : answer.kind)
    const listener = ListenerId.spelled("watch")
    expect(refusedOf(await opened(tendy, { kind: "listener", listener }).give("/work/sheet.csv", null))).toBe(`denied: ${GIVEN_BY_A_TENDY}`)
    expect(refusedOf(await opened(tendy, { kind: "written", listener }).give("/work/sheet.csv", null))).toBe(`denied: ${GIVEN_BY_A_TENDY}`)
    expect(refusedOf(await opened(personCaller(TENDY), { kind: "caller" }).give("/work/sheet.csv", null))).toBe(`denied: ${GIVEN_BY_A_TENDY}`)
    expect(refusedOf(await opened(toolkitCaller(TENDY), { kind: "caller" }).give("/work/sheet.csv", null))).toBe(`denied: ${GIVEN_BY_A_TENDY}`)
    expect(asked).toEqual([])
    expect((await opened(tendy, { kind: "caller" }).give("/work/sheet.csv", "The numbers")).kind).toBe("done")
    expect(asked).toEqual(["give /work/sheet.csv The numbers"])
  })
})
