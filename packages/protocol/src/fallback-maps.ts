import { decodeWith, flag, list, nullable, refined, struct, union, whole, words, type Decoded, type Decoder } from "./decode"
import { CARD_STEP_X, CARD_STEP_Y, isKeptLadder, isKeptWithBack, keptBackMapCodec, keptLadderCodec, mapOfKeptBack, fallbackMapCodec, type FallbackMap, type KeptLadder, type Place, type RouteOf, type SameRoute } from "./fallbacks"
import { CardId, Effort, LadderName, ModelId, ProgramName, RoleId, TendyId } from "./ids"
import { REST } from "./picks"

export const LIMIT_KINDS = ["five-hour", "weekly", "budget", "usage"] as const

export type LimitKind = (typeof LIMIT_KINDS)[number]

const LIMIT_PATTERNS: readonly (readonly [RegExp, LimitKind])[] = [
  [/(?<![0-9a-z])(?:5|five)[- _]?hours?(?![0-9a-z])/i, "five-hour"],
  [/(?<![0-9a-z])(?:weekly|(?:7|seven)[- _]?days?)(?![0-9a-z])/i, "weekly"],
  [/(?<![0-9a-z])budget(?![0-9a-z])/i, "budget"],
]

export const limitOf = (window: string): LimitKind => LIMIT_PATTERNS.find(([pattern]) => pattern.test(window))?.[1] ?? "usage"

export const LIMITS_REPORTED = {
  "claude-code": ["five-hour", "weekly", "usage"],
  codex: ["five-hour", "weekly", "usage"],
  pi: ["budget", "usage"],
  opencode: [],
} as const satisfies Readonly<Record<string, readonly LimitKind[]>>

export const limitsReportedBy = (kind: string): readonly LimitKind[] => (Object.hasOwn(LIMITS_REPORTED, kind) ? LIMITS_REPORTED[kind as keyof typeof LIMITS_REPORTED] : [])

export const ACCOUNT_CONDITIONS = [...LIMIT_KINDS, "rate-limited", "overloaded", "server-error", "signed-out", "warned", "any-refusal"] as const

export type AccountCondition = (typeof ACCOUNT_CONDITIONS)[number]

export const MODEL_CONDITIONS = ["security-blocker"] as const

export type ModelCondition = (typeof MODEL_CONDITIONS)[number]

export type MapApplies = { readonly kind: "everything" } | { readonly kind: "roles"; readonly roles: readonly RoleId[] } | { readonly kind: "gardens"; readonly gardens: readonly TendyId[] }

export type ModelTarget = { readonly kind: "model"; readonly model: ModelId } | { readonly kind: "default" }

export type AccountCard<C> = {
  readonly id: CardId
  readonly program: ProgramName
  readonly credential: C
  readonly serves: readonly ModelTarget[]
  readonly restore: boolean
  readonly at: Place
}

export type ModelCard = { readonly id: CardId; readonly target: ModelTarget; readonly effort: Effort | null; readonly at: Place }

export type LineOn<On> = { readonly from: CardId; readonly on: On; readonly to: CardId }

export type AccountLine = LineOn<AccountCondition>

export type ModelLine = LineOn<ModelCondition>

export type AccountsMap<C> = {
  readonly kind: "accounts"
  readonly name: LadderName
  readonly applies: MapApplies
  readonly start: CardId | null
  readonly cards: readonly AccountCard<C>[]
  readonly lines: readonly AccountLine[]
}

export type ModelsMap = {
  readonly kind: "models"
  readonly name: LadderName
  readonly applies: MapApplies
  readonly start: CardId | null
  readonly cards: readonly ModelCard[]
  readonly lines: readonly ModelLine[]
}

export type FallbackItem<C> = AccountsMap<C> | ModelsMap

export type Read<C> = { readonly maps: readonly FallbackItem<C>[]; readonly inexact: string | null }

const KIND_WORDS: Readonly<Record<FallbackItem<unknown>["kind"], string>> = { accounts: "Accounts", models: "Models" }

const sameTarget = (a: ModelTarget, b: ModelTarget): boolean => a.kind === b.kind && (a.kind === "default" || (b.kind === "model" && a.model === b.model))

const targetOf = (model: ModelId | null): ModelTarget => (model === null ? { kind: "default" } : { kind: "model", model })

const accountOnly = <C>(route: RouteOf<C>): RouteOf<C> => ({ program: route.program, credential: route.credential, model: null, effort: null })

const placed = (column: number, row: number): Place => ({ x: column * CARD_STEP_X, y: row * CARD_STEP_Y })

const accountId = (at: number): CardId => CardId.spelled(`account-${at + 1}`)

const modelId = (at: number): CardId => CardId.spelled(`model-${at + 1}`)

const appliesOf = (serves: readonly RoleId[]): MapApplies => (serves.includes(REST) ? { kind: "everything" } : { kind: "roles", roles: serves })

type Model = { readonly target: ModelTarget; readonly effort: Effort | null }

const sameModel = (a: Model, b: Model): boolean => sameTarget(a.target, b.target) && a.effort === b.effort

type Account<C> = { readonly route: RouteOf<C>; serves: ModelTarget[]; readonly ranked: boolean; readonly restore: boolean }

type Gathered<C> = {
  readonly accounts: Account<C>[]
  readonly models: Model[]
  readonly accountOf: (route: RouteOf<C>) => number
  readonly modelOf: (route: RouteOf<C>) => number
  readonly shared: readonly (readonly [number, number])[]
}

const gather = <C>(routes: readonly RouteOf<C>[], same: SameRoute<C>, restore: (at: number) => boolean): Gathered<C> => {
  const accounts: Account<C>[] = []
  const models: Model[] = []
  const shared: (readonly [number, number])[] = []
  const firstOn = new Map<number, number>()
  const accountOf = (route: RouteOf<C>): number => accounts.findIndex((one) => same(accountOnly(one.route), accountOnly(route)))
  const modelOf = (route: RouteOf<C>): number => models.findIndex((one) => sameModel(one, { target: targetOf(route.model), effort: route.effort }))
  routes.forEach((route, at) => {
    const target = targetOf(route.model)
    const known = accountOf(route)
    if (known < 0) {
      firstOn.set(accounts.length, at)
      accounts.push({ route, serves: [target], ranked: true, restore: restore(at) })
    }
    if (known >= 0 && !accounts[known]!.serves.some((one) => sameTarget(one, target))) accounts[known]!.serves.push(target)
    if (known >= 0) shared.push([firstOn.get(known)!, at])
    if (modelOf(route) < 0) models.push({ target, effort: route.effort })
  })
  return { accounts, models, accountOf, modelOf, shared }
}

const chained = (ids: readonly CardId[], on: AccountCondition): readonly AccountLine[] =>
  ids.flatMap((from, at) => [...(at > 0 ? [{ from, on, to: ids[0]! }] : []), ...(at + 1 < ids.length ? [{ from, on, to: ids[at + 1]! }] : [])])

const accountCards = <C>(accounts: readonly Account<C>[]): readonly AccountCard<C>[] =>
  accounts.map((one, at) => ({ id: accountId(at), program: one.route.program, credential: one.route.credential, serves: one.serves, restore: one.restore, at: one.ranked ? placed(0, at) : placed(1, at) }))

const modelCards = (models: readonly Model[]): readonly ModelCard[] => models.map((one, at) => ({ id: modelId(at), target: one.target, effort: one.effort, at: placed(0, at) }))

const unique = <T>(items: readonly T[], same: (a: T, b: T) => boolean): readonly T[] => items.filter((one, at) => items.findIndex((other) => same(one, other)) === at)

const sameLine = <On>(a: LineOn<On>, b: LineOn<On>): boolean => a.from === b.from && a.on === b.on && a.to === b.to

export const pairOfLadder = <C>(ladder: KeptLadder<C>, same: SameRoute<C>): Read<C> => {
  const gathered = gather(ladder.rungs, same, () => ladder.returnOnReset)
  const ranked = gathered.accounts.map((_, at) => accountId(at))
  const refusal = ladder.onRefusal
  const security: ModelLine[] = []
  if (refusal !== null) {
    for (const rung of ladder.rungs) {
      const fallback: RouteOf<C> = { program: refusal.program, credential: refusal.credential ?? rung.credential, model: refusal.model, effort: refusal.effort }
      const target = targetOf(fallback.model)
      const known = gathered.accountOf(fallback)
      if (known < 0) gathered.accounts.push({ route: fallback, serves: [target], ranked: false, restore: false })
      if (known >= 0 && !gathered.accounts[known]!.serves.some((one) => sameTarget(one, target))) gathered.accounts[known]!.serves.push(target)
      if (gathered.modelOf(fallback) < 0) gathered.models.push({ target, effort: fallback.effort })
      const from = gathered.modelOf(rung)
      const to = gathered.modelOf(fallback)
      if (from !== to) security.push({ from: modelId(from), on: "security-blocker", to: modelId(to) })
    }
  }
  const lines = [...chained(ranked, "any-refusal"), ...(ladder.onWarning === "handOff" ? chained(ranked, "warned") : [])]
  const applies = appliesOf(ladder.serves)
  const accounts: AccountsMap<C> = { kind: "accounts", name: ladder.name, applies, start: ranked[0] ?? null, cards: accountCards(gathered.accounts), lines }
  const models: ModelsMap = { kind: "models", name: ladder.name, applies, start: gathered.models.length === 0 ? null : modelId(0), cards: modelCards(gathered.models), lines: unique(security, sameLine) }
  const pair = gathered.shared[0]
  const sharedWords = pair === undefined ? null : `rungs ${pair[0] + 1} and ${pair[1] + 1} of the ladder ${ladder.name} are on one account, so one card serves both models and a usage refusal no longer changes model within it`
  const blocked = `the ladder ${ladder.name} falls back on a refused request, and a security blocker now locks that model for the rest of the session`
  const blockedWords = refusal !== null && refusal.back === "nextMessage" ? `${blocked}: it no longer comes back on the next message` : blocked
  const refusalWords = refusal === null ? null : blockedWords
  return { maps: [accounts, models], inexact: [sharedWords, refusalWords].filter((one) => one !== null).join("; ") || null }
}

export const pairOfChain = <C>(name: LadderName, routes: readonly RouteOf<C>[], serves: readonly RoleId[], same: SameRoute<C>): readonly FallbackItem<C>[] =>
  pairOfLadder({ name, rungs: routes, onWarning: "stay", returnOnReset: true, onRefusal: null, serves }, same).maps

const ONE_MAP_CONDITIONS: Readonly<Record<string, AccountCondition | null>> = {
  spent: "usage",
  "spend-limit": "budget",
  "rate-limited": "rate-limited",
  overloaded: "overloaded",
  "server-error": "server-error",
  "signed-out": "signed-out",
  warned: "warned",
  "any-refusal": "any-refusal",
}

export const pairOfOneMap = <C>(map: FallbackMap<C>, same: SameRoute<C>): Read<C> => {
  const ordered = [...map.cards].sort((a, b) => (a.id === map.start ? -1 : b.id === map.start ? 1 : 0))
  const restored = (route: RouteOf<C>): boolean => map.lines.some((line) => line.on === "free-again" && same(accountOnly(map.cards.find((card) => card.id === line.to)!.route), accountOnly(route)))
  const gathered = gather(
    ordered.map((card) => card.route),
    same,
    (at) => restored(ordered[at]!.route),
  )
  const routeOf = (id: CardId): RouteOf<C> | null => map.cards.find((card) => card.id === id)?.route ?? null
  const ends = map.lines.flatMap((line) => {
    const from = routeOf(line.from)
    const to = routeOf(line.to)
    return from === null || to === null ? [] : [{ on: line.on, from, to }]
  })
  const accountLines = ends.flatMap(({ on, from, to }): readonly AccountLine[] => {
    const condition = ONE_MAP_CONDITIONS[on] ?? null
    const [a, b] = [gathered.accountOf(from), gathered.accountOf(to)]
    return condition === null || a === b ? [] : [{ from: accountId(a), on: condition, to: accountId(b) }]
  })
  const modelLines = ends.flatMap(({ on, from, to }): readonly ModelLine[] => {
    const [m, n] = [gathered.modelOf(from), gathered.modelOf(to)]
    return on !== "content-refused" || m === n ? [] : [{ from: modelId(m), on: "security-blocker", to: modelId(n) }]
  })
  const applies = appliesOf(map.serves)
  const accounts: AccountsMap<C> = { kind: "accounts", name: map.name, applies, start: gathered.accounts.length === 0 ? null : accountId(0), cards: accountCards(gathered.accounts), lines: unique(accountLines, sameLine) }
  const models: ModelsMap = { kind: "models", name: map.name, applies, start: gathered.models.length === 0 ? null : modelId(0), cards: modelCards(gathered.models), lines: unique(modelLines, sameLine) }
  const pair = gathered.shared[0]
  const inexact = pair === undefined ? null : `cards ${ordered[pair[0]]!.id} and ${ordered[pair[1]]!.id} of the fallback map ${map.name} are on one account, so one card serves both models`
  return { maps: [accounts, models], inexact }
}

type Shaped = { readonly kind: FallbackItem<unknown>["kind"]; readonly name: LadderName; readonly start: CardId | null; readonly cards: readonly { readonly id: CardId }[]; readonly lines: readonly LineOn<string>[] }

const shapeRefusal = (map: Shaped): string | null => {
  const called = `the ${KIND_WORDS[map.kind]} map ${map.name}`
  const ids = map.cards.map((card) => card.id)
  const twice = ids.find((id, at) => ids.indexOf(id) !== at)
  if (twice !== undefined) return `${called} has two cards ${twice}`
  if (map.start === null && ids.length > 0) return `${called} has cards and no start`
  if (map.start !== null && !ids.includes(map.start)) return `${called} starts at ${map.start}, and it has no card ${map.start}`
  for (const [at, line] of map.lines.entries()) {
    const missing = [line.from, line.to].find((id) => !ids.includes(id))
    if (missing !== undefined) return `${called} has a line from ${line.from} to ${line.to}, and it has no card ${missing}`
    if (line.from === line.to) return `${called} has a line from ${line.from} to ${line.to} itself`
    if (map.lines.findIndex((other) => sameLine(other, line)) !== at) return `${called} has the line from ${line.from} on ${line.on} to ${line.to} twice`
  }
  return null
}

const accountsRefusal =
  <C>(same: SameRoute<C>) =>
  (map: AccountsMap<C>): string | null => {
    const shape = shapeRefusal(map)
    if (shape !== null) return shape
    const route = (card: AccountCard<C>): RouteOf<C> => ({ program: card.program, credential: card.credential, model: null, effort: null })
    for (const [at, card] of map.cards.entries()) {
      const other = map.cards.slice(0, at).find((one) => same(route(one), route(card)))
      if (other !== undefined) return `the Accounts map ${map.name} has two cards on one account: ${other.id} and ${card.id}`
      if (card.serves.length === 0) return `the account card ${card.id} of the Accounts map ${map.name} serves no model: tick at least one`
    }
    return null
  }

const modelsRefusal = (map: ModelsMap): string | null => {
  const shape = shapeRefusal(map)
  if (shape !== null) return shape
  for (const [at, card] of map.cards.entries()) {
    const other = map.cards.slice(0, at).find((one) => sameModel(one, card))
    if (other !== undefined) return `the Models map ${map.name} has two cards for one model and effort: ${other.id} and ${card.id}`
  }
  return null
}

const place = struct<Place>({ x: whole, y: whole })

const applies = union<MapApplies>({ everything: {}, roles: { roles: list(RoleId) }, gardens: { gardens: list(TendyId) } })

export const modelTarget = union<ModelTarget>({ model: { model: ModelId }, default: {} })

export const fallbackItemCodec = <C>(credential: Decoder<C>, same: SameRoute<C>): Decoder<FallbackItem<C>> => {
  const accountCard = struct<AccountCard<C>>({ id: CardId, program: ProgramName, credential, serves: list(modelTarget), restore: flag, at: place })
  const modelCard = struct<ModelCard>({ id: CardId, target: modelTarget, effort: nullable(Effort), at: place })
  const accountLine = struct<AccountLine>({ from: CardId, on: words(ACCOUNT_CONDITIONS), to: CardId })
  const modelLine = struct<ModelLine>({ from: CardId, on: words(MODEL_CONDITIONS), to: CardId })
  const item = union<FallbackItem<C>>({
    accounts: { name: LadderName, applies, start: nullable(CardId), cards: list(accountCard), lines: list(accountLine) },
    models: { name: LadderName, applies, start: nullable(CardId), cards: list(modelCard), lines: list(modelLine) },
  })
  return refined(item, (map) => (map.kind === "accounts" ? accountsRefusal(same)(map) : modelsRefusal(map)))
}

const APPLIES_WORDS = { role: "a role takes one", garden: "a garden takes one", everything: "one map of a kind applies to everything" }

const appliedTo = (one: MapApplies): readonly string[] => {
  if (one.kind === "everything") return ["everything"]
  if (one.kind === "roles") return one.roles.map((role) => `the role ${role}`)
  return one.gardens.map((garden) => `the garden ${garden}`)
}

const ruleFor = (both: string): string => {
  if (both === "everything") return APPLIES_WORDS.everything
  return both.startsWith("the role") ? APPLIES_WORDS.role : APPLIES_WORDS.garden
}

export const appliesClash = <C>(maps: readonly FallbackItem<C>[]): string | null => {
  const clashes = maps.flatMap((map, at) =>
    maps
      .slice(0, at)
      .filter((other) => other.kind === map.kind)
      .flatMap((other) => {
        const both = appliedTo(map.applies).find((one) => appliedTo(other.applies).includes(one))
        return both === undefined ? [] : [`the ${KIND_WORDS[map.kind]} maps ${other.name} and ${map.name} both apply to ${both}: ${ruleFor(both)}`]
      }),
  )
  return clashes[0] ?? null
}

export const isMapOfAKind = (item: unknown): boolean => typeof item === "object" && item !== null && "kind" in item

export const keptFallbacksOf =
  <C>(credential: Decoder<C>, same: SameRoute<C>) =>
  (item: unknown): Decoded<Read<C>> => {
    if (isMapOfAKind(item)) {
      const read = decodeWith(fallbackItemCodec(credential, same), item)
      return read.kind === "refused" ? read : { kind: "decoded", value: { maps: [read.value], inexact: null } }
    }
    if (isKeptLadder(item)) {
      const read = decodeWith(keptLadderCodec(credential), item)
      return read.kind === "refused" ? read : { kind: "decoded", value: pairOfLadder(read.value, same) }
    }
    if (isKeptWithBack(item)) {
      const read = decodeWith(keptBackMapCodec(credential), item)
      return read.kind === "refused" ? read : { kind: "decoded", value: pairOfOneMap(mapOfKeptBack(read.value, same), same) }
    }
    const read = decodeWith(fallbackMapCodec(credential, same), item)
    return read.kind === "refused" ? read : { kind: "decoded", value: pairOfOneMap(read.value, same) }
  }
