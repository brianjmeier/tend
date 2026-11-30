import { describe, expect, test } from "bun:test"

import { CardId, LadderName, machineStartOf, ProgramName, type AccountCondition, type Place } from "../../../../packages/protocol/src/index"
import { accountConditions, addAccount, pairMoved, restoreOf, restoreSentence, startHere, ticksOf, tidy, whenWords, withinMachines, withTicks, type ShownAccounts } from "./fallback-map"

const id = (one: string): CardId => CardId.spelled(one)
const at = (x: number, y: number): Place => ({ x, y })
const account = (one: string) => ({ id: id(one), program: ProgramName.spelled("claude"), credential: { kind: "own" } as const, serves: [{ kind: "default" } as const], restore: true, at: at(400, 400) })
const line = (from: string, on: AccountCondition, to: string) => ({ from: id(from), on, to: id(to) })

const TEN: ShownAccounts = {
  kind: "accounts",
  name: LadderName.spelled("ten"),
  applies: { kind: "everything" },
  start: id("c1"),
  cards: Array.from({ length: 10 }, (_, at) => account(`c${at + 1}`)),
  lines: [line("c1", "weekly", "c2"), line("c1", "five-hour", "c3"), line("c2", "budget", "c4"), line("c3", "overloaded", "c4"), line("c4", "any-refusal", "c5")],
}

describe("a map tidied", () => {
  test("gives every card a place of its own, a row for each step from the start whatever its number, each row centred, the cards no line touches in a row after", () => {
    const places = tidy(TEN, () => 0).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places).toEqual(["c1 528,0", "c2 392,160", "c3 656,160", "c4 528,320", "c5 528,480", "c6 0,640", "c7 264,640", "c8 528,640", "c9 792,640", "c10 1056,640"])
  })

  test("spaces a row's cards by card width, a lane for lines, and the next card's room on its left", () => {
    const places = tidy(TEN, (one) => (one === id("c3") ? 112 : 0)).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places.slice(1, 3)).toEqual(["c2 336,160", "c3 712,160"])
  })
})

describe("an account card's restore mark", () => {
  test("says it comes back once free again whatever its lines out fire on, since going back follows any freedom", () => {
    const map: ShownAccounts = { ...TEN, lines: [line("c1", "weekly", "c2"), line("c1", "budget", "c3")] }
    expect([restoreOf(map, id("c1")), restoreSentence(restoreOf(map, id("c1")))]).toEqual([["Free again"], "Back here once free again"])
  })
})

describe("the conditions offered on an account card", () => {
  test("are the limits its program reports, then the errors, then nearly at a limit, and no catch-all", () => {
    expect([accountConditions("pi"), accountConditions("my-own-agent")]).toEqual([
      ["budget", "usage", "rate-limited", "overloaded", "server-error", "signed-out", "warned"],
      ["rate-limited", "overloaded", "server-error", "signed-out", "warned"],
    ])
  })
})

const ON: Readonly<Record<string, string>> = { claude: "mac", pi: "box" }
const machineOf = (card: { readonly program: string }): string | null => ON[card.program] ?? null
const on = (machine: string) => (card: { readonly program: string }): boolean => machineOf(card) === machine
const ran = (one: string, program: string, name: string) => ({ ...account(one), program: ProgramName.spelled(program), credential: { kind: "home", name } as const })
const empty: ShownAccounts = { kind: "accounts", name: LadderName.spelled("two"), applies: { kind: "everything" }, start: null, cards: [], lines: [] }
const added = (map: ShownAccounts, program: string, name: string): ShownAccounts => addAccount(map, ProgramName.spelled(program), { kind: "home", name }, [{ kind: "default" }], on(ON[program]!))
const linesOf = (map: ShownAccounts): readonly string[] => map.lines.map((one) => `${one.from} ${one.on} ${one.to}`)
const startOn = (map: ShownAccounts, machine: string): CardId | null => machineStartOf(map, on(machine))
const CLAUDE_KIND = accountConditions("claude-code")

describe("an account added to a machine's chain", () => {
  test("the first card of a machine gets no line and is its start; the next is joined from that machine's last card on every limit and error, going back on", () => {
    const map = added(added(added(added(empty, "claude", "first"), "pi", "first"), "claude", "second"), "pi", "second")
    expect(linesOf(map)).toEqual(["account-1 any-refusal account-3", "account-2 any-refusal account-4"])
    expect([startOn(map, "mac"), startOn(map, "box")]).toEqual([id("account-1"), id("account-2")])
    expect(map.cards.every((one) => one.restore)).toBe(true)
  })

  test("is joined from the card with no line out, the last in order when several have none", () => {
    const map: ShownAccounts = { ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("b", "claude", "second"), ran("c", "claude", "third")], lines: [line("a", "weekly", "b")] }
    expect(linesOf(added(map, "claude", "fourth"))).toEqual(["a weekly b", "c any-refusal account-1"])
  })
})

describe("Start here", () => {
  const map: ShownAccounts = { ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("x", "pi", "first"), ran("b", "claude", "second"), ran("y", "pi", "second")], lines: [] }

  test("makes a card on the machine the map starts on its machine's start, and leaves the other machine's start", () => {
    const next = startHere(map, id("b"), on("mac"))
    expect([startOn(next, "mac"), startOn(next, "box"), next.start]).toEqual([id("b"), id("x"), id("b")])
  })

  test("makes a card on the other machine its machine's start, and leaves the map's start where it was", () => {
    const next = startHere(map, id("y"), on("box"))
    expect([startOn(next, "mac"), startOn(next, "box"), next.start]).toEqual([id("a"), id("y"), id("a")])
  })
})

describe("a line between machines", () => {
  test("is dropped when the map is read, and a line within a machine or with a card on no machine is kept", () => {
    const map: ShownAccounts = { ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("x", "pi", "first"), ran("b", "claude", "second"), ran("u", "unlisted", "first")], lines: [line("a", "weekly", "x"), line("a", "weekly", "b"), line("b", "weekly", "u")] }
    expect(linesOf(withinMachines(map, machineOf) as ShownAccounts)).toEqual(["a weekly b", "b weekly u"])
  })
})

describe("what a line between two cards fires on", () => {
  const pair = (...ons: readonly AccountCondition[]): ShownAccounts => ({ ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("b", "claude", "second")], lines: ons.map((one) => line("a", one, "b")) })
  const ticked = (map: ShownAccounts) => ticksOf(map, id("a"), id("b"), CLAUDE_KIND)
  const ALL = ["five-hour", "weekly", "usage", "rate-limited", "overloaded", "server-error", "signed-out"]

  test("is ticked in one order, limits then errors then nearly at a limit, and a kept catch-all reads as every limit and error ticked", () => {
    expect(CLAUDE_KIND).toEqual([...ALL, "warned"] as never)
    expect(ticked(pair("warned", "weekly", "five-hour"))).toEqual(["five-hour", "weekly", "warned"])
    expect(ticked(pair("any-refusal"))).toEqual(ALL as never)
  })

  test("reads its ticks joined by or, every limit as any limit reached, every limit and error as any limit or error", () => {
    expect(whenWords(["five-hour", "weekly"], CLAUDE_KIND)).toBe("5h limit or weekly limit")
    expect(whenWords(["five-hour", "weekly", "usage"], CLAUDE_KIND)).toBe("Any limit reached")
    expect(whenWords(["five-hour", "weekly", "usage", "overloaded"], CLAUDE_KIND)).toBe("Any limit reached or overloaded")
    expect(whenWords(ALL as never, CLAUDE_KIND)).toBe("Any limit or error")
    expect(whenWords([...ALL, "warned"] as never, CLAUDE_KIND)).toBe("Any limit or error or nearly at a limit")
    expect(whenWords(["warned"], CLAUDE_KIND)).toBe("Nearly at a limit")
  })

  test("every limit and error ticked is kept as one catch-all line; unticking one keeps the rest as a line each; nothing ticked removes the line", () => {
    const all = withTicks(pair("weekly"), id("a"), id("b"), ALL as never, CLAUDE_KIND) as ShownAccounts
    expect(linesOf(all)).toEqual(["a any-refusal b"])
    const less = withTicks(all, id("a"), id("b"), ALL.filter((one) => one !== "overloaded") as never, CLAUDE_KIND) as ShownAccounts
    expect(linesOf(less)).toEqual(["a five-hour b", "a weekly b", "a usage b", "a rate-limited b", "a server-error b", "a signed-out b"])
    expect(linesOf(withTicks(less, id("a"), id("b"), [], CLAUDE_KIND) as ShownAccounts)).toEqual([])
  })

  test("keeps the line where it stood among the card's lines, so the order its targets are tried in holds", () => {
    const map: ShownAccounts = { ...pair("weekly"), cards: [...pair().cards, ran("c", "claude", "third")], lines: [line("a", "weekly", "b"), line("a", "weekly", "c")] }
    expect(linesOf(withTicks(map, id("a"), id("b"), ["five-hour", "weekly"], CLAUDE_KIND) as ShownAccounts)).toEqual(["a five-hour b", "a weekly b", "a weekly c"])
  })
})

describe("Try it earlier or later", () => {
  test("orders the cards a card leads to as wholes, every condition alike", () => {
    const map: ShownAccounts = { ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("b", "claude", "second"), ran("c", "claude", "third")], lines: [line("a", "weekly", "b"), line("a", "five-hour", "b"), line("a", "weekly", "c"), line("b", "weekly", "c")] }
    expect(linesOf(pairMoved(map, id("a"), id("c"), -1) as ShownAccounts)).toEqual(["a weekly c", "a weekly b", "a five-hour b", "b weekly c"])
    expect(pairMoved(map, id("a"), id("b"), -1)).toBe(map)
  })
})
