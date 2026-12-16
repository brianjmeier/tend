import { describe, expect, test } from "bun:test"
import { CardId, Effort, fallbacksOfMaps, inMapOrder, LadderName, machineStartOf, ModelId, pairOfLadder, ProgramName, RoleId, sameTarget, targetOf, type AccountLine, type At, type Fallbacks, type ModelStep, type ModelsMap, type ModelTarget, type NearlySpent, type ReadFallbacks } from "../../../../packages/protocol/src/index"
import { CredentialName, sameRoute, WindowName, type Credential, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { seededRandom } from "../../../../packages/world/src/fake"
import type { Random } from "../../../../packages/world/src/index"
import { accountOf, sameAccount, type Account, type Ledger, type Mark } from "./ledger"
import { decideOnLists, type ListWalk } from "./lists"
import { ANYTHING, decide, onMachine, walkOf, type AccountCard, type AccountsMap, type Decision, type Fence, type Ladder, type Pair, type RoutingEvent, type Standing, type Wanted } from "./routing"
import { decideOnLadder, ladderWalkOf } from "./test-support/ladder-oracle"

const NOW_MS = Date.parse("2026-01-05T09:00:00.000Z")
const CASES = 20_000
const SEED = 20261209n
const NAME = LadderName.spelled("main")

const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("pi")
const ACCOUNTS: readonly Account[] = [
  { program: CLAUDE, credential: { kind: "home", name: CredentialName.spelled("one") } },
  { program: CLAUDE, credential: { kind: "home", name: CredentialName.spelled("two") } },
  { program: CLAUDE, credential: { kind: "own" } },
  { program: PI, credential: { kind: "tag", name: CredentialName.spelled("three") } },
  { program: PI, credential: { kind: "own" } },
]
const TARGETS: readonly ModelTarget[] = [{ kind: "default" }, { kind: "model", model: ModelId.spelled("big") }, { kind: "model", model: ModelId.spelled("acme/large") }, { kind: "model", model: ModelId.spelled("careful") }]
const EFFORTS: readonly (Effort | null)[] = [null, Effort.spelled("high")]

type Draw = { readonly below: (n: number) => number; readonly pick: <T>(from: readonly T[]) => T; readonly coin: () => boolean; readonly some: <T>(from: readonly T[]) => readonly T[] }

const drawing = (random: Random): Draw => {
  const bytes = new Uint8Array(4)
  const view = new DataView(bytes.buffer)
  const below = (n: number): number => {
    random.fill(bytes)
    return view.getUint32(0, true) % n
  }
  const pick = <T,>(from: readonly T[]): T => from[below(from.length)]!
  const some = <T,>(from: readonly T[]): readonly T[] => {
    const shuffled = [...from].sort(() => below(3) - 1)
    return shuffled.slice(0, 1 + below(from.length))
  }
  return { below, pick, coin: () => below(2) === 0, some }
}

type Drawn = { readonly accounts: readonly { readonly account: Account; readonly serves: readonly ModelTarget[] }[]; readonly models: readonly ModelStep[]; readonly comeBack: boolean; readonly nearlySpent: NearlySpent }

const listsOf = (draw: Draw): Drawn => {
  const accounts = draw.some(ACCOUNTS).map((account) => ({ account, serves: draw.some(TARGETS) }))
  const steps = draw.below(4) === 0 ? [] : draw.some(TARGETS).map((target) => ({ target, effort: draw.pick(EFFORTS) }))
  return { accounts, models: steps, comeBack: draw.coin(), nearlySpent: draw.pick(["stay", "move-on"] as const) }
}

const chained = <On extends string>(ids: readonly CardId[], on: On) =>
  ids.flatMap((from, at) => [...(at > 0 ? [{ from, on, to: ids[0]! }] : []), ...(at + 1 < ids.length ? [{ from, on, to: ids[at + 1]! }] : [])])

const pairOfLists = (lists: Drawn): Pair => {
  const accountIds = lists.accounts.map((_, at) => CardId.spelled(`account-${at + 1}`))
  const modelIds = lists.models.map((_, at) => CardId.spelled(`model-${at + 1}`))
  const accounts: AccountsMap = {
    kind: "accounts",
    name: NAME,
    applies: { kind: "everything" },
    start: accountIds[0] ?? null,
    cards: lists.accounts.map((one, at) => ({ id: accountIds[at]!, program: one.account.program, credential: one.account.credential, serves: one.serves, restore: lists.comeBack, at: { x: 0, y: at } })),
    lines: [...chained(accountIds, "any-refusal" as const), ...(lists.nearlySpent === "move-on" ? chained(accountIds, "warned" as const) : [])],
  }
  return {
    accounts,
    models: {
      kind: "models",
      name: NAME,
      applies: { kind: "everything" },
      start: modelIds[0] ?? null,
      cards: lists.models.map((one, at) => ({ id: modelIds[at]!, target: one.target, effort: one.effort, at: { x: 0, y: at } })),
      lines: modelIds.slice(1).map((to, at) => ({ from: modelIds[at]!, on: "security-blocker" as const, to })),
    },
  }
}

const listWalkOf = (lists: Drawn, fence: Fence, has: (account: Account) => boolean): ListWalk => ({
  name: NAME,
  accounts: lists.accounts.map((one) => ({ account: one.account, serves: one.serves, usable: has(one.account) })),
  models: lists.models,
  comeBack: lists.comeBack,
  nearlySpent: lists.nearlySpent,
  fence,
})

const STAMPS = new Map<number, At>()
const stamp = (offsetMinutes: number): At => {
  let kept = STAMPS.get(offsetMinutes)
  if (kept === undefined) {
    kept = new Date(NOW_MS + offsetMinutes * 60_000).toISOString() as At
    STAMPS.set(offsetMinutes, kept)
  }
  return kept
}

const ledgerOf = (draw: Draw): Ledger => {
  const marks: Mark[] = ACCOUNTS.flatMap((account) => {
    const roll = draw.below(4)
    if (roll === 0) return []
    const until = roll === 1 ? null : stamp(draw.pick([-30, 20, 90, 600]))
    return [{ account, window: WindowName.spelled("five_hour"), until, end: "known", reason: null }]
  })
  return { at: stamp(0), marks }
}

const REFUSALS: readonly ModelRefusal[] = [
  { kind: "spent", window: WindowName.spelled("five_hour"), resets: null, reason: null },
  { kind: "spent", window: WindowName.spelled("seven_day"), resets: null, reason: null },
  { kind: "spend-limit" },
  { kind: "rate-limited", resets: null },
  { kind: "overloaded" },
  { kind: "server-error" },
  { kind: "signed-out" },
  { kind: "content-refused" },
  { kind: "content-refused" },
]

const eventOf = (draw: Draw): RoutingEvent => {
  const roll = draw.below(REFUSALS.length + 4)
  if (roll < REFUSALS.length) return { kind: "refused", refusal: REFUSALS[roll]! }
  return draw.pick<RoutingEvent>([{ kind: "warned" }, { kind: "wake" }, { kind: "idle" }, { kind: "pinned" }])
}

const routeOn = (account: Account, step: ModelStep | null): Route => ({ program: account.program, credential: account.credential, model: step === null || step.target.kind === "default" ? null : step.target.model, effort: step === null ? null : step.effort })

const wantedOf = (draw: Draw, lists: Drawn): Wanted | null => {
  const step = lists.models.length === 0 || draw.coin() ? null : draw.pick(lists.models)
  if (step === null) return null
  return { map: draw.below(6) === 0 ? LadderName.spelled("other") : NAME, target: step.target, effort: step.effort, locked: draw.coin() }
}

const standingOf = (draw: Draw, lists: Drawn): Standing => {
  const account = draw.coin() && lists.accounts.length > 0 ? draw.pick(lists.accounts).account : draw.pick(ACCOUNTS)
  const step = lists.models.length === 0 || draw.below(3) === 0 ? { target: draw.pick(TARGETS), effort: draw.pick(EFFORTS) } : draw.pick(lists.models)
  return { route: routeOn(account, step), wanted: wantedOf(draw, lists), startedHere: draw.coin(), warnedOff: draw.coin() ? null : draw.pick(ACCOUNTS) }
}

const fenceOf = (draw: Draw): Fence => draw.pick<Fence>([ANYTHING, ANYTHING, { ...ANYTHING, denyProviders: ["acme"] }, { ...ANYTHING, kinds: [{ program: PI, kinds: ["tag"] }] }])

const hasOf = (draw: Draw): ((account: Account) => boolean) => {
  const missing = ACCOUNTS.filter((account) => account.credential.kind !== "own" && draw.below(4) === 0)
  return (account) => !missing.some((one) => sameAccount(one, account))
}

const sameMove = (was: { readonly kind: string }, now: Decision): boolean => {
  if (was.kind !== now.kind) return false
  if (was.kind === "move" && now.kind === "move" && "to" in was && "why" in was) return sameRoute(was.to as Route, now.to) && JSON.stringify(was.why) === JSON.stringify(now.why)
  return JSON.stringify(was) === JSON.stringify(now)
}

const sameWanted = (a: Wanted | null, b: Wanted | null): boolean => JSON.stringify(a) === JSON.stringify(b)

const blockedBelow = (walk: ListWalk, standing: Standing): Wanted | null => {
  const ran = targetOf(standing.route.model)
  const wanted = standing.wanted
  const exact = walk.models.findIndex((step) => sameTarget(step.target, ran) && step.effort === standing.route.effort)
  const near = walk.models.findIndex((step) => sameTarget(step.target, ran))
  const kept = wanted === null || wanted.map !== walk.name ? -1 : walk.models.findIndex((step) => sameTarget(step.target, wanted.target) && step.effort === wanted.effort)
  const from = [exact, near, kept, walk.models.length > 0 ? 0 : -1].find((at) => at >= 0) ?? -1
  const below = walk.models[from + 1]
  return from < 0 || below === undefined || walk.name === null ? null : { map: walk.name, target: below.target, effort: below.effort, locked: true }
}

const wantsWhatItRuns = (decision: Extract<Decision, { readonly kind: "move" }>): boolean =>
  decision.wanted !== null && decision.wanted.locked && sameTarget(decision.wanted.target, targetOf(decision.to.model)) && decision.wanted.effort === decision.to.effort

const sameDecision = (standing: Standing, event: RoutingEvent, walk: ListWalk, was: Decision, now: Decision): boolean => {
  if (!sameMove(was, now)) return false
  if (was.kind !== "move" || now.kind !== "move" || sameWanted(was.wanted, now.wanted)) return true
  const blocked = event.kind === "refused" && event.refusal.kind === "content-refused"
  const below = blockedBelow(walk, standing)
  return blocked && below !== null && sameWanted(now.wanted, below) && wantsWhatItRuns(was)
}

const eventKey = (event: RoutingEvent): string => (event.kind !== "refused" ? event.kind : event.refusal.kind === "content-refused" ? "blocked" : "refused")

const REACHED = ["blocked:hold", "blocked:move", "blocked:stay", "idle:move", "idle:stay", "pinned:hold", "pinned:move", "pinned:stay", "refused:hold", "refused:move", "refused:stay", "wake:hold", "wake:move", "wake:stay", "warned:move", "warned:stay"]

const tallied = (tally: Map<string, number>, event: RoutingEvent, decision: Decision): void => {
  const key = `${eventKey(event)}:${decision.kind}`
  tally.set(key, (tally.get(key) ?? 0) + 1)
}

const reached = (tally: Map<string, number>): readonly string[] => [...tally.keys()].sort()

describe("the list walk decides as the map walk on every map whose shape two lists hold", () => {
  test(`on ${CASES} seeded cases, wanted model included, every event and standing, each kind of decision on each kind of event reached; set aside, as changed on purpose: when both step a model down on a security block, the wanted model is the one below the blocked one, where the map wanted the one the account then ran`, () => {
    const draw = drawing(seededRandom(SEED))
    const differ: unknown[] = []
    const tally = new Map<string, number>()
    for (let at = 0; at < CASES && differ.length < 3; at += 1) {
      const lists = listsOf(draw)
      const fence = fenceOf(draw)
      const has = hasOf(draw)
      const standing = standingOf(draw, lists)
      const event = eventOf(draw)
      const ledger = ledgerOf(draw)
      const walk = listWalkOf(lists, fence, has)
      const was = decide(standing, event, walkOf(pairOfLists(lists), fence, has), ledger)
      const now = decideOnLists(standing, event, walk, ledger)
      tallied(tally, event, now)
      if (!sameDecision(standing, event, walk, was, now)) differ.push({ at, lists, fence, standing, event, ledger, was, now })
    }
    expect(differ).toEqual([])
    expect(reached(tally)).toEqual(REACHED)
  })
})

type Line<On> = { readonly from: CardId; readonly on: On; readonly to: CardId }

const shuffled = <T,>(draw: Draw, from: readonly T[]): readonly T[] => {
  const all = [...from]
  for (let at = all.length - 1; at > 0; at -= 1) {
    const to = draw.below(at + 1)
    const kept = all[at]!
    all[at] = all[to]!
    all[to] = kept
  }
  return all
}

const linesAmong = <On,>(draw: Draw, ids: readonly CardId[], ons: readonly On[]): readonly Line<On>[] => ids.flatMap((from) => ids.flatMap((to) => (from !== to && draw.below(3) === 0 ? [{ from, on: draw.pick(ons), to }] : [])))

const bent = <On,>(draw: Draw, ids: readonly CardId[], lines: readonly Line<On>[], ons: readonly On[]): readonly Line<On>[] => {
  let bending = [...lines]
  for (let times = 1 + draw.below(2); times > 0; times -= 1) {
    const roll = draw.below(4)
    if (roll === 0 && bending.length > 0) bending.splice(draw.below(bending.length), 1)
    if (roll === 1) bending.push({ from: draw.pick(ids), on: draw.pick(ons), to: draw.pick(ids) })
    if (roll === 2 && bending.length > 0) bending.unshift(...bending.splice(draw.below(bending.length), 1))
    if (roll === 3) bending = [...shuffled(draw, bending)]
  }
  return bending
}

const fitLines = <On,>(lines: readonly Line<On>[]): readonly Line<On>[] =>
  lines.filter((line, at) => line.from !== line.to && lines.findIndex((other) => other.from === line.from && other.on === line.on && other.to === line.to) === at)

const CONDITION_ONS = ["five-hour", "weekly", "usage", "rate-limited", "overloaded"] as const
const ACCOUNT_ONS = ["any-refusal", "warned", ...CONDITION_ONS] as const
const COPIED_ON: readonly (readonly AccountLine["on"][])[] = [
  ["usage", "rate-limited"],
  ["five-hour", "weekly"],
  ["usage", "five-hour"],
  ["weekly", "overloaded"],
]
const NAMES: readonly LadderName[] = [NAME, LadderName.spelled("other")]
const ELSEWHERE = LadderName.spelled("elsewhere")

const linesShaped = <On,>(draw: Draw, ids: readonly CardId[], chain: readonly Line<On>[], ons: readonly On[]): readonly Line<On>[] => {
  const shape = draw.below(8)
  if (shape < 5) return chain
  if (shape < 7) return fitLines(bent(draw, ids, chain, ons))
  return linesAmong(draw, ids, ons)
}

const withLines = (draw: Draw, ids: readonly CardId[], lines: readonly AccountLine[]): readonly AccountLine[] => {
  const all = [...lines]
  for (let added = 1 + draw.below(3); added > 0 && ids.length > 1; added -= 1) {
    const from = draw.pick(ids)
    all.splice(draw.below(all.length + 1), 0, { from, on: draw.pick(ACCOUNT_ONS), to: draw.pick(ids.filter((id) => id !== from)) })
  }
  return fitLines(all)
}

const copiedOnConditions = (draw: Draw, order: readonly CardId[], chain: readonly AccountLine[]): readonly AccountLine[] => {
  const all = [...chain]
  order.forEach((from, at) => {
    const ahead = order.slice(at + 2)
    if (ahead.length > 0 && draw.coin()) all.push({ from, on: "any-refusal", to: draw.pick(ahead) })
  })
  const pool = draw.pick(COPIED_ON)
  for (const card of order) {
    for (let copies = draw.below(3); copies > 0; copies -= 1) {
      const out = all.filter((line) => line.from === card && line.on === "any-refusal")
      const on = draw.pick(pool)
      for (const line of out.slice(0, 1 + draw.below(out.length))) all.splice(draw.below(all.length + 1), 0, { ...line, on })
    }
  }
  return fitLines(all)
}

const accountLinesOf = (draw: Draw, order: readonly CardId[], chain: readonly AccountLine[]): readonly AccountLine[] => {
  const shape = draw.below(8)
  if (shape === 0) return chain
  if (shape < 5) return copiedOnConditions(draw, order, chain)
  if (shape === 5) return withLines(draw, order, chain.filter((_, at) => at !== draw.below(chain.length)))
  if (shape === 6) return fitLines(bent(draw, order, chain, ACCOUNT_ONS))
  return linesAmong(draw, order, ACCOUNT_ONS)
}

const keptAccounts = (draw: Draw): AccountsMap => {
  const picked = shuffled(draw, ACCOUNTS).slice(0, 2 + draw.below(3))
  const ids = picked.map((_, at) => CardId.spelled(`account-${at + 1}`))
  const order = draw.coin() ? ids : shuffled(draw, ids)
  const warnedChain = draw.coin() ? [] : chained(order, "warned" as const)
  const restore = draw.below(3)
  return {
    kind: "accounts",
    name: draw.pick(NAMES),
    applies: { kind: "everything" },
    start: draw.below(6) === 0 ? draw.pick(ids) : order[0]!,
    cards: picked.map((account, at) => ({ id: ids[at]!, program: account.program, credential: account.credential, serves: draw.some(TARGETS), restore: restore === 2 ? draw.coin() : restore === 0, at: { x: 0, y: at } })),
    lines: accountLinesOf(draw, order, [...chained(order, "any-refusal" as const), ...warnedChain]),
  }
}

const keptModels = (draw: Draw): ModelsMap => {
  const drawn = draw.below(8) === 0 ? [] : draw.some(TARGETS).flatMap((target) => (draw.below(4) === 0 ? EFFORTS.map((effort) => ({ target, effort })) : [{ target, effort: draw.pick(EFFORTS) }]))
  const ids = drawn.map((_, at) => CardId.spelled(`model-${at + 1}`))
  const order = draw.coin() ? ids : shuffled(draw, ids)
  const chain = order.slice(1).map((to, at) => ({ from: order[at]!, on: "security-blocker" as const, to }))
  return {
    kind: "models",
    name: draw.pick(NAMES),
    applies: draw.below(5) === 0 ? { kind: "roles", roles: [RoleId.spelled("reviewer")] } : { kind: "everything" },
    start: ids.length === 0 ? null : draw.below(6) === 0 ? draw.pick(ids) : order[0]!,
    cards: drawn.map((one, at) => ({ id: ids[at]!, target: one.target, effort: one.effort, at: { x: 0, y: at } })),
    lines: linesShaped(draw, ids, chain, ["security-blocker"] as const),
  }
}

const ROUTE_EFFORTS: readonly (Effort | null)[] = [...EFFORTS, Effort.spelled("low")]

const askedOf = (draw: Draw, pair: Pair): ModelStep => {
  const card = pair.models.cards.length === 0 || draw.below(3) === 0 ? null : draw.pick(pair.models.cards)
  return card === null || draw.below(4) === 0 ? { target: card?.target ?? draw.pick(TARGETS), effort: draw.pick(ROUTE_EFFORTS) } : { target: card.target, effort: card.effort }
}

const wantedIn = (draw: Draw, pair: Pair): Wanted | null => (draw.coin() ? null : { map: draw.pick([pair.accounts.name, pair.models.name, ELSEWHERE]), ...askedOf(draw, pair), locked: draw.coin() })

const WINDOWS: readonly WindowName[] = ["five_hour", "seven_day", "spend_limit", "rate_limited", "signed_out", "opus"].map((window) => WindowName.spelled(window))
const LIVE: readonly (At | null)[] = [null, stamp(20), stamp(90)]
const ANY_UNTIL: readonly (At | null)[] = [...LIVE, stamp(-30)]

const marksOn = (draw: Draw, account: Account, count: number, untils: readonly (At | null)[]): readonly Mark[] =>
  shuffled(draw, WINDOWS)
    .slice(0, count)
    .map((window) => ({ account, window, until: draw.pick(untils), end: "known", reason: null }))

type Breadth = "drawn" | "every-pair"

const spentOn = (account: Account, window: WindowName): Mark => ({ account, window, until: null, end: "known", reason: null })

const WINDOW_PAIRS: readonly (readonly [WindowName, WindowName])[] = WINDOWS.flatMap((one, at) => WINDOWS.slice(at + 1).map((two): readonly [WindowName, WindowName] => [one, two]))

const everyPairAround = (here: Account, others: readonly Account[]): readonly Ledger[] =>
  WINDOW_PAIRS.flatMap(([one, two]) => others.map((free) => ({ at: stamp(0), marks: [spentOn(here, one), spentOn(here, two), ...others.filter((other) => other !== free).map((other) => spentOn(other, one))] })))

const ledgersAround = (draw: Draw, here: Account, others: readonly Account[], breadth: Breadth): readonly Ledger[] => [
  ...(breadth === "every-pair" ? everyPairAround(here, others) : []),
  { at: stamp(0), marks: [] },
  { at: stamp(0), marks: marksOn(draw, here, 2 + draw.below(2), LIVE) },
  { at: stamp(0), marks: [...marksOn(draw, here, 2 + draw.below(2), LIVE), ...others.filter((_, at) => at !== draw.below(others.length)).flatMap((account) => marksOn(draw, account, 1, LIVE))] },
  { at: stamp(0), marks: ACCOUNTS.flatMap((account) => (draw.below(3) === 0 ? [] : marksOn(draw, account, 1 + draw.below(2), ANY_UNTIL))) },
]

const SEVERAL_AT_ONCE: readonly (readonly (readonly [number, AccountLine["on"], number])[])[] = [
  [[0, "usage", 1], [1, "rate-limited", 0], [0, "any-refusal", 1], [1, "any-refusal", 0], [1, "any-refusal", 2], [2, "any-refusal", 0], [0, "any-refusal", 2]],
  [[0, "any-refusal", 1], [1, "any-refusal", 0], [1, "usage", 0], [1, "rate-limited", 0], [1, "any-refusal", 2], [2, "any-refusal", 0], [2, "rate-limited", 0], [1, "usage", 2], [0, "any-refusal", 2], [0, "usage", 1]],
]

const severalAtOnce = (draw: Draw, lines: (typeof SEVERAL_AT_ONCE)[number]): Pair => {
  const picked = shuffled(draw, ACCOUNTS).slice(0, 3)
  const ids = picked.map((_, at) => CardId.spelled(`account-${at + 1}`))
  const targets = draw.some(TARGETS)
  const models = targets.map((_, at) => CardId.spelled(`model-${at + 1}`))
  return {
    accounts: {
      kind: "accounts",
      name: NAME,
      applies: { kind: "everything" },
      start: ids[0]!,
      cards: picked.map((account, at) => ({ id: ids[at]!, program: account.program, credential: account.credential, serves: draw.some(TARGETS), restore: false, at: { x: 0, y: at } })),
      lines: lines.map(([from, on, to]) => ({ from: ids[from]!, on, to: ids[to]! })),
    },
    models: { kind: "models", name: NAME, applies: { kind: "everything" }, start: models[0]!, cards: targets.map((target, at) => ({ id: models[at]!, target, effort: null, at: { x: 0, y: at } })), lines: models.slice(1).map((to, at) => ({ from: models[at]!, on: "security-blocker" as const, to })) },
  }
}

const KEPT_EVENTS: readonly RoutingEvent[] = [
  ...["five_hour", "seven_day", "opus"].map((window): RoutingEvent => ({ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled(window), resets: null, reason: null } })),
  ...REFUSALS.filter((refusal, at, all) => refusal.kind !== "spent" && all.findIndex((one) => one.kind === refusal.kind) === at).map((refusal): RoutingEvent => ({ kind: "refused", refusal })),
  { kind: "warned" },
  { kind: "wake" },
  { kind: "idle" },
  { kind: "pinned" },
]

const cardWords = (card: AccountCard): string => `${card.program} ${JSON.stringify(card.credential)}`

const listedIn = (item: Fallbacks<Credential>): readonly { readonly account: Account; readonly serves: readonly ModelTarget[] }[] =>
  item.accounts.map((step) => {
    if (step.serves.kind === "listed") throw new Error("a kept map's card always reads as the models it was ticked to serve")
    return { account: { program: step.program, credential: step.credential }, serves: step.serves.models }
  })

const accountsItem = (read: ReadFallbacks<Credential>): Fallbacks<Credential> | undefined => read.fallbacks.find((item) => item.accounts.length > 0)

const listWalkRead = (read: ReadFallbacks<Credential>, fence: Fence, usable: (account: Account) => boolean): ListWalk => {
  const accounts = accountsItem(read)!
  const models = read.fallbacks.find((item) => item.models.length > 0) ?? accounts
  return {
    name: models.name,
    accounts: listedIn(accounts).map((one) => ({ ...one, usable: usable(one.account) })),
    models: models.models,
    comeBack: accounts.comeBack,
    nearlySpent: accounts.nearlySpent,
    fence,
  }
}

type Machine = { readonly name: string; readonly runsHere: (program: ProgramName) => boolean }

const EVERYWHERE: Machine = { name: "every program runs here", runsHere: () => true }
const MACHINES: readonly Machine[] = [
  { name: "only Claude Code runs here", runsHere: (program) => program === CLAUDE },
  { name: "only Pi runs here", runsHere: (program) => program === PI },
]

const cutTo = (map: AccountsMap, runsHere: (card: AccountCard) => boolean): AccountsMap => {
  const here = map.cards.filter(runsHere)
  const ids = here.map((card) => card.id)
  return { ...map, start: machineStartOf(map, runsHere), cards: here, lines: map.lines.filter((line) => ids.includes(line.from) && ids.includes(line.to)) }
}

const accountsHeld = (read: ReadFallbacks<Credential>, here: (account: Account) => boolean): unknown => {
  const item = accountsItem(read)
  return item === undefined ? null : { accounts: listedIn(item).filter((one) => here(one.account)), comeBack: item.comeBack, nearlySpent: item.nearlySpent }
}

const drawnAsAChain = (accounts: AccountsMap): boolean => {
  const order = inMapOrder(accounts)
  const warned = accounts.lines.some((line) => line.on === "warned") ? chained(order, "warned" as const) : []
  return JSON.stringify(accounts.lines) === JSON.stringify([...chained(order, "any-refusal" as const), ...warned])
}

const namesACondition = (accounts: AccountsMap): boolean => accounts.lines.some((line) => (CONDITION_ONS as readonly string[]).includes(line.on))

type Found = { readonly differ: readonly unknown[]; readonly tally: Map<string, number>; readonly compared: number; readonly unchained: number; readonly conditioned: number; readonly cut: number }

const keptCases = (seed: bigint, maps: number, machineOf: (draw: Draw) => Machine): Found => {
  const draw = drawing(seededRandom(seed))
  const differ: unknown[] = []
  const tally = new Map<string, number>()
  let compared = 0
  let unchained = 0
  let conditioned = 0
  let cut = 0
  for (let at = 0; at < SEVERAL_AT_ONCE.length + maps && differ.length < 3; at += 1) {
    const several = SEVERAL_AT_ONCE[at]
    const breadth: Breadth = several === undefined ? "drawn" : "every-pair"
    const pair: Pair = several === undefined ? { accounts: keptAccounts(draw), models: keptModels(draw) } : severalAtOnce(draw, several)
    const read = fallbacksOfMaps<Credential>([pair.accounts, pair.models], cardWords)
    if (read.inexact.length > 0) continue
    const machine = machineOf(draw)
    const runsHere = (card: AccountCard): boolean => machine.runsHere(card.program)
    const onThisMachine = (account: Account): boolean => machine.runsHere(account.program)
    const hereRead = fallbacksOfMaps<Credential>([cutTo(pair.accounts, runsHere), pair.models], cardWords)
    if (hereRead.inexact.length > 0 || JSON.stringify(accountsHeld(hereRead, onThisMachine)) !== JSON.stringify(accountsHeld(read, onThisMachine))) {
      cut += 1
      continue
    }
    const fence = fenceOf(draw)
    const has = hasOf(draw)
    const walk = listWalkRead(read, fence, (account) => has(account) && onThisMachine(account))
    const mapWalk = onMachine(walkOf(pair, fence, has), runsHere)
    const wanted = wantedIn(draw, pair)
    const warnedOff = draw.below(3) === 0 ? draw.pick(ACCOUNTS) : null
    const off = ACCOUNTS.filter((account) => !pair.accounts.cards.some((card) => sameAccount(card, account)))
    const standing = [...pair.accounts.cards.map((card): Account => ({ program: card.program, credential: card.credential })), ...(off.length === 0 ? [] : [draw.pick(off)])]
    compared += 1
    if (!drawnAsAChain(pair.accounts)) unchained += 1
    if (namesACondition(pair.accounts)) conditioned += 1
    for (const here of standing) {
      const standingHere: Standing = { route: routeOn(here, askedOf(draw, pair)), wanted, startedHere: draw.below(4) === 0, warnedOff }
      for (const ledger of ledgersAround(draw, here, standing.filter((account) => !sameAccount(account, here)), breadth)) {
        for (const event of KEPT_EVENTS) {
          const was = decide(standingHere, event, mapWalk, ledger)
          const now = decideOnLists(standingHere, event, walk, ledger)
          tallied(tally, event, now)
          if (!sameDecision(standingHere, event, walk, was, now) && differ.length < 3) differ.push({ at, pair, machine: machine.name, fence, standing: standingHere, event, ledger, was, now })
        }
      }
    }
  }
  return { differ, tally, compared, unchained, conditioned, cut }
}

const KEPT_MAPS = 1_500
const MACHINE_MAPS = 2_000
const KEPT_SEEDS: bigint[] = [SEED + 2n, SEED + 3n, SEED + 4n, SEED + 5n]
const MACHINE_SEEDS: bigint[] = [SEED + 6n, SEED + 7n, SEED + 8n, SEED + 10n]

describe("a kept pair of maps the reader reads as lists with no note decides as those lists", () => {
  test.each(KEPT_SEEDS)(`seeded with %p, on ${KEPT_MAPS} drawn maps (chains in any order, lines added on one condition or removed, branches, skipped and unreached cards, warned lines going elsewhere, models tried in another order than their lines, maps of other names, a lock kept on either), each map from every card and one account off it, on every event, with no account spent, with several limits on its own, with several on its own and all but one other spent, and with random marks on all; first the maps that differ only when several limits are on at once, under every pair of limits with one other account free; each kind of decision on each kind of event reached; set aside, as changed on purpose: after a security block, the wanted model is the one below the blocked one, where the map wanted the one the account then ran`, (seed) => {
    const found = keptCases(seed, KEPT_MAPS, () => EVERYWHERE)
    expect(found.differ).toEqual([])
    expect(reached(found.tally)).toEqual(REACHED)
    expect(found.cut).toBe(0)
    expect([found.unchained > found.compared / 5, found.conditioned > found.compared / 20]).toEqual([true, true])
  })

  test.each(MACHINE_SEEDS)(`seeded with %p, the same on ${MACHINE_MAPS} drawn maps on a machine that runs one program only; set aside, as changed on purpose: a map whose accounts on this machine read as other lists than the whole map's, since today a machine drops every line to or from an account that runs elsewhere, so a chain through it stops there, and the lists pass over that account`, (seed) => {
    const found = keptCases(seed, MACHINE_MAPS, (draw) => draw.pick(MACHINES))
    expect(found.differ).toEqual([])
    expect(reached(found.tally)).toEqual(REACHED)
    expect([found.cut > 0, found.compared > found.cut / 4]).toEqual([true, true])
  })
})

const ladderDrawn = (draw: Draw): Ladder => {
  const accounts = draw.some(ACCOUNTS)
  const rungs = accounts.map((account) => routeOn(account, { target: draw.pick(TARGETS.slice(0, 3)), effort: null }))
  return { name: NAME, rungs, onWarning: draw.pick(["stay", "handOff"] as const), returnOnReset: draw.coin(), onRefusal: null, serves: [] }
}

const listsOfLadder = (ladder: Ladder): Drawn => ({
  accounts: ladder.rungs.map((rung) => ({ account: accountOf(rung), serves: [rung.model === null ? { kind: "default" } : { kind: "model", model: rung.model }] })),
  models: [],
  comeBack: ladder.returnOnReset,
  nearlySpent: ladder.onWarning === "handOff" ? "move-on" : "stay",
})

describe("a ladder of its own accounts read as two lists", () => {
  test(`decides as the old ladder's walk did with the fix that holds a Tendy at its reset's wake, on ${CASES} seeded cases, with the oracle's own set-asides`, () => {
    const draw = drawing(seededRandom(SEED + 1n))
    const differ: unknown[] = []
    for (let at = 0; at < CASES && differ.length < 3; at += 1) {
      const ladder = ladderDrawn(draw)
      const fence = fenceOf(draw)
      const has = hasOf(draw)
      const rung = draw.pick(ladder.rungs)
      const route = draw.coin() ? rung : routeOn(draw.pick(ACCOUNTS), { target: draw.pick(TARGETS.slice(0, 3)), effort: null })
      const standing: Standing = { route: draw.coin() ? route : { ...rung, model: draw.pick([null, ModelId.spelled("big")]) }, wanted: null, startedHere: draw.coin(), warnedOff: draw.coin() ? null : draw.pick(ACCOUNTS) }
      const event = eventOf(draw)
      const ledger = ledgerOf(draw)
      const old = ladderWalkOf(ladder, fence, has)
      const walk = listWalkOf(listsOfLadder(ladder), fence, has)
      const offLadder = !old.rungs.some((one) => sameAccount(accountOf(one), accountOf(standing.route)))
      const unusable = walk.accounts.some((one) => !one.usable && sameAccount(one.account, accountOf(standing.route))) || ladder.rungs.some((one) => sameAccount(accountOf(one), accountOf(standing.route))) === offLadder
      const aside = pairOfLadder(ladder, sameRoute).inexact !== null || unusable || (offLadder && (event.kind === "warned" || (event.kind === "refused" && event.refusal.kind === "content-refused")))
      const was = decideOnLadder(standing, event, old, ledger)
      const now = decideOnLists(standing, event, walk, ledger)
      if (!aside && !sameMove(was, now)) differ.push({ at, ladder, fence, standing, event, ledger, was, now })
    }
    expect(differ).toEqual([])
  })
})
