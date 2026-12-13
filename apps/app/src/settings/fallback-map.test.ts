import { describe, expect, test } from "bun:test"

import { CardId, LadderName, machineStartOf, ProgramName, type AccountCondition, type Place } from "../../../../packages/protocol/src/index"
import { accountConditions, addAccount, pairMoved, pairWords, restoreOf, restoreSentence, startHere, ticksOf, tidy, whenWords, withinMachines, withTicks, type ShownAccounts } from "./fallback-map"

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
  test("runs its chain along a row from the start, drops each branch one row, and puts the cards no line touches on a row after", () => {
    const places = tidy(TEN).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places).toEqual(["c1 0,0", "c2 240,0", "c3 240,80", "c4 480,0", "c5 720,0", "c6 0,160", "c7 240,160", "c8 480,160", "c9 720,160", "c10 960,160"])
  })

  test("a chain of three keeps one row and steps right; a branch from the second drops one row under its own step", () => {
    const three: ShownAccounts = { ...TEN, cards: TEN.cards.slice(0, 4), lines: [line("c1", "weekly", "c2"), line("c2", "weekly", "c3"), line("c2", "budget", "c4")] }
    const places = tidy(three).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places).toEqual(["c1 0,0", "c2 240,0", "c3 480,0", "c4 480,80"])
  })
})

describe("an account card's restore mark", () => {
  test("says it comes back once free again whatever its lines out fire on, since going back follows any freedom", () => {
    const map: ShownAccounts = { ...TEN, lines: [line("c1", "weekly", "c2"), line("c1", "budget", "c3")] }
    expect([restoreOf(map, id("c1")), restoreSentence(restoreOf(map, id("c1")))]).toEqual([["Free again"], "Back here once free again"])
  })

  test("is not on a machine's only card, where there is nowhere to come back from", () => {
    expect(restoreOf({ ...TEN, cards: [account("c1")], lines: [] }, id("c1"))).toEqual([])
  })
})

describe("the conditions offered on an account card", () => {
  test("are the limits its program reports, then the errors, then nearly at a limit, and no catch-all", () => {
    expect([accountConditions("pi"), accountConditions("my-own-agent")]).toEqual([
      ["budget", "usage", "rate-limited", "overloaded", "server-error", "signed-out", "warned"],
      ["rate-limited", "overloaded", "server-error", "signed-out", "warned"],
    ])
  })

  test("are every limit and error when the card's program cannot be read, so a kept line still reads its cases", () => {
    expect(accountConditions(null)).toEqual(["five-hour", "weekly", "budget", "usage", "rate-limited", "overloaded", "server-error", "signed-out", "warned"])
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

describe("what a line reads, asked of the rule routing follows", () => {
  const three = (...lines: readonly ReturnType<typeof line>[]): ShownAccounts => ({ ...empty, start: id("a"), cards: [ran("a", "claude", "first"), ran("b", "claude", "second"), ran("c", "claude", "third")], lines })
  const ALL = ["five-hour", "weekly", "usage", "rate-limited", "overloaded", "server-error", "signed-out"] as const
  const words = (map: ShownAccounts, to: string): string => pairWords(map, id("a"), id(to), CLAUDE_KIND)
  const ticked = (map: ShownAccounts, to: string) => ticksOf(map, id("a"), id(to), CLAUDE_KIND)

  test("a catch-all line beside a line for the weekly limit reads every case but the weekly limit, and is not ticked on it", () => {
    const map = three(line("a", "any-refusal", "b"), line("a", "weekly", "c"))
    expect([words(map, "b"), words(map, "c")]).toEqual(["Any limit or error but weekly limit", "Weekly limit"])
    expect(ticked(map, "b")).toEqual(ALL.filter((one) => one !== "weekly"))
  })

  test("a line for any other limit reads every limit no other line from its card names", () => {
    expect(words(three(line("a", "usage", "b")), "b")).toBe("Any limit reached")
    expect(words(three(line("a", "usage", "b"), line("a", "five-hour", "c")), "b")).toBe("Weekly limit or any other limit")
  })

  test("says tried second only on the cases another card is tried before it", () => {
    const both = three(line("a", "any-refusal", "b"), line("a", "any-refusal", "c"))
    expect([words(both, "b"), words(both, "c")]).toEqual(["Any limit or error", "Any limit or error, tried second"])
    const some = three(line("a", "five-hour", "b"), line("a", "five-hour", "c"), line("a", "weekly", "c"))
    expect(words(some, "c")).toBe("5h limit, tried second; weekly limit")
  })

  test("a tick pressed beside another card's catch-all changes only that tick: the catch-all keeps what it read as a line each", () => {
    const map = three(line("a", "any-refusal", "b"), line("a", "weekly", "c"))
    const next = withTicks(map, id("a"), id("c"), ["five-hour", "weekly"], CLAUDE_KIND) as ShownAccounts
    expect([ticked(next, "b"), ticked(next, "c")]).toEqual([ALL.filter((one) => one !== "weekly"), ["five-hour", "weekly"]])
    expect([words(next, "b"), words(next, "c")]).toEqual(["Any limit or error but weekly limit", "5h limit, tried second; weekly limit"])
  })

  test("every case ticked on a card's one line keeps the catch-all; beside another line it is kept a line each", () => {
    const alone = withTicks(three(line("a", "weekly", "b")), id("a"), id("b"), ALL, CLAUDE_KIND) as ShownAccounts
    expect(linesOf(alone)).toEqual(["a any-refusal b"])
    const beside = withTicks(three(line("a", "weekly", "b"), line("a", "weekly", "c")), id("a"), id("b"), ALL, CLAUDE_KIND) as ShownAccounts
    expect(linesOf(beside)).toEqual([...ALL.map((one) => `a ${one} b`), "a weekly c"])
  })

  test("a 5h line between two cards whose program is not listed reads its case, and a tick pressed changes only that tick", () => {
    const unread = accountConditions(null)
    const map: ShownAccounts = { ...empty, start: id("a"), cards: [ran("a", "gone", "first"), ran("b", "gone", "second")], lines: [line("a", "five-hour", "b")] }
    expect([pairWords(map, id("a"), id("b"), unread), ticksOf(map, id("a"), id("b"), unread)]).toEqual(["5h limit", ["five-hour"]])
    expect(linesOf(withTicks(map, id("a"), id("b"), ["five-hour", "overloaded"], unread) as ShownAccounts)).toEqual(["a five-hour b", "a overloaded b"])
  })
})
