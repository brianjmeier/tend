import { CardId, LadderName, LIMIT_KINDS, limitOf, type TendyId, pairOfLadder, reachedFrom, REST, sameTarget, type ModelTarget, type AccountCard as KeptAccountCard, type AccountCondition, type AccountLine, type AccountsMap as KeptAccountsMap, type At, type FallbackItem as KeptItem, type ModelCard, type ModelId, type ModelLine, type ModelsMap, type ProgramName, type RoleId } from "../../../../packages/protocol/src/index"
import { sameRoute, type Credential, type Effort, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { accountOf, freeAt, isFree, sameAccount, type Account, type Ledger, type Mark } from "./ledger"

export { CardId, LadderName, REST }

export type CredentialKind = Credential["kind"]

export type FencedProgram = { readonly program: ProgramName; readonly kinds: readonly CredentialKind[] }

export type Fence = {
  readonly programs: readonly ProgramName[] | null
  readonly kinds: readonly FencedProgram[]
  readonly denyProviders: readonly string[]
}

export const ANYTHING: Fence = { programs: null, kinds: [], denyProviders: [] }

export type OnWarning = "stay" | "handOff"

export type BackAfterRefusal = "nextMessage" | "stay"

export type OnRefusal = {
  readonly program: ProgramName
  readonly credential: Credential | null
  readonly model: ModelId | null
  readonly effort: Effort | null
  readonly back: BackAfterRefusal
}

export type Ladder = {
  readonly name: LadderName
  readonly rungs: readonly Route[]
  readonly onWarning: OnWarning
  readonly returnOnReset: boolean
  readonly onRefusal: OnRefusal | null
  readonly serves: readonly RoleId[]
}

const KIND_WORDS: Readonly<Record<CredentialKind, string>> = { home: "an account home", tag: "a key tag", own: "its own sign-in" }

export const providerOf = (model: ModelId): string | null => {
  const slash = model.indexOf("/")
  return slash < 0 ? null : model.slice(0, slash)
}

export const fenceRefuses = (fence: Fence, route: Route): string | null => {
  if (fence.programs !== null && !fence.programs.includes(route.program)) return `the program ${route.program} is outside its fence`
  const kinds = fence.kinds.find((fenced) => fenced.program === route.program)?.kinds ?? null
  if (kinds !== null && !kinds.includes(route.credential.kind)) return `${route.program} on ${KIND_WORDS[route.credential.kind]} is outside its fence`
  const provider = route.model === null ? null : providerOf(route.model)
  if (provider !== null && fence.denyProviders.includes(provider)) return `the provider ${provider} is outside its fence`
  return null
}

export const refusalRoute = (onRefusal: OnRefusal, current: Route): Route | null => {
  if (onRefusal.credential === null && onRefusal.program !== current.program) return null
  return { program: onRefusal.program, credential: onRefusal.credential ?? current.credential, model: onRefusal.model, effort: onRefusal.effort }
}

export type AccountsMap = KeptAccountsMap<Credential>

export type AccountCard = KeptAccountCard<Credential>

export type FallbackItem = KeptItem<Credential>

export type Pair = { readonly accounts: AccountsMap; readonly models: ModelsMap }

const noModels = (name: LadderName): ModelsMap => ({ kind: "models", name, applies: { kind: "everything" }, start: null, cards: [], lines: [] })

const isAccounts = (item: FallbackItem): item is AccountsMap => item.kind === "accounts"

const isModels = (item: FallbackItem): item is ModelsMap => item.kind === "models"

export const pairIn = (items: readonly FallbackItem[]): Pair => {
  const accounts = items.find(isAccounts)
  if (accounts === undefined) throw new Error("no Accounts map among the items")
  return { accounts, models: items.find(isModels) ?? noModels(accounts.name) }
}

export const itemsOf = (ladder: Ladder): readonly FallbackItem[] => pairOfLadder(ladder, sameRoute).maps

export const pairOf = (ladder: Ladder): Pair => pairIn(itemsOf(ladder))

const accountOfCard = (card: AccountCard): Account => ({ program: card.program, credential: card.credential })

const servedRoute = (card: AccountCard, model: ModelId | null, effort: Effort | null): Route => ({ program: card.program, credential: card.credential, model, effort })

export const crossingOfAccounts = (accounts: AccountsMap, fence: Fence): string | null => {
  const crossings = accounts.cards.flatMap((card) =>
    card.serves.flatMap((target) => {
      const why = fenceRefuses(fence, servedRoute(card, target.kind === "model" ? target.model : null, null))
      return why === null ? [] : [`the card ${card.id} (${card.program}): ${why}`]
    }),
  )
  return crossings[0] ?? null
}

export const crossingOf = (pair: Pair, fence: Fence): string | null => crossingOfAccounts(pair.accounts, fence)

export const malformed = (ladder: Ladder): string | null => {
  const onRefusal = ladder.onRefusal
  if (onRefusal === null || onRefusal.credential !== null) return null
  if (ladder.rungs.every((rung) => rung.program === onRefusal.program)) return null
  return `the ladder ${ladder.name}'s refusal route names no credential on ${onRefusal.program}, another program than its rungs'`
}

const appliesToRole = (item: FallbackItem, role: RoleId): boolean => item.applies.kind === "roles" && item.applies.roles.includes(role)

const appliesToEverything = (item: FallbackItem): boolean => item.applies.kind === "everything"

const appliesToGarden = (item: FallbackItem, garden: TendyId): boolean => item.applies.kind === "gardens" && item.applies.gardens.includes(garden)

const nearest = <M extends FallbackItem>(maps: readonly M[], around: readonly TendyId[], fits: (map: M) => boolean): M | null => around.flatMap((garden) => maps.filter((map) => appliesToGarden(map, garden) && fits(map)))[0] ?? null

export type Serving = { readonly accounts: AccountsMap | null; readonly models: ModelsMap | null }

export const servingOf = (items: readonly FallbackItem[], role: RoleId, around: readonly TendyId[], fence: Fence): Serving => {
  const accounts = items.filter(isAccounts)
  const models = items.filter(isModels)
  const uncrossed = (map: AccountsMap): boolean => crossingOfAccounts(map, fence) === null
  return {
    accounts: accounts.find((map) => appliesToRole(map, role)) ?? nearest(accounts, around, uncrossed) ?? accounts.find((map) => appliesToEverything(map) && uncrossed(map)) ?? null,
    models: models.find((map) => appliesToRole(map, role)) ?? nearest(models, around, () => true) ?? models.find(appliesToEverything) ?? null,
  }
}

export type WalkAccount = AccountCard & { readonly usable: boolean }

export type Walk = {
  readonly accounts: { readonly start: CardId | null; readonly cards: readonly WalkAccount[]; readonly lines: readonly AccountLine[] }
  readonly models: { readonly name: LadderName | null; readonly start: CardId | null; readonly cards: readonly ModelCard[]; readonly lines: readonly ModelLine[] }
  readonly fence: Fence
}

export const NOWHERE = (fence: Fence): Walk => ({ accounts: { start: null, cards: [], lines: [] }, models: { name: null, start: null, cards: [], lines: [] }, fence })

export const walkOf = (pair: Pair, fence: Fence, has: (account: Account) => boolean): Walk => ({
  accounts: { start: pair.accounts.start, cards: pair.accounts.cards.map((card) => ({ ...card, usable: has(accountOfCard(card)) })), lines: pair.accounts.lines },
  models: { name: pair.models.name, start: pair.models.start, cards: pair.models.cards, lines: pair.models.lines },
  fence,
})

export type Wanted = { readonly map: LadderName; readonly target: ModelTarget; readonly effort: Effort | null; readonly locked: boolean }

type Want = { readonly card: CardId; readonly locked: boolean }

export type Standing = { readonly route: Route; readonly wanted: Wanted | null; readonly startedHere: boolean; readonly warnedOff: Account | null }

export type RoutingEvent = { readonly kind: "refused"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "wake" } | { readonly kind: "idle" } | { readonly kind: "pinned" }

export type Why = { readonly kind: "left"; readonly refusal: ModelRefusal } | { readonly kind: "warned" } | { readonly kind: "returned" } | { readonly kind: "freed" } | { readonly kind: "pinned" }

export type Decision =
  | { readonly kind: "stay" }
  | { readonly kind: "move"; readonly to: Route; readonly wanted: Wanted | null; readonly why: Why }
  | { readonly kind: "hold"; readonly until: At | null }

const STAY: Decision = { kind: "stay" }

const earliest = (ends: readonly At[]): At | null => ends.reduce<At | null>((first, end) => (first === null || Date.parse(end) < Date.parse(first) ? end : first), null)

const every = (): boolean => true

const walkedFrom = <L extends { readonly from: CardId; readonly to: CardId }>(start: CardId | null, lines: readonly L[]): readonly CardId[] => (start === null ? [] : [start, ...reachedFrom(lines, start, every)])

const onTheWay = <L extends { readonly from: CardId; readonly to: CardId }>(start: CardId | null, lines: readonly L[], to: CardId): readonly CardId[] => {
  if (start === null || start === to) return []
  const before = walkedFrom(
    start,
    lines.filter((line) => line.from !== to && line.to !== to),
  )
  return walkedFrom(start, lines).filter((one) => before.includes(one) && reachedFrom(lines, one, every).includes(to))
}

const modelOfRoute = (models: Walk["models"], route: Route): ModelCard | null => {
  const matches = (card: ModelCard): boolean => (card.target.kind === "default" ? route.model === null : card.target.model === route.model)
  return models.cards.find((card) => matches(card) && card.effort === route.effort) ?? models.cards.find(matches) ?? null
}

const wantOf = (models: Walk["models"], wanted: Wanted | null): Want | null => {
  const kept = wanted === null || wanted.map !== models.name ? undefined : models.cards.find((card) => sameTarget(card.target, wanted.target) && card.effort === wanted.effort)
  if (kept !== undefined && wanted !== null) return { card: kept.id, locked: wanted.locked }
  return models.start === null ? null : { card: models.start, locked: false }
}

const wantedOf = (models: Walk["models"], want: Want | null): Wanted | null => {
  const card = want === null ? undefined : models.cards.find((one) => one.id === want.card)
  return card === undefined || want === null || models.name === null ? null : { map: models.name, target: card.target, effort: card.effort, locked: want.locked }
}

const runner = (walk: Walk) => {
  const models = walk.models
  const cardOf = (id: CardId): ModelCard | null => models.cards.find((card) => card.id === id) ?? null
  const inMapOrder = [...walkedFrom(models.start, models.lines), ...models.cards.map((card) => card.id)].filter((id, at, all) => all.indexOf(id) === at)
  const allowed = (route: Route): boolean => fenceRefuses(walk.fence, route) === null
  return (card: WalkAccount, want: Want | null): Route | null => {
    if (!card.usable) return null
    if (models.cards.length === 0 || want === null) {
      const target = card.serves[0] ?? null
      const route = target === null ? null : servedRoute(card, target.kind === "model" ? target.model : null, null)
      return route !== null && allowed(route) ? route : null
    }
    const below = walkedFrom(want.card, models.lines)
    const order = want.locked ? below : [...below, ...inMapOrder.filter((id) => !below.includes(id))]
    const routes = order.flatMap((id) => {
      const model = cardOf(id)
      if (model === null || !card.serves.some((target) => sameTarget(target, model.target))) return []
      const route = servedRoute(card, model.target.kind === "model" ? model.target.model : null, model.effort)
      return allowed(route) ? [route] : []
    })
    return routes[0] ?? null
  }
}

type Placed = { readonly card: WalkAccount; readonly route: Route }

export const orderOf = (walk: Walk, wanted: Wanted | null): readonly Route[] => {
  const runs = runner(walk)
  const want = wantOf(walk.models, wanted)
  return walkedFrom(walk.accounts.start, walk.accounts.lines).flatMap((id) => {
    const card = walk.accounts.cards.find((one) => one.id === id)
    const route = card === undefined ? null : runs(card, want)
    return route === null ? [] : [route]
  })
}

const conditionsOf = (refusal: ModelRefusal): readonly AccountCondition[] => {
  if (refusal.kind === "spent") return [limitOf(refusal.window)]
  if (refusal.kind === "spend-limit") return ["budget"]
  if (refusal.kind === "content-refused") return []
  return [refusal.kind]
}

const MARKED: Readonly<Record<string, AccountCondition>> = { signed_out: "signed-out", rate_limited: "rate-limited", spend_limit: "budget" }

const conditionOfMark = (mark: Mark): AccountCondition => MARKED[mark.window] ?? limitOf(mark.window)

const isLimit = (on: AccountCondition): boolean => (LIMIT_KINDS as readonly AccountCondition[]).includes(on)

const tiersOf = (exact: readonly AccountCondition[]): readonly (readonly AccountCondition[])[] => [exact, ...(exact.some(isLimit) ? [["usage"] as const] : []), ["any-refusal"]]

export const decide = (standing: Standing, event: RoutingEvent, walk: Walk, ledger: Ledger): Decision => {
  const current = standing.route
  const here = accountOf(current)
  const wanted = wantOf(walk.models, standing.wanted)
  const runs = runner(walk)
  const free = (route: Route): boolean => isFree(ledger, accountOf(route))
  const warnedOff = (route: Route): boolean => standing.warnedOff !== null && sameAccount(standing.warnedOff, accountOf(route))
  const accountCard = (id: CardId): WalkAccount | null => walk.accounts.cards.find((one) => one.id === id) ?? null
  const placedAll = (ids: readonly CardId[], want: Want | null): readonly Placed[] =>
    ids.flatMap((id) => {
      const card = accountCard(id)
      const route = card === null ? null : runs(card, want)
      return card === null || route === null ? [] : [{ card, route }]
    })
  const ranked = placedAll(walkedFrom(walk.accounts.start, walk.accounts.lines), wanted)
  const routes = ranked.map((one) => one.route)
  const rankOf = (route: Route): number => {
    const rank = routes.findIndex((rung) => sameAccount(accountOf(rung), accountOf(route)))
    return rank < 0 ? routes.length : rank
  }
  const card = walk.accounts.cards.find((one) => sameAccount(accountOfCard(one), here) && runs(one, wanted) !== null) ?? null
  const along = (takes: (line: AccountLine) => boolean): readonly Route[] =>
    card === null ? routes : placedAll(reachedFrom(walk.accounts.lines, card.id, takes), wanted).map((one) => one.route)
  const otherIn = (candidates: readonly Route[]): Route | null => candidates.find((route) => !sameAccount(accountOf(route), here) && free(route)) ?? null
  const freeIn = (candidates: readonly Route[]): Route | null => candidates.find((route) => free(route) && !warnedOff(route)) ?? null
  const spentEnds = [...routes, current].filter((route) => !free(route)).map((route) => freeAt(ledger, accountOf(route))).filter((end) => end !== null)
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) }
  const best = freeIn(routes)
  const move = (to: Route, why: Why): Decision => ({ kind: "move", to, wanted: wantedOf(walk.models, wanted), why })
  const followed = (exact: readonly AccountCondition[]) => {
    const tiers = tiersOf(exact)
    return (line: AccountLine): boolean => tiers.find((tier) => walk.accounts.lines.some((one) => one.from === line.from && tier.includes(one.on)))?.includes(line.on) ?? false
  }
  const live = ledger.marks.filter((mark) => sameAccount(mark.account, here) && (mark.until === null || Date.parse(mark.until) > Date.parse(ledger.at)))
  if (event.kind === "refused") {
    const why: Why = { kind: "left", refusal: event.refusal }
    if (event.refusal.kind === "content-refused") {
      const running = modelOfRoute(walk.models, current)
      const from = running?.id ?? wanted?.card ?? null
      const everyAccount = [...walkedFrom(walk.accounts.start, walk.accounts.lines), ...walk.accounts.cards.map((one) => one.id)].filter((id, at, all) => all.indexOf(id) === at)
      const blocked = walk.models.lines
        .filter((line) => line.from === from)
        .flatMap((line) => {
          const locked: Want = { card: line.to, locked: true }
          const stays = card !== null && free(current) ? runs(card, locked) : null
          const onward = stays ?? placedAll(everyAccount, locked).find((one) => free(one.route))?.route ?? null
          return onward === null ? [] : [{ to: onward, wanted: locked }]
        })[0]
      if (blocked !== undefined) return { kind: "move", to: blocked.to, wanted: wantedOf(walk.models, blocked.wanted), why }
    }
    const other = otherIn(along(followed(conditionsOf(event.refusal))))
    if (other !== null) return move(other, why)
    return free(current) ? STAY : hold
  }
  if (event.kind === "warned") {
    const warns = card !== null && walk.accounts.lines.some((line) => line.from === card.id && line.on === "warned")
    const other = warns ? otherIn(along((line) => line.on === "warned")) : null
    return other !== null && !warnedOff(other) ? move(other, { kind: "warned" }) : STAY
  }
  if (event.kind === "pinned") {
    if (best === null) return hold
    return rankOf(best) < rankOf(current) ? move(best, { kind: "pinned" }) : STAY
  }
  if (event.kind === "wake" && !free(current)) {
    const onward = freeIn(along(followed(live.map(conditionOfMark))))
    return onward === null ? hold : move(onward, { kind: "freed" })
  }
  if (card === null) return best !== null && !standing.startedHere ? move(best, { kind: "freed" }) : STAY
  if (standing.startedHere) return STAY
  const restored = placedAll(onTheWay(walk.accounts.start, walk.accounts.lines, card.id), wanted).filter((one) => one.card.restore)
  const freed = freeIn(restored.map((one) => one.route))
  return freed === null ? STAY : move(freed, { kind: "freed" })
}
