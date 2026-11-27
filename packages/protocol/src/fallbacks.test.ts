import { describe, expect, test } from "bun:test"

import { mapOfLadder, type FallbackMap, type KeptLadder, type Line } from "./fallbacks"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId } from "./ids"
import { REST, type Picked, type PickedCredential } from "./picks"

const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("pi")
const home = (name: string): PickedCredential => ({ kind: "home", name })
const route = (program: ProgramName, credential: PickedCredential, model: string | null): Picked => ({ program, credential, model: model === null ? null : ModelId.spelled(model), effort: null })
const same = (a: Picked, b: Picked): boolean => JSON.stringify(a) === JSON.stringify(b)

const one = route(CLAUDE, home("one"), null)
const two = route(CLAUDE, home("two"), "opus")
const three = route(PI, { kind: "own" }, "acme/large")

const ladder = (rungs: readonly Picked[], change: Partial<KeptLadder<PickedCredential>>): KeptLadder<PickedCredential> => ({
  name: LadderName.spelled("main"),
  rungs,
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves: [REST],
  ...change,
})

const card = (id: string): CardId => CardId.spelled(id)
const line = (from: string, on: Line["on"], to: string, back: Line["back"]): Line => ({ from: card(from), on, to: card(to), back })
const routes = (map: FallbackMap<PickedCredential>): readonly (readonly [string, Picked])[] => map.cards.map((one) => [one.id, one.route] as const)

describe("a ladder read as a fallback map", () => {
  test("keeps its name and the roles it serves, each rung a card in order, the first rung the start", () => {
    const map = mapOfLadder(ladder([one, two, three], { serves: [RoleId.spelled("builder"), REST] }), same)
    expect([map.name, map.serves, map.start]).toEqual([LadderName.spelled("main"), [RoleId.spelled("builder"), REST], card("rung-1")])
    expect(routes(map)).toEqual([["rung-1", one], ["rung-2", two], ["rung-3", three]])
  })

  test("joins each rung to the next on any refusal, coming back when it frees if the ladder goes back on the reset, staying if not", () => {
    expect(mapOfLadder(ladder([one, two, three], {}), same).lines).toEqual([line("rung-1", "any-refusal", "rung-2", "whenFree"), line("rung-2", "any-refusal", "rung-3", "whenFree")])
    expect(mapOfLadder(ladder([one, two], { returnOnReset: false }), same).lines).toEqual([line("rung-1", "any-refusal", "rung-2", "stays")])
  })

  test("that writes a handoff on a warning has a warned line from each rung to the next and from the last to the first", () => {
    expect(mapOfLadder(ladder([one, two, three], { onWarning: "handOff" }), same).lines.filter((one) => one.on === "warned")).toEqual([
      line("rung-1", "warned", "rung-2", "whenFree"),
      line("rung-2", "warned", "rung-3", "whenFree"),
      line("rung-3", "warned", "rung-1", "whenFree"),
    ])
  })

  test("gives its refusal fallback a card per rung on that rung's own account, one card for a route two rungs share, a line on a refused request with the fallback's back", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: Effort.spelled("high"), back: "nextMessage" } as const
    const map = mapOfLadder(ladder([one, two, one], { onRefusal: careful }), same)
    expect(routes(map).slice(3)).toEqual([
      ["refusal-1", { ...one, model: careful.model, effort: careful.effort }],
      ["refusal-2", { ...two, model: careful.model, effort: careful.effort }],
    ])
    expect(map.lines.filter((one) => one.on === "content-refused")).toEqual([
      line("rung-1", "content-refused", "refusal-1", "nextMessage"),
      line("rung-2", "content-refused", "refusal-2", "nextMessage"),
      line("rung-3", "content-refused", "refusal-1", "nextMessage"),
    ])
  })

  test("points a refusal fallback equal to a rung at that rung, even its own", () => {
    const toTwo = { program: CLAUDE, credential: home("two"), model: ModelId.spelled("opus"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one, two], { onRefusal: toTwo }), same)
    expect(routes(map).map(([id]) => id)).toEqual(["rung-1", "rung-2"])
    expect(map.lines.filter((one) => one.on === "content-refused")).toEqual([line("rung-1", "content-refused", "rung-2", "stays"), line("rung-2", "content-refused", "rung-2", "stays")])
  })

  test("that hands off and has a refusal fallback hands off from each refusal card back to its rung", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one], { onWarning: "handOff", onRefusal: careful }), same)
    expect(map.lines).toEqual([line("rung-1", "content-refused", "refusal-1", "stays"), line("refusal-1", "warned", "rung-1", "whenFree")])
  })

  test("with no rung has no card and no start", () => {
    expect(mapOfLadder(ladder([], {}), same)).toEqual({ name: LadderName.spelled("main"), serves: [REST], start: null, cards: [], lines: [] })
  })

  test("places its rungs down the first column and each refusal card beside its first rung", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one, two], { onRefusal: careful }), same)
    expect(map.cards.map((one) => one.at)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 128 },
      { x: 192, y: 0 },
      { x: 192, y: 128 },
    ])
  })
})
