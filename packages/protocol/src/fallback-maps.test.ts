import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { appliesClash, fallbackItemCodec, isMapOfAKind, keptFallbacksOf, limitOf, limitsReportedBy, pairOfChain, pairOfLadder, pairOfOneMap, type AccountsMap, type FallbackItem, type ModelsMap } from "./fallback-maps"
import { type FallbackMap, type KeptLadder } from "./fallbacks"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId, TendyId } from "./ids"
import { pickedCredential, REST, samePicked, type Picked, type PickedCredential } from "./picks"

const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("pi")
const home = (name: string): PickedCredential => ({ kind: "home", name })
const OWN: PickedCredential = { kind: "own" }
const route = (program: ProgramName, credential: PickedCredential, model: string | null): Picked => ({ program, credential, model: model === null ? null : ModelId.spelled(model), effort: null })

const ladder = (rungs: readonly Picked[], change: Partial<KeptLadder<PickedCredential>>): KeptLadder<PickedCredential> => ({
  name: LadderName.spelled("main"),
  rungs,
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves: [REST],
  ...change,
})

const accountsOf = (maps: readonly FallbackItem<PickedCredential>[]): AccountsMap<PickedCredential> => maps.find((one): one is AccountsMap<PickedCredential> => one.kind === "accounts")!
const modelsOf = (maps: readonly FallbackItem<PickedCredential>[]): ModelsMap => maps.find((one): one is ModelsMap => one.kind === "models")!
const drawn = (map: { readonly lines: readonly { readonly from: CardId; readonly on: string; readonly to: CardId }[] }): readonly string[] => map.lines.map((one) => `${one.from} ${one.on} ${one.to}`)
const served = (map: AccountsMap<PickedCredential>): readonly string[] =>
  map.cards.map((one) => `${one.id} ${one.program}/${one.credential.kind === "own" ? "own" : one.credential.name}: ${one.serves.map((target) => (target.kind === "default" ? "default" : target.model)).join(", ")}${one.restore ? " restores" : ""}`)
const models = (map: ModelsMap): readonly string[] => map.cards.map((one) => `${one.id} ${one.target.kind === "default" ? "default" : one.target.model}${one.effort === null ? "" : ` ${one.effort}`}`)

const opus = route(CLAUDE, home("one"), "opus")
const premium = route(CLAUDE, home("two"), "opus")
const large = route(PI, OWN, "acme/large")

describe("a ladder read as an Accounts map and a Models map", () => {
  test("of rungs on different accounts: one account card per rung in order, each serving its rung's model, restoring when the ladder goes back on the reset", () => {
    const read = pairOfLadder(ladder([opus, premium, large], {}), samePicked)
    const accounts = accountsOf(read.maps)
    expect([read.inexact, accounts.name, accounts.start, accounts.applies]).toEqual([null, LadderName.spelled("main"), CardId.spelled("account-1"), { kind: "everything" }])
    expect(served(accounts)).toEqual(["account-1 claude-code/one: opus restores", "account-2 claude-code/two: opus restores", "account-3 pi/own: acme/large restores"])
  })

  test("joins each account to the next on any refusal and each below the first back to it, the line back first, so a refused Tendy tries from the top as the ladder did", () => {
    expect(drawn(accountsOf(pairOfLadder(ladder([opus, premium, large], { returnOnReset: false }), samePicked).maps))).toEqual([
      "account-1 any-refusal account-2",
      "account-2 any-refusal account-1",
      "account-2 any-refusal account-3",
      "account-3 any-refusal account-1",
    ])
  })

  test("that stays on the fallback restores nowhere; one that writes a handoff on a warning joins the accounts on warned the same way", () => {
    const stays = accountsOf(pairOfLadder(ladder([opus, large], { returnOnReset: false, onWarning: "handOff" }), samePicked).maps)
    expect([stays.cards.map((one) => one.restore), drawn(stays).filter((one) => one.includes("warned"))]).toEqual([[false, false], ["account-1 warned account-2", "account-2 warned account-1"]])
  })

  test("its Models map has each model the rungs run once, in rung order, with no line: the first rung's model is the start", () => {
    const pair = modelsOf(pairOfLadder(ladder([opus, premium, large], {}), samePicked).maps)
    expect([models(pair), pair.start, pair.lines, pair.applies]).toEqual([["model-1 opus", "model-2 acme/large"], CardId.spelled("model-1"), [], { kind: "everything" }])
  })

  test("a rung with no model runs the program's default, a card of its own; set-up's main reads exactly", () => {
    const read = pairOfLadder(ladder([route(PI, OWN, null)], {}), samePicked)
    expect([read.inexact, served(accountsOf(read.maps)), models(modelsOf(read.maps))]).toEqual([null, ["account-1 pi/own: default restores"], ["model-1 default"]])
  })

  test("keeps the efforts apart: one model at two efforts is two cards", () => {
    const high = { ...opus, credential: home("two"), effort: Effort.spelled("high") }
    expect(models(modelsOf(pairOfLadder(ladder([opus, high], {}), samePicked).maps))).toEqual(["model-1 opus", "model-2 opus high"])
  })

  test("applies to the roles it served, or to everything when it served every other role", () => {
    const builder = RoleId.spelled("builder")
    expect([
      accountsOf(pairOfLadder(ladder([opus], { serves: [builder] }), samePicked).maps).applies,
      modelsOf(pairOfLadder(ladder([opus], { serves: [builder, REST] }), samePicked).maps).applies,
      accountsOf(pairOfLadder(ladder([opus], { serves: [] }), samePicked).maps).applies,
    ]).toEqual([{ kind: "roles", roles: [builder] }, { kind: "everything" }, { kind: "roles", roles: [] }])
  })

  test("two rungs on one account are one card serving both models, and the reading says it is not the same", () => {
    const sonnet = route(CLAUDE, home("one"), "sonnet")
    const read = pairOfLadder(ladder([opus, large, sonnet], {}), samePicked)
    expect([served(accountsOf(read.maps)), read.inexact]).toEqual([
      ["account-1 claude-code/one: opus, sonnet restores", "account-2 pi/own: acme/large restores"],
      "rungs 1 and 3 of the ladder main are on one account, so one card serves both models and a usage refusal no longer changes model within it",
    ])
  })

  test("a refusal fallback on the rung's own account: the account serves its model too, each rung's model has a security line to it, and the reading says a block now locks", () => {
    const read = pairOfLadder(ladder([opus, large], { onRefusal: { program: CLAUDE, credential: null, model: ModelId.spelled("haiku"), effort: null, back: "stay" } }), samePicked)
    expect([served(accountsOf(read.maps)), models(modelsOf(read.maps)), drawn(modelsOf(read.maps))]).toEqual([
      ["account-1 claude-code/one: opus, haiku restores", "account-2 pi/own: acme/large restores", "account-3 claude-code/own: haiku"],
      ["model-1 opus", "model-2 acme/large", "model-3 haiku"],
      ["model-1 security-blocker model-3", "model-2 security-blocker model-3"],
    ])
    expect(read.inexact).toBe("the ladder main falls back on a refused request, and a security blocker now locks that model for the rest of the session")
  })

  test("a refusal fallback that came back on the next message says that it no longer comes back", () => {
    const read = pairOfLadder(ladder([opus], { onRefusal: { program: CLAUDE, credential: null, model: ModelId.spelled("haiku"), effort: null, back: "nextMessage" } }), samePicked)
    expect(read.inexact).toBe("the ladder main falls back on a refused request, and a security blocker now locks that model for the rest of the session: it no longer comes back on the next message")
  })
})

describe("a one-map item read as an Accounts map and a Models map", () => {
  const card = (id: string, picked: Picked, x: number, y: number) => ({ id: CardId.spelled(id), route: picked, at: { x, y } })
  const line = (from: string, on: string, to: string) => ({ from: CardId.spelled(from), on, to: CardId.spelled(to) }) as FallbackMap<PickedCredential>["lines"][number]
  const map: FallbackMap<PickedCredential> = {
    name: LadderName.spelled("drawn"),
    serves: [RoleId.spelled("builder")],
    start: CardId.spelled("a"),
    cards: [card("a", opus, 0, 0), card("b", large, 0, 160), card("c", route(CLAUDE, home("one"), "haiku"), 184, 0)],
    lines: [line("a", "rate-limited", "b"), line("a", "spent", "b"), line("b", "free-again", "a"), line("a", "content-refused", "c")],
  }

  test("its accounts are its cards' accounts, a free-again line into one is its restore mark, spent reads as any usage limit; a refused-request line is a security line between models", () => {
    const read = pairOfOneMap(map, samePicked)
    expect([served(accountsOf(read.maps)), drawn(accountsOf(read.maps)), models(modelsOf(read.maps)), drawn(modelsOf(read.maps))]).toEqual([
      ["account-1 claude-code/one: opus, haiku restores", "account-2 pi/own: acme/large"],
      ["account-1 rate-limited account-2", "account-1 usage account-2"],
      ["model-1 opus", "model-2 acme/large", "model-3 haiku"],
      ["model-1 security-blocker model-3"],
    ])
    expect([read.inexact, accountsOf(read.maps).applies]).toEqual(["cards a and c of the fallback map drawn are on one account, so one card serves both models", { kind: "roles", roles: [RoleId.spelled("builder")] }])
  })
})

describe("what a usage limit's window reads as", () => {
  test("five hours, weekly or seven days, a budget, and anything else as a usage limit", () => {
    expect(["five_hour", "5_hour", "seven_day", "7_day", "weekly", "seven_day_opus", "budget", "usage", "primary", "1_day"].map(limitOf)).toEqual([
      "five-hour",
      "five-hour",
      "weekly",
      "weekly",
      "weekly",
      "weekly",
      "budget",
      "usage",
      "usage",
      "usage",
    ])
  })
})

describe("the usage limits a program reports, by its kind", () => {
  test("are its adapter's, and a kind Tend has no adapter for reports none", () => {
    expect(["claude-code", "codex", "pi", "opencode", "my-own-agent", "constructor"].map(limitsReportedBy)).toEqual([["five-hour", "weekly", "usage"], ["five-hour", "weekly", "usage"], ["budget", "usage"], [], [], []])
  })
})

describe("a chain of routes", () => {
  test("is an Accounts map of one card per account, each falling to the next and restoring, and a Models map of the models in order", () => {
    const [accounts, models] = pairOfChain(LadderName.spelled("main"), [opus, large], [REST], samePicked)
    expect([accounts!.kind, served(accounts as AccountsMap<PickedCredential>), models!.kind, modelsOf([models!]).start]).toEqual(["accounts", ["account-1 claude-code/one: opus restores", "account-2 pi/own: acme/large restores"], "models", CardId.spelled("model-1")])
  })
})

const accountCard = (id: string, program: ProgramName, credential: PickedCredential) => ({ id, program, credential, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 0 } })
const accountsItem = (change: Record<string, unknown>) => ({
  kind: "accounts",
  name: "main",
  applies: { kind: "everything" },
  start: "a",
  cards: [accountCard("a", CLAUDE, home("one")), accountCard("b", PI, OWN)],
  lines: [{ from: "a", on: "five-hour", to: "b" }],
  ...change,
})
const modelsItem = (change: Record<string, unknown>) => ({
  kind: "models",
  name: "main",
  applies: { kind: "everything" },
  start: "m",
  cards: [
    { id: "m", target: { kind: "model", model: "opus" }, effort: null, at: { x: 0, y: 0 } },
    { id: "n", target: { kind: "default" }, effort: null, at: { x: 0, y: 160 } },
  ],
  lines: [{ from: "m", on: "security-blocker", to: "n" }],
  ...change,
})
const codec = fallbackItemCodec(pickedCredential, samePicked)
const refusal = (item: unknown): string | null => {
  const read = decodeWith(codec, item)
  return read.kind === "refused" ? read.why : null
}

describe("an Accounts map or a Models map as kept", () => {
  test("reads with every field it was written with", () => {
    expect([refusal(accountsItem({})), refusal(modelsItem({})), refusal(accountsItem({ applies: { kind: "gardens", gardens: ["home"] } }))]).toEqual([null, null, null])
  })

  test("is refused, in words naming what is wrong, for each malformed shape", () => {
    const words = [
      refusal(accountsItem({ cards: [accountCard("a", CLAUDE, home("one")), accountCard("a", PI, OWN)] })),
      refusal(accountsItem({ cards: [accountCard("a", CLAUDE, home("one")), accountCard("b", CLAUDE, home("one"))] })),
      refusal(accountsItem({ lines: [{ from: "a", on: "five-hour", to: "z" }] })),
      refusal(accountsItem({ lines: [{ from: "a", on: "five-hour", to: "a" }] })),
      refusal(accountsItem({ lines: [{ from: "a", on: "five-hour", to: "b" }, { from: "a", on: "five-hour", to: "b" }] })),
      refusal(accountsItem({ start: null })),
      refusal(accountsItem({ start: "z" })),
      refusal(accountsItem({ cards: [{ ...accountCard("a", CLAUDE, home("one")), serves: [] }, accountCard("b", PI, OWN)] })),
      refusal(accountsItem({ lines: [{ from: "a", on: "security-blocker", to: "b" }] })),
      refusal(modelsItem({ lines: [{ from: "m", on: "five-hour", to: "n" }] })),
      refusal(modelsItem({ cards: [{ id: "m", target: { kind: "default" }, effort: null, at: { x: 0, y: 0 } }, { id: "n", target: { kind: "default" }, effort: null, at: { x: 0, y: 0 } }] })),
    ]
    expect(words.map((one) => one !== null)).toEqual(words.map(() => true))
    expect(words.slice(0, 8)).toEqual([
      "value: the Accounts map main has two cards a",
      "value: the Accounts map main has two cards on one account: a and b",
      "value: the Accounts map main has a line from a to z, and it has no card z",
      "value: the Accounts map main has a line from a to a itself",
      "value: the Accounts map main has the line from a on five-hour to b twice",
      "value: the Accounts map main has cards and no start",
      "value: the Accounts map main starts at z, and it has no card z",
      "value: the account card a of the Accounts map main serves no model: tick at least one",
    ])
    expect(words[10]).toBe("value: the Models map main has two cards for one model and effort: m and n")
  })
})

describe("two maps of one kind applying to the same Tendies", () => {
  const accounts = (name: string, applies: unknown) => decodeWith(codec, accountsItem({ name, applies }))
  const models = (name: string, applies: unknown) => decodeWith(codec, modelsItem({ name, applies }))
  const kept = (...reads: ReturnType<typeof accounts>[]): readonly FallbackItem<PickedCredential>[] => reads.flatMap((one) => (one.kind === "decoded" ? [one.value] : []))

  test("are refused for one role, one garden, or both everything; one of each kind is not", () => {
    const builder = { kind: "roles", roles: ["builder"] }
    expect([
      appliesClash(kept(accounts("a", builder), accounts("b", { kind: "roles", roles: ["fixer", "builder"] }))),
      appliesClash(kept(accounts("a", { kind: "gardens", gardens: ["home"] }), accounts("b", { kind: "gardens", gardens: ["home"] }))),
      appliesClash(kept(models("a", { kind: "everything" }), models("b", { kind: "everything" }))),
      appliesClash(kept(accounts("a", builder), models("b", builder))),
    ]).toEqual([
      "the Accounts maps a and b both apply to the role builder: a role takes one",
      `the Accounts maps a and b both apply to the garden ${TendyId.spelled("home")}: a garden takes one`,
      "the Models maps a and b both apply to everything: one map of a kind applies to everything",
      null,
    ])
  })
})

describe("a kept item", () => {
  const read = keptFallbacksOf(pickedCredential, samePicked)

  test("of the new shape reads as itself; a ladder and a one-map item read as their two maps", () => {
    const mine = read(accountsItem({}))
    const old = read(ladder([opus, large], {}) as unknown)
    expect([mine.kind === "decoded" ? mine.value.maps.map((one) => one.kind) : mine.why, old.kind === "decoded" ? old.value.maps.map((one) => one.kind) : old.why]).toEqual([["accounts"], ["accounts", "models"]])
  })

  test("is of a kind when it says its kind; a ladder and a one-map item are not", () => {
    expect([isMapOfAKind(accountsItem({})), isMapOfAKind(modelsItem({})), isMapOfAKind(ladder([opus], {})), isMapOfAKind({ name: "drawn", serves: [], start: null, cards: [], lines: [] })]).toEqual([true, true, false, false])
  })

  test("that does not read says why", () => {
    expect(read({ kind: "accounts" })).toEqual({ kind: "refused", why: expect.stringContaining("name") })
  })
})
