import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { chainOf, fallbackMapCodec, keptMapOf, mapOfLadder, type FallbackMap, type KeptLadder, type Line } from "./fallbacks"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId } from "./ids"
import { pickedCredential, REST, type Picked, type PickedCredential } from "./picks"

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
const drawn = (map: FallbackMap<PickedCredential>): readonly string[] => map.lines.map((one) => `${one.from} ${one.on} ${one.to}`)
const drawnFrom = (map: FallbackMap<PickedCredential>, from: string): readonly string[] => drawn(map).filter((one) => one.startsWith(`${from} `))
const routes = (map: FallbackMap<PickedCredential>): readonly (readonly [string, Picked])[] => map.cards.map((one) => [one.id, one.route] as const)

describe("a ladder read as a fallback map", () => {
  test("keeps its name and the roles it serves, each rung a card in order, the first rung the start", () => {
    const map = mapOfLadder(ladder([one, two, three], { serves: [RoleId.spelled("builder"), REST] }), same)
    expect([map.name, map.serves, map.start]).toEqual([LadderName.spelled("main"), [RoleId.spelled("builder"), REST], card("rung-1")])
    expect(routes(map)).toEqual([["rung-1", one], ["rung-2", two], ["rung-3", three]])
  })

  test("joins each rung to the next on any refusal and each below the first back to it, so a refused Tendy tries from the top as the ladder did", () => {
    expect(drawn(mapOfLadder(ladder([one, two, three], { returnOnReset: false }), same))).toEqual(["rung-1 any-refusal rung-2", "rung-2 any-refusal rung-1", "rung-2 any-refusal rung-3", "rung-3 any-refusal rung-1"])
  })

  test("that goes back on the reset draws a line back from each rung to every rung above it, best first; one that stays draws none", () => {
    const map = mapOfLadder(ladder([one, two, three], {}), same)
    expect(drawn(map).filter((one) => one.includes("free-again"))).toEqual(["rung-2 free-again rung-1", "rung-3 free-again rung-1", "rung-3 free-again rung-2"])
    expect(drawn(mapOfLadder(ladder([one, two], { returnOnReset: false }), same)).some((one) => one.includes("free-again"))).toBe(false)
  })

  test("draws no line back from a rung to a rung on its own account, nor past one: a ladder ranks accounts", () => {
    const sonnet = route(CLAUDE, home("one"), "sonnet")
    expect(drawnFrom(mapOfLadder(ladder([one, three, sonnet], {}), same), "rung-3").filter((one) => one.includes("free-again"))).toEqual([])
  })

  test("that writes a handoff on a warning has a warned line from each rung to the next, and from each below the first back to it", () => {
    expect(drawn(mapOfLadder(ladder([one, two, three], { onWarning: "handOff" }), same)).filter((one) => one.includes("warned"))).toEqual([
      "rung-1 warned rung-2",
      "rung-2 warned rung-1",
      "rung-2 warned rung-3",
      "rung-3 warned rung-1",
    ])
  })

  test("gives its refusal fallback a card per rung on that rung's own account, one card for a route two rungs share; coming back on the next message is a line back to the first rung", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: Effort.spelled("high"), back: "nextMessage" } as const
    const map = mapOfLadder(ladder([one, two, one], { onRefusal: careful }), same)
    expect(routes(map).slice(3)).toEqual([
      ["refusal-1", { ...one, model: careful.model, effort: careful.effort }],
      ["refusal-2", { ...two, model: careful.model, effort: careful.effort }],
    ])
    expect(drawn(map).filter((one) => one.startsWith("rung") && one.includes("content-refused"))).toEqual(["rung-1 content-refused refusal-1", "rung-2 content-refused refusal-2", "rung-3 content-refused refusal-1"])
    expect(drawnFrom(map, "refusal-1")).toEqual(["refusal-1 any-refusal rung-1", "refusal-1 next-message rung-1", "refusal-1 content-refused refusal-1"])
  })

  test("whose refusal fallback stays draws no line back from it", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    expect(drawnFrom(mapOfLadder(ladder([one], { onRefusal: careful }), same), "refusal-1")).toEqual(["refusal-1 any-refusal rung-1", "refusal-1 content-refused refusal-1"])
  })

  test("points a refusal fallback equal to a rung at that rung, even its own", () => {
    const toTwo = { program: CLAUDE, credential: home("two"), model: ModelId.spelled("opus"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one, two], { onRefusal: toTwo }), same)
    expect(routes(map).map(([id]) => id)).toEqual(["rung-1", "rung-2"])
    expect(drawn(map).filter((one) => one.includes("content-refused"))).toEqual(["rung-1 content-refused rung-2", "rung-2 content-refused rung-2"])
  })

  test("that hands off and has a refusal fallback hands off from each refusal card back to its rung", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one], { onWarning: "handOff", onRefusal: careful }), same)
    expect(drawn(map)).toEqual(["rung-1 content-refused refusal-1", "refusal-1 any-refusal rung-1", "refusal-1 warned rung-1", "refusal-1 content-refused refusal-1"])
  })

  test("with no rung has no card and no start", () => {
    expect(mapOfLadder(ladder([], {}), same)).toEqual({ name: LadderName.spelled("main"), serves: [REST], start: null, cards: [], lines: [] })
  })

  test("places its rungs down the first column and each refusal card beside its first rung", () => {
    const careful = { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "stay" } as const
    const map = mapOfLadder(ladder([one, two], { onRefusal: careful }), same)
    expect(map.cards.map((one) => one.at)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 160 },
      { x: 184, y: 0 },
      { x: 184, y: 160 },
    ])
  })
})

describe("a kept fallback map", () => {
  const codec = fallbackMapCodec(pickedCredential, same)
  const ROUTE = { program: "pi", credential: { kind: "own" }, model: null, effort: null }
  const MAP = {
    name: "main",
    serves: ["rest"],
    start: "a",
    cards: [
      { id: "a", route: ROUTE, at: { x: 0, y: 0 } },
      { id: "b", route: { ...ROUTE, model: "acme/large" }, at: { x: 184, y: 0 } },
      { id: "c", route: { ...ROUTE, program: "claude-code" }, at: { x: 368, y: 0 } },
    ],
    lines: [
      { from: "a", on: "rate-limited", to: "b" },
      { from: "a", on: "content-refused", to: "a" },
      { from: "b", on: "spent", to: "c" },
      { from: "b", on: "next-message", to: "a" },
      { from: "c", on: "free-again", to: "a" },
    ],
  }
  const why = (value: unknown): string => {
    const read = decodeWith(codec, value)
    return read.kind === "refused" ? read.why : "read"
  }
  const withLine = (line: { readonly from: string; readonly on: string; readonly to: string }): unknown => ({ ...MAP, lines: [...MAP.lines, line] })

  test("reads as written, a line to its own card and lines back included", () => {
    expect(decodeWith(codec, MAP)).toEqual({ kind: "decoded", value: MAP as never })
  })

  test("is refused in words naming the card or the line: two cards with one name, a line to a card it lacks, a start it lacks, no start with cards, a line twice, a place that is not whole, a condition there is not", () => {
    expect([
      why({ ...MAP, cards: [MAP.cards[0], { ...MAP.cards[1], id: "a" }, MAP.cards[2]] }),
      why({ ...MAP, lines: [{ from: "a", on: "spent", to: "z" }] }),
      why({ ...MAP, start: "z" }),
      why({ ...MAP, start: null }),
      why({ ...MAP, lines: [MAP.lines[0], MAP.lines[0]] }),
      why({ ...MAP, cards: [{ ...MAP.cards[0], at: { x: 1.5, y: 0 } }, MAP.cards[1], MAP.cards[2]] }),
      why({ ...MAP, lines: [{ from: "a", on: "tired", to: "b" }] }),
    ]).toEqual([
      "value: two cards are named a: give each its own name",
      "value: the line from a on spent goes to z, a card this map does not have",
      "value: it starts on z, a card this map does not have",
      "value: a map with cards starts on one of them",
      "value: the line from a on rate-limited to b is there twice",
      "value.cards[0].at.x must be a non-negative integer",
      "value.lines[0].on is unknown",
    ])
  })

  test("is refused for a line back to its own card, to a card no Tendy passes on its way there, or waiting on the account it is already on", () => {
    expect([
      why(withLine({ from: "b", on: "free-again", to: "b" })),
      why(withLine({ from: "b", on: "next-message", to: "c" })),
      why(withLine({ from: "a", on: "free-again", to: "b" })),
      why(withLine({ from: "b", on: "free-again", to: "a" })),
    ]).toEqual([
      "value: the line back from b goes to b itself: a line back goes up to a card the Tendy came by",
      "value: the line back from b goes to c, which a Tendy does not pass on its way to b: a line back goes up to a card the Tendy came by",
      "value: the line back from a goes to b, which a Tendy does not pass on its way to a: a line back goes up to a card the Tendy came by",
      "value: the line back from b to a waits for a's account to be free again, but b is on that account already",
    ])
  })

  test("takes a line back to a card passed on one way there though the walk reaches it later", () => {
    const around = { ...MAP, lines: [{ from: "a", on: "rate-limited", to: "b" }, { from: "a", on: "spent", to: "c" }, { from: "c", on: "spent", to: "b" }, { from: "b", on: "free-again", to: "c" }] }
    expect(why(around)).toBe("read")
  })

  test("with no card starts nowhere", () => {
    expect(why({ ...MAP, start: null, cards: [], lines: [] })).toBe("read")
  })
})

describe("a chain of routes", () => {
  test("is a map starting on the first, each going to the next on any refusal and drawn back up when the one above is free again", () => {
    const map = chainOf(LadderName.spelled("main"), [one, two], [REST], same)
    expect([map.start, routes(map), drawn(map)]).toEqual([card("rung-1"), [["rung-1", one], ["rung-2", two]], ["rung-1 any-refusal rung-2", "rung-2 any-refusal rung-1", "rung-2 free-again rung-1"]])
  })
})

describe("a kept item", () => {
  const read = keptMapOf(pickedCredential, same)
  const LADDER = { name: "main", rungs: [{ program: "pi", credential: { kind: "own" }, model: null, effort: null }], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }

  test("with rungs reads as its ladder's map, and one with cards reads as written", () => {
    const ladderRead = read(LADDER)
    expect(ladderRead.kind === "decoded" ? [ladderRead.value.start, ladderRead.value.cards.length, ladderRead.value.lines] : ladderRead).toEqual([card("rung-1"), 1, []])
    expect(read({ name: "drawn", serves: [], start: null, cards: [], lines: [] }).kind).toBe("decoded")
  })

  test("kept with its way back written on a line reads with that way drawn as a line back", () => {
    const kept = read({ name: "kept", serves: [], start: "a", cards: [{ id: "a", route: LADDER.rungs[0], at: { x: 0, y: 0 } }, { id: "b", route: { ...LADDER.rungs[0], program: "claude-code" }, at: { x: 0, y: 160 } }], lines: [{ from: "a", on: "overloaded", to: "b", back: "whenFree" }] })
    expect(kept.kind === "decoded" ? drawn(kept.value) : kept).toEqual(["a overloaded b", "b any-refusal a", "b free-again a"])
  })

  test("that reads as neither is refused in the words of the shape it claims", () => {
    expect(read({ ...LADDER, onWarning: "compact" })).toEqual({ kind: "refused", why: "value.onWarning is unknown" })
    expect(read({ name: "drawn", serves: [], start: "a", cards: [], lines: [] })).toEqual({ kind: "refused", why: "value: it starts on a, a card this map does not have" })
  })
})
