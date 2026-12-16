import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { fallbacksCodec, fallbacksOfMaps, type AccountStep, type Fallbacks } from "./fallback-lists"
import { accountCardWords, pairOfLadder, type AccountsMap, type FallbackItem, type ModelsMap } from "./fallback-maps"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId } from "./ids"
import { credentialWords, pickedCredential, REST, samePicked, type PickedCredential } from "./picks"

const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("pi")
const MAIN = LadderName.spelled("main")
const home = (name: string): PickedCredential => ({ kind: "home", name })
const OWN: PickedCredential = { kind: "own" }
const id = (name: string): CardId => CardId.spelled(name)
const big = { kind: "model", model: ModelId.spelled("big") } as const
const small = { kind: "model", model: ModelId.spelled("small") } as const
const shown = (step: AccountStep<PickedCredential>): string => `${step.program} · ${credentialWords(step.credential)}`
const codec = fallbacksCodec(pickedCredential, samePicked, shown)
const cardWords = (card: AccountsMap<PickedCredential>["cards"][number]): string => accountCardWords(card, card.program)

const kept: Fallbacks<PickedCredential> = {
  kind: "fallbacks",
  name: MAIN,
  applies: { kind: "everything" },
  accounts: [
    { program: CLAUDE, credential: home("team"), serves: { kind: "listed" } },
    { program: CLAUDE, credential: home("personal"), serves: { kind: "listed" } },
    { program: PI, credential: OWN, serves: { kind: "only", models: [{ kind: "default" }] } },
  ],
  models: [
    { target: big, effort: Effort.spelled("high") },
    { target: small, effort: null },
  ],
  comeBack: true,
  nearlySpent: "stay",
}

const accountsMap = (change: Partial<AccountsMap<PickedCredential>>): AccountsMap<PickedCredential> => ({
  kind: "accounts",
  name: MAIN,
  applies: { kind: "everything" },
  start: id("a"),
  cards: [
    { id: id("a"), program: CLAUDE, credential: home("team"), serves: [big], restore: true, at: { x: 0, y: 0 } },
    { id: id("b"), program: CLAUDE, credential: home("personal"), serves: [big, small], restore: true, at: { x: 0, y: 1 } },
    { id: id("c"), program: PI, credential: OWN, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 2 } },
  ],
  lines: [
    { from: id("a"), on: "any-refusal", to: id("b") },
    { from: id("b"), on: "any-refusal", to: id("a") },
    { from: id("b"), on: "any-refusal", to: id("c") },
    { from: id("c"), on: "any-refusal", to: id("a") },
  ],
  ...change,
})

const modelsMap = (change: Partial<ModelsMap>): ModelsMap => ({
  kind: "models",
  name: MAIN,
  applies: { kind: "everything" },
  start: id("big"),
  cards: [
    { id: id("big"), target: big, effort: null, at: { x: 0, y: 0 } },
    { id: id("small"), target: small, effort: null, at: { x: 0, y: 1 } },
  ],
  lines: [{ from: id("big"), on: "security-blocker", to: id("small") }],
  ...change,
})

describe("fallbacks kept as two lists", () => {
  test("read back as they were written", () => {
    expect(decodeWith(codec, JSON.parse(JSON.stringify(kept)))).toEqual({ kind: "decoded", value: kept })
  })

  test("are refused, in words naming the step, when one account or one model is listed twice, or an account serves nothing", () => {
    const twice = { ...kept, accounts: [...kept.accounts, kept.accounts[1]!] }
    const model = { ...kept, models: [...kept.models, kept.models[1]!] }
    const none = { ...kept, accounts: [{ ...kept.accounts[0]!, serves: { kind: "only", models: [] } }] }
    expect([decodeWith(codec, twice), decodeWith(codec, model), decodeWith(codec, none)].map((one) => (one.kind === "refused" ? one.why : one.kind))).toEqual([
      "value: the fallbacks main list claude-code · account personal twice",
      "value: the fallbacks main list small · default effort twice",
      "value: claude-code · account team on the fallbacks main serves no model: let it serve what its program lists, or name one",
    ])
  })
})

describe("the maps kept today, read as lists", () => {
  test("an Accounts map and a Models map that are chains read as one item, exactly, each card keeping the models it was ticked to serve", () => {
    const read = fallbacksOfMaps([accountsMap({}), modelsMap({})], cardWords)
    expect(read).toEqual({
      inexact: [],
      fallbacks: [
        {
          kind: "fallbacks",
          name: MAIN,
          applies: { kind: "everything" },
          accounts: [
            { program: CLAUDE, credential: home("team"), serves: { kind: "only", models: [big] } },
            { program: CLAUDE, credential: home("personal"), serves: { kind: "only", models: [big, small] } },
            { program: PI, credential: OWN, serves: { kind: "only", models: [{ kind: "default" }] } },
          ],
          models: [
            { target: big, effort: null },
            { target: small, effort: null },
          ],
          comeBack: true,
          nearlySpent: "stay",
        },
      ],
    })
  })

  test("each change of routing the lists make is said, as what the map did and what the lists do", () => {
    const [a, b, c] = [id("a"), id("b"), id("c")]
    const staying = accountsMap({}).cards.map((card) => ({ ...card, restore: false }))
    const lastStays = accountsMap({ lines: accountsMap({}).lines.filter((line) => line.from !== c) })
    const warnedBack = accountsMap({ cards: staying, lines: [...accountsMap({}).lines, { from: a, on: "warned", to: c }, { from: b, on: "warned", to: a }, { from: c, on: "warned", to: a }] })
    const branched = accountsMap({ cards: staying, lines: [...accountsMap({}).lines.filter((line) => line.from !== a), { from: a, on: "five-hour", to: b }, { from: a, on: "any-refusal", to: c }] })
    const someBack = accountsMap({ cards: accountsMap({}).cards.map((card) => ({ ...card, restore: card.id !== a })) })
    const tiny = { id: id("tiny"), target: { kind: "default" }, effort: null, at: { x: 0, y: 2 } } as const
    const added = modelsMap({ cards: [tiny, ...modelsMap({}).cards], lines: [{ from: id("big"), on: "security-blocker", to: id("small") }, { from: id("small"), on: "security-blocker", to: id("tiny") }] })
    const skipping = modelsMap({ cards: [...modelsMap({}).cards, tiny], lines: [{ from: id("big"), on: "security-blocker", to: id("tiny") }] })
    const notes = (map: FallbackItem<PickedCredential>): readonly string[] => fallbacksOfMaps([map], cardWords).inexact
    expect([lastStays, warnedBack, branched, someBack, added, skipping].map(notes)).toEqual([
      ["the Accounts map main, leaving pi · The machine's own sign-in on any limit or error, tries no other account: on the lists it tries every other account from the top, claude-code · account team, claude-code · account personal"],
      ["the Accounts map main, nearly at a limit on claude-code · account team, moves on to pi · The machine's own sign-in: on the lists moving on is one switch, now on, so it moves to the first other free account from the top, claude-code · account personal, pi · The machine's own sign-in"],
      ["the Accounts map main, leaving claude-code · account team on a limit or error no line names, tries pi · The machine's own sign-in: on the lists it tries every other account from the top, claude-code · account personal, pi · The machine's own sign-in"],
      ["the Accounts map main, on claude-code · account personal, comes back to no other account: on the lists coming back is one switch, now on, so it comes back to claude-code · account team"],
      ["the Models map main tries models, when none is locked, from its start and then in the order its cards were added, big · default effort, the program's default · default effort, small · default effort: on the lists they are tried along its lines, big · default effort, small · default effort, the program's default · default effort"],
      [
        "the Models map main tries models, when none is locked, from its start and then in the order its cards were added, big · default effort, small · default effort, the program's default · default effort: on the lists they are tried along its lines, big · default effort, the program's default · default effort, small · default effort",
        "the Models map main, after a security block on big · default effort, moves to the program's default · default effort: on the lists it moves to the program's default · default effort, small · default effort",
      ],
    ])
  })

  test("a line on one condition only that changes only the order a Tendy tries the others in is said by that condition's name, each side in the order it is tried", () => {
    const shortcut = accountsMap({ lines: [...accountsMap({}).lines, { from: id("b"), on: "five-hour", to: id("c") }] })
    expect(fallbacksOfMaps([shortcut], cardWords).inexact).toEqual([
      "the Accounts map main, leaving claude-code · account personal on 5h limit reached, tries pi · The machine's own sign-in, claude-code · account team: on the lists it tries every other account from the top, claude-code · account team, pi · The machine's own sign-in",
    ])
  })

  test("lines that walk alike on each condition alone and differ only when several are on at once say the conditions together, including a limit no line names", () => {
    const ids = [id("a"), id("b"), id("c")]
    const staying = accountsMap({}).cards.map((card) => ({ ...card, restore: false }))
    const linesOf = (lines: readonly (readonly [number, AccountsMap<PickedCredential>["lines"][number]["on"], number])[]) => accountsMap({ cards: staying, lines: lines.map(([from, on, to]) => ({ from: ids[from]!, on, to: ids[to]! })) })
    const together = linesOf([[0, "usage", 1], [1, "rate-limited", 0], [0, "any-refusal", 1], [1, "any-refusal", 0], [1, "any-refusal", 2], [2, "any-refusal", 0], [0, "any-refusal", 2]])
    const unnamed = linesOf([[0, "any-refusal", 1], [1, "any-refusal", 0], [1, "usage", 0], [1, "rate-limited", 0], [1, "any-refusal", 2], [2, "any-refusal", 0], [2, "rate-limited", 0], [1, "usage", 2], [0, "any-refusal", 2], [0, "usage", 1]])
    expect([together, unnamed].map((map) => fallbacksOfMaps([map], cardWords).inexact)).toEqual([
      ["the Accounts map main, leaving claude-code · account team on any other limit reached and too many requests (429), tries claude-code · account personal: on the lists it tries every other account from the top, claude-code · account personal, pi · The machine's own sign-in"],
      ["the Accounts map main, leaving claude-code · account team on too many requests (429) and 5h limit reached, tries claude-code · account personal: on the lists it tries every other account from the top, claude-code · account personal, pi · The machine's own sign-in"],
    ])
  })

  test("a map with no card, which applies today, says that on the lists the next item that lists accounts or models serves instead", () => {
    const empty = { start: null, cards: [], lines: [] }
    expect(fallbacksOfMaps([accountsMap(empty), modelsMap(empty)], cardWords).inexact).toEqual([
      "the Accounts map main has no account: today it still applies and holds the Tendies it serves; on the lists an item with no account is passed over, and the next item that lists accounts serves them",
      "the Models map main has no model: today it still applies and each account runs the first model it serves; on the lists an item with no model is passed over, and the next item that lists models serves them",
    ])
  })

  test("a map whose routing two lists hold, drawn in another shape, reads with no note: its lines kept in another order that walks the same, a restore mark where it is never read, warned lines from every card, a line on one condition going where any would", () => {
    const [a, b, c] = [id("a"), id("b"), id("c")]
    const [first, ...rest] = accountsMap({}).lines
    const reordered = accountsMap({ lines: [...rest, first!], cards: accountsMap({}).cards.map((card) => ({ ...card, restore: card.id !== c })) })
    const warned = accountsMap({ lines: [...accountsMap({}).lines, ...accountsMap({}).lines.map((line) => ({ ...line, on: "warned" as const })), { from: a, on: "five-hour", to: b }] })
    expect([fallbacksOfMaps([reordered], cardWords).inexact, fallbacksOfMaps([warned], cardWords).inexact]).toEqual([[], []])
  })

  test("an Accounts map and a Models map pair by name only; any other map reads as its own item under its own name, so a model a Tendy was locked on stays found", () => {
    const forRole = { kind: "roles", roles: [RoleId.spelled("reviewer")] } as const
    const read = fallbacksOfMaps([accountsMap({ name: LadderName.spelled("review"), applies: forRole }), modelsMap({ name: LadderName.spelled("careful"), applies: forRole }), modelsMap({})], cardWords)
    expect(read.fallbacks.map((one) => [one.name, one.applies.kind, one.accounts.length, one.models.length])).toEqual([
      [LadderName.spelled("review"), "roles", 3, 0],
      [LadderName.spelled("careful"), "roles", 0, 2],
      [MAIN, "everything", 0, 2],
    ])
  })

  test("a ladder of its own accounts, each on the program's default, reads as lists with nothing changed", () => {
    const ladder = { name: MAIN, rungs: [{ program: CLAUDE, credential: home("team"), model: null, effort: null }, { program: PI, credential: OWN, model: null, effort: null }], onWarning: "handOff", returnOnReset: false, onRefusal: null, serves: [REST] } as const
    const maps: readonly FallbackItem<PickedCredential>[] = pairOfLadder(ladder, samePicked).maps
    const read = fallbacksOfMaps(maps, cardWords)
    expect([read.inexact, read.fallbacks.map((one) => [one.accounts.length, one.models.length, one.comeBack, one.nearlySpent])]).toEqual([[], [[2, 1, false, "move-on"]]])
  })
})
