import { describe, expect, test } from "bun:test"
import { CardId, ModelId, ProgramName, RoleId } from "../../../../packages/protocol/src/index"
import { CredentialName, WindowName, type Credential, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { accountOf, sameAccount, type Account, type Ledger, type Mark } from "./ledger"
import { ANYTHING, crossingOf as crossingOfMap, decide, fenceRefuses, LadderName, malformed, mapOf, orderOf, REST, servingOf as servingOfMaps, walkOf as walkOfMap, type FallbackMap, type Fence, type Ladder, type Standing, type Walk } from "./routing"
import type { Line } from "../../../../packages/protocol/src/index"

const NOW = "2026-01-05T09:00:00.000Z"
const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("pi")
const home = (name: string): Credential => ({ kind: "home", name: CredentialName.spelled(name) })
const tag = (name: string): Credential => ({ kind: "tag", name: CredentialName.spelled(name) })
const route = (program: ProgramName, credential: Credential, model: string | null): Route => ({ program, credential, model: model === null ? null : ModelId.spelled(model), effort: null })

const first = route(CLAUDE, home("one"), null)
const second = route(CLAUDE, home("two"), null)
const third = route(PI, tag("three"), "acme/large")
const offLadder = route(CLAUDE, home("elsewhere"), null)

const walkOf = (ladder: Ladder, fence: Fence, has: (account: Account) => boolean): Walk => walkOfMap(mapOf(ladder), fence, has)
const crossingOf = (ladder: Ladder, fence: Fence): string | null => crossingOfMap(mapOf(ladder), fence)
const servingOf = (ladders: readonly Ladder[], role: RoleId, fence: Fence): Ladder | null => ladders.find((one) => one.name === servingOfMaps(ladders.map(mapOf), role, fence)?.name) ?? null

const ladderOf = (rungs: readonly Route[], returnOnReset: boolean): Ladder => ({ name: LadderName.spelled("main"), rungs, onWarning: "stay", returnOnReset, onRefusal: null, serves: [] })
const everywhere = (_account: Account): boolean => true
const walk = (rungs: readonly Route[], returnOnReset: boolean): Walk => walkOf(ladderOf(rungs, returnOnReset), ANYTHING, everywhere)

const spentUntil = (on: Route, until: string | null): Mark => ({ account: accountOf(on), window: WindowName.spelled("five_hour"), until, reason: null })
const ledger = (...marks: Mark[]): Ledger => ({ at: NOW, marks })
const spent: ModelRefusal = { kind: "spent", window: WindowName.spelled("five_hour"), resets: null, reason: null }
const refused = { kind: "refused", refusal: spent } as const
const moved = { startedHere: false, warnedOff: null }

describe("decide on a reason", () => {
  test("moves to the first free rung other than the current", () => {
    const decision = decide({ route: first, startedHere: true, warnedOff: null }, refused, walk([first, second, third], true), ledger(spentUntil(first, "2026-01-05T10:00:00.000Z")))
    expect(decision).toEqual({ kind: "move", to: second, why: { kind: "left", refusal: spent } })
  })

  test("with no other rung free, holds until the first of them frees", () => {
    const decision = decide(
      { route: first, startedHere: true, warnedOff: null },
      refused,
      walk([first, second], true),
      ledger(spentUntil(first, "2026-01-05T12:00:00.000Z"), spentUntil(second, "2026-01-05T10:00:00.000Z")),
    )
    expect(decision).toEqual({ kind: "hold", until: "2026-01-05T10:00:00.000Z" })
  })

  test("holds with no time when only a probe or a sign-in can tell", () => {
    expect(decide({ route: first, startedHere: true, warnedOff: null }, refused, walk([first], true), ledger(spentUntil(first, null)))).toEqual({ kind: "hold", until: null })
  })

  test("that left its own route free stays, for its retry to ask again", () => {
    const overloaded = { kind: "refused", refusal: { kind: "overloaded" } } as const
    expect(decide({ route: first, startedHere: true, warnedOff: null }, overloaded, walk([first], true), ledger())).toEqual({ kind: "stay" })
  })

  test("a refused request goes to the ladder's refusal route, keeping the current credential on the same program", () => {
    const ladder: Ladder = { ...ladderOf([first, second], true), onRefusal: { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back: "nextMessage" } }
    const contentRefused: ModelRefusal = { kind: "content-refused" }
    const decision = decide({ route: second, startedHere: true, warnedOff: null }, { kind: "refused", refusal: contentRefused }, walkOf(ladder, ANYTHING, everywhere), ledger())
    expect(decision).toEqual({ kind: "move", to: { ...second, model: ModelId.spelled("careful") }, why: { kind: "left", refusal: contentRefused } })
  })
})

describe("decide on a wake or an idle", () => {
  const firstFreed = ledger(spentUntil(first, "2026-01-05T08:00:00.000Z"))

  test("a wake after the reset leaves a Tendy on the fallback when its ladder stays there, and climbs when it goes back", () => {
    expect(decide({ route: second, ...moved }, { kind: "wake" }, walk([first, second], false), firstFreed)).toEqual({ kind: "stay" })
    expect(decide({ route: second, ...moved }, { kind: "wake" }, walk([first, second], true), firstFreed)).toEqual({ kind: "move", to: first, why: { kind: "freed" } })
  })

  test("a wake moves to the best free rung ranked above the current", () => {
    expect(decide({ route: third, ...moved }, { kind: "wake" }, walk([first, second, third], true), firstFreed)).toEqual({ kind: "move", to: first, why: { kind: "freed" } })
  })

  test("an idle Tendy that fell back climbs when its ladder returns on reset", () => {
    expect(decide({ route: second, ...moved }, { kind: "idle" }, walk([first, second], true), firstFreed)).toEqual({ kind: "move", to: first, why: { kind: "freed" } })
  })

  test("an idle never climbs a ladder that does not return on reset, unless it stands off the ladder", () => {
    expect(decide({ route: second, ...moved }, { kind: "idle" }, walk([first, second], false), firstFreed)).toEqual({ kind: "stay" })
    expect(decide({ route: offLadder, ...moved }, { kind: "idle" }, walk([first, second], false), firstFreed)).toEqual({ kind: "move", to: first, why: { kind: "freed" } })
  })

  test("a Tendy standing where it was started moves only off a spent account", () => {
    const started = { route: second, startedHere: true, warnedOff: null }
    expect(decide(started, { kind: "idle" }, walk([first, second], true), firstFreed)).toEqual({ kind: "stay" })
    expect(decide(started, { kind: "wake" }, walk([first, second], true), firstFreed)).toEqual({ kind: "stay" })
    const secondSpent = ledger(spentUntil(second, "2026-01-05T10:00:00.000Z"))
    expect(decide(started, { kind: "wake" }, walk([first, second], true), secondSpent)).toEqual({ kind: "move", to: first, why: { kind: "freed" } })
  })

  test("a wake with every rung still spent holds until the first frees", () => {
    const decision = decide({ route: first, ...moved }, { kind: "wake" }, walk([first], true), ledger(spentUntil(first, "2026-01-05T10:00:00.000Z")))
    expect(decision).toEqual({ kind: "hold", until: "2026-01-05T10:00:00.000Z" })
  })
})

describe("decide on a warning", () => {
  const handingOff = (rungs: readonly Route[]): Walk => walkOf({ ...ladderOf(rungs, true), onWarning: "handOff" }, ANYTHING, everywhere)

  test("a ladder that writes a handoff moves to the first free rung on another account; one that stays, stays", () => {
    const standing = { route: first, startedHere: true, warnedOff: null }
    expect(decide(standing, { kind: "warned" }, handingOff([first, second]), ledger())).toEqual({ kind: "move", to: second, why: { kind: "warned" } })
    expect(decide(standing, { kind: "warned" }, walk([first, second], true), ledger())).toEqual({ kind: "stay" })
  })

  test("with no other free rung, a warning leaves the Tendy where it is", () => {
    const standing = { route: first, startedHere: true, warnedOff: null }
    expect(decide(standing, { kind: "warned" }, handingOff([first, second]), ledger(spentUntil(second, "2026-01-05T10:00:00.000Z")))).toEqual({ kind: "stay" })
  })

  test("the account a warning moved it off is not climbed back to", () => {
    const standing = { route: second, startedHere: false, warnedOff: accountOf(first) }
    expect(decide(standing, { kind: "idle" }, walk([first, second, third], true), ledger())).toEqual({ kind: "stay" })
    expect(decide({ ...standing, route: third }, { kind: "idle" }, walk([first, second, third], true), ledger())).toEqual({ kind: "move", to: second, why: { kind: "freed" } })
  })
})

describe("decide after a refusal moved it", () => {
  const careful = { ...first, model: ModelId.spelled("careful") }
  const refusing = (back: "nextMessage" | "stay"): Walk => walkOf({ ...ladderOf([first, second], true), onRefusal: { program: CLAUDE, credential: null, model: ModelId.spelled("careful"), effort: null, back } }, ANYTHING, everywhere)

  test("going back on the next message moves to the best free rung at the turn's end, even on the same account", () => {
    expect(decide({ route: careful, ...moved }, { kind: "idle" }, refusing("nextMessage"), ledger())).toEqual({ kind: "move", to: first, why: { kind: "returned" } })
  })

  test("staying on the refusal fallback stays at the turn's end and on a wake", () => {
    expect(decide({ route: careful, ...moved }, { kind: "idle" }, refusing("stay"), ledger())).toEqual({ kind: "stay" })
    expect(decide({ route: careful, ...moved }, { kind: "wake" }, refusing("stay"), ledger())).toEqual({ kind: "stay" })
  })
})

describe("fences", () => {
  const fence: Fence = { programs: [CLAUDE, PI], kinds: [{ program: PI, kinds: ["tag"] }], denyProviders: ["acme"] }

  test("refuse a program, a kind of credential and a denied provider, each saying why", () => {
    expect(fenceRefuses({ ...ANYTHING, programs: [PI] }, first)).toBe("the program claude-code is outside its fence")
    expect(fenceRefuses(fence, route(PI, { kind: "own" }, null))).toBe("pi on its own sign-in is outside its fence")
    expect(fenceRefuses(fence, third)).toBe("the provider acme is outside its fence")
    expect(fenceRefuses(fence, route(PI, tag("three"), "other/large"))).toBeNull()
  })

  test("no rung outside the fence is walked", () => {
    expect(orderOf(walkOf(ladderOf([first, third], true), fence, everywhere))).toEqual([first])
  })

  test("a ladder crossing a role's fence is named with its rung and why", () => {
    expect(crossingOf(ladderOf([first, third], true), fence)).toBe("the card rung-2 (pi): the provider acme is outside its fence")
    expect(crossingOf(ladderOf([first], true), fence)).toBeNull()
  })

  test("a refusal route outside the fence is a crossing too", () => {
    const ladder: Ladder = { ...ladderOf([first], true), onRefusal: { program: PI, credential: tag("x"), model: ModelId.spelled("acme/small"), effort: null, back: "nextMessage" } }
    expect(crossingOf(ladder, fence)).toBe("the card refusal-1 (pi): the provider acme is outside its fence")
  })
})

describe("ladders", () => {
  test("a rung whose credential this machine does not have is passed over", () => {
    const has = (account: Account): boolean => !sameAccount(account, accountOf(first))
    expect(orderOf(walkOf(ladderOf([first, second], true), ANYTHING, has))).toEqual([second])
  })

  test("a bare refusal route on another program than its rungs' is malformed", () => {
    const bare: Ladder = { ...ladderOf([first], true), onRefusal: { program: PI, credential: null, model: null, effort: null, back: "nextMessage" } }
    expect(malformed(bare)).toBe("the ladder main's refusal route names no credential on pi, another program than its rungs'")
    expect(malformed({ ...bare, onRefusal: { program: CLAUDE, credential: null, model: null, effort: null, back: "nextMessage" } })).toBeNull()
  })

  test("a ladder serving rest serves every role no other ladder names whose fence it does not cross; a ladder naming the role still wins", () => {
    const builder = RoleId.spelled("builder")
    const reviewer = RoleId.spelled("reviewer")
    const rest: Ladder = { ...ladderOf([first], true), name: LadderName.spelled("rest-ladder"), serves: [REST] }
    const named: Ladder = { ...ladderOf([second], true), name: LadderName.spelled("named"), serves: [builder] }
    expect(servingOf([rest, named], builder, ANYTHING)?.name).toBe(LadderName.spelled("named"))
    expect(servingOf([rest, named], reviewer, ANYTHING)?.name).toBe(LadderName.spelled("rest-ladder"))
    expect(servingOf([rest, named], reviewer, { ...ANYTHING, programs: [PI] })).toBeNull()
  })
})

describe("a fallback map drawn by hand", () => {
  const a = route(CLAUDE, home("one"), null)
  const b = route(PI, tag("three"), "acme/large")
  const c = route(CLAUDE, home("two"), null)
  const id = (name: string): CardId => CardId.spelled(name)
  const card = (name: string, on: Route, x: number, y: number) => ({ id: id(name), route: on, at: { x, y } })
  const line = (from: string, on: Line["on"], to: string): Line => ({ from: id(from), on, to: id(to) })
  const FALLBACKS: readonly Line[] = [line("a", "rate-limited", "b"), line("a", "spent", "c"), line("c", "spent", "b")]
  const drawnWith = (back: readonly Line[]): Walk =>
    walkOfMap({ name: LadderName.spelled("branching"), serves: [], start: id("a"), cards: [card("a", a, 0, 0), card("b", b, 184, 0), card("c", c, 0, 160)], lines: [...FALLBACKS, ...back] }, ANYTHING, everywhere)
  const drawn = drawnWith([line("b", "free-again", "c"), line("b", "free-again", "a"), line("c", "free-again", "a")])
  const at = (on: Route): Standing => ({ route: on, startedHere: false, warnedOff: null })

  test("sends each condition down its own line", () => {
    const limited: ModelRefusal = { kind: "rate-limited", resets: null }
    expect(decide({ ...at(a), startedHere: true }, { kind: "refused", refusal: limited }, drawn, ledger(spentUntil(a, "2026-01-05T09:05:00.000Z")))).toEqual({ kind: "move", to: b, why: { kind: "left", refusal: limited } })
    expect(decide({ ...at(a), startedHere: true }, refused, drawn, ledger(spentUntil(a, "2026-01-05T10:00:00.000Z")))).toEqual({ kind: "move", to: c, why: { kind: "left", refusal: spent } })
  })

  test("passes over a card that is spent to the one its line on the same condition leads to", () => {
    const decision = decide({ ...at(a), startedHere: true }, refused, drawn, ledger(spentUntil(a, "2026-01-05T10:00:00.000Z"), spentUntil(c, "2026-01-05T10:00:00.000Z")))
    expect(decision).toEqual({ kind: "move", to: b, why: { kind: "left", refusal: spent } })
  })

  test("goes back along a line back once that card's account is free again, and with no line back it stays where it is", () => {
    const aSpent = ledger(spentUntil(a, "2026-01-05T10:00:00.000Z"))
    expect(decide(at(b), { kind: "idle" }, drawn, aSpent)).toEqual({ kind: "move", to: c, why: { kind: "freed" } })
    expect(decide(at(b), { kind: "wake" }, drawn, aSpent)).toEqual({ kind: "move", to: c, why: { kind: "freed" } })
    expect(decide(at(b), { kind: "idle" }, drawnWith([]), ledger())).toEqual({ kind: "stay" })
    expect(decide(at(b), { kind: "idle" }, drawn, ledger(spentUntil(a, "2026-01-05T10:00:00.000Z"), spentUntil(c, "2026-01-05T10:00:00.000Z")))).toEqual({ kind: "stay" })
  })

  test("when two lines back are both met, the one kept first is taken", () => {
    expect(decide(at(b), { kind: "idle" }, drawn, ledger())).toEqual({ kind: "move", to: c, why: { kind: "freed" } })
    expect(decide(at(b), { kind: "idle" }, drawnWith([line("b", "free-again", "a"), line("b", "free-again", "c")]), ledger())).toEqual({ kind: "move", to: a, why: { kind: "freed" } })
  })

  test("after the next message goes back on the idle after a turn, not at a wake, and passes a spent card on to its own fallback", () => {
    const after = drawnWith([line("b", "next-message", "a")])
    expect([decide(at(b), { kind: "idle" }, after, ledger()), decide(at(b), { kind: "wake" }, after, ledger())]).toEqual([{ kind: "move", to: a, why: { kind: "returned" } }, { kind: "stay" }])
    const onward = drawnWith([line("b", "next-message", "a"), line("a", "any-refusal", "c")])
    expect(decide(at(b), { kind: "idle" }, onward, ledger(spentUntil(a, "2026-01-05T10:00:00.000Z")))).toEqual({ kind: "move", to: c, why: { kind: "returned" } })
  })

  test("a Tendy started on its card does not go back up a line when it frees", () => {
    expect(decide({ ...at(b), startedHere: true }, { kind: "idle" }, drawn, ledger())).toEqual({ kind: "stay" })
  })
})

describe("a ladder whose role's fence takes out a rung on the account a Tendy stands on", () => {
  const opus = route(CLAUDE, { kind: "own" }, "acme/large")
  const piTag = route(PI, tag("three"), null)
  const sonnet = route(CLAUDE, { kind: "own" }, null)
  const fenced = walkOf(ladderOf([opus, piTag, sonnet], true), { ...ANYTHING, denyProviders: ["acme"] }, everywhere)

  test("keeps that rung's place as drawn: from the card below it there is no line back to a card between them, so the Tendy stays (the ladder went back to pi)", () => {
    expect(decide({ route: sonnet, startedHere: false, warnedOff: null }, { kind: "idle" }, fenced, ledger())).toEqual({ kind: "stay" })
  })

})
