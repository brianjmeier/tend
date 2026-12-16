import { flag, list, nullable, refined, struct, union, words, type Decoder } from "./decode"
import {
  CONDITION_WORDS,
  inMapOrder,
  LIMIT_KINDS,
  MARK_CONDITIONS,
  onTheWay,
  REFUSAL_CONDITIONS,
  refusalTakes,
  walkedFrom,
  type AccountCondition,
  type AccountLine,
  MAP_KIND_WORDS,
  modelTarget,
  reachedFrom,
  sameTarget,
  type AccountCard,
  type AccountsMap,
  type FallbackItem,
  type MapApplies,
  type ModelCard,
  type ModelsMap,
  type ModelTarget,
  type SameRoute,
} from "./fallback-maps"
import { CardId, Effort, LadderName, ProgramName, RoleId, TendyId } from "./ids"

export type AccountServes = { readonly kind: "listed" } | { readonly kind: "only"; readonly models: readonly ModelTarget[] }

export type AccountStep<C> = { readonly program: ProgramName; readonly credential: C; readonly serves: AccountServes }

export type ModelStep = { readonly target: ModelTarget; readonly effort: Effort | null }

export const NEARLY_SPENT = ["stay", "move-on"] as const

export type NearlySpent = (typeof NEARLY_SPENT)[number]

export type Fallbacks<C> = {
  readonly kind: "fallbacks"
  readonly name: LadderName
  readonly applies: MapApplies
  readonly accounts: readonly AccountStep<C>[]
  readonly models: readonly ModelStep[]
  readonly comeBack: boolean
  readonly nearlySpent: NearlySpent
}

export type ReadFallbacks<C> = { readonly fallbacks: readonly Fallbacks<C>[]; readonly inexact: readonly string[] }

export const sameModelStep = (a: ModelStep, b: ModelStep): boolean => sameTarget(a.target, b.target) && a.effort === b.effort

const accountOnly = <C>(step: { readonly program: ProgramName; readonly credential: C }) => ({ program: step.program, credential: step.credential, model: null, effort: null })

const modelStepWords = (step: ModelStep): string => `${step.target.kind === "default" ? "the program's default" : step.target.model} · ${step.effort ?? "default effort"}`

const fallbacksRefusal =
  <C>(same: SameRoute<C>, shown: (step: AccountStep<C>) => string) =>
  (item: Fallbacks<C>): string | null => {
    for (const [at, step] of item.accounts.entries()) {
      if (item.accounts.slice(0, at).some((one) => same(accountOnly(one), accountOnly(step)))) return `the fallbacks ${item.name} list ${shown(step)} twice`
      if (step.serves.kind === "only" && step.serves.models.length === 0) return `${shown(step)} on the fallbacks ${item.name} serves no model: let it serve what its program lists, or name one`
    }
    for (const [at, step] of item.models.entries()) {
      if (item.models.slice(0, at).some((one) => sameModelStep(one, step))) return `the fallbacks ${item.name} list ${modelStepWords(step)} twice`
    }
    return null
  }

const appliesCodec = union<MapApplies>({ everything: {}, roles: { roles: list(RoleId) }, gardens: { gardens: list(TendyId) } })

export const fallbacksCodec = <C>(credential: Decoder<C>, same: SameRoute<C>, shown: (step: AccountStep<C>) => string): Decoder<Fallbacks<C>> => {
  const serves = union<AccountServes>({ listed: {}, only: { models: list(modelTarget) } })
  const account = struct<AccountStep<C>>({ program: ProgramName, credential, serves })
  const model = struct<ModelStep>({ target: modelTarget, effort: nullable(Effort) })
  const item = struct<Fallbacks<C>>({
    kind: words(["fallbacks"] as const),
    name: LadderName,
    applies: appliesCodec,
    accounts: list(account),
    models: list(model),
    comeBack: flag,
    nearlySpent: words(NEARLY_SPENT),
  })
  return refined(item, fallbacksRefusal(same, shown))
}

const every = (): boolean => true

const sameOrder = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((one, at) => one === b[at])

const sameSet = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((one) => b.includes(one))

const appliesKey = (applies: MapApplies): string => {
  if (applies.kind === "everything") return "everything"
  if (applies.kind === "roles") return `roles ${[...applies.roles].sort().join(" ")}`
  return `gardens ${[...applies.gardens].sort().join(" ")}`
}

const subsets = <T>(all: readonly T[]): readonly (readonly T[])[] => all.reduce<readonly (readonly T[])[]>((sets, one) => [...sets, ...sets.map((set) => [...set, one])], [[]])

const REFUSED_ONLY: readonly AccountCondition[] = REFUSAL_CONDITIONS.filter((on) => !MARK_CONDITIONS.includes(on))

const leftOn = (lines: readonly AccountLine[]): readonly (readonly AccountCondition[])[] => {
  const named = (on: AccountCondition): boolean => lines.some((line) => line.on === on)
  const limit = (LIMIT_KINDS as readonly AccountCondition[]).find((on) => on !== "usage" && !named(on))
  const marked = [...MARK_CONDITIONS.filter(named), ...(named("usage") && limit !== undefined ? [limit] : [])]
  return [...subsets(marked), ...REFUSED_ONLY.filter(named).map((on) => [on])]
}

const lowered = (said: string): string => `${said.charAt(0).toLowerCase()}${said.slice(1)}`

const leftOnWords = (on: readonly AccountCondition[], lines: readonly AccountLine[]): string => {
  if (on.length > 0) return on.map((one) => lowered(CONDITION_WORDS[one])).join(" and ")
  return lines.some((line) => line.on !== "any-refusal" && line.on !== "warned") ? "a limit or error no line names" : "any limit or error"
}

const accountsAsLists = <C>(map: AccountsMap<C>, cardWords: (card: AccountCard<C>) => string): { readonly steps: readonly AccountStep<C>[]; readonly comeBack: boolean; readonly nearlySpent: NearlySpent; readonly inexact: readonly string[] } => {
  const order = inMapOrder(map)
  const cards = order.flatMap((id) => map.cards.filter((card) => card.id === id))
  const named = `the Accounts map ${map.name}`
  const listed = (ids: readonly CardId[]): string => (ids.length === 0 ? "no other account" : ids.flatMap((id) => cards.filter((card) => card.id === id)).map(cardWords).join(", "))
  const before = (card: AccountCard<C>): readonly CardId[] => order.slice(0, order.indexOf(card.id))
  const others = (card: AccountCard<C>): readonly CardId[] => order.filter((id) => id !== card.id)
  const inexact: string[] = []
  if (cards.length === 0) inexact.push(`${named} has no account: today it still applies and holds the Tendies it serves; on the lists an item with no account is passed over, and the next item that lists accounts serves them`)
  const reached = walkedFrom(map)
  const unreached = cards.find((card) => !reached.includes(card.id))
  if (unreached !== undefined) inexact.push(`${named} never reaches ${cardWords(unreached)} from its start: on the lists it is tried in its turn, after ${listed(before(unreached))}`)
  const leaving = leftOn(map.lines).flatMap((on) =>
    cards.flatMap((card) => {
      const walked = reachedFrom(map.lines, card.id, refusalTakes(map.lines, on))
      return sameOrder(walked, others(card)) ? [] : [{ on, card, walked }]
    }),
  )[0]
  if (leaving !== undefined) inexact.push(`${named}, leaving ${cardWords(leaving.card)} on ${leftOnWords(leaving.on, map.lines)}, tries ${listed(leaving.walked)}: on the lists it tries every other account from the top, ${listed(others(leaving.card))}`)
  const warned = map.lines.filter((line) => line.on === "warned")
  const nearlySpent: NearlySpent = warned.length > 0 ? "move-on" : "stay"
  const warnedTo = (card: AccountCard<C>): readonly CardId[] => (warned.some((line) => line.from === card.id) ? reachedFrom(map.lines, card.id, (line) => line.on === "warned") : [])
  const movingOn = nearlySpent === "stay" ? undefined : cards.find((card) => !sameOrder(warnedTo(card), others(card)))
  if (movingOn !== undefined) inexact.push(`${named}, nearly at a limit on ${cardWords(movingOn)}, moves on to ${listed(warnedTo(movingOn))}: on the lists moving on is one switch, now on, so it moves to the first other free account from the top, ${listed(others(movingOn))}`)
  const restoredFrom = (card: AccountCard<C>): readonly CardId[] => onTheWay(map, card.id).filter((id) => cards.some((one) => one.id === id && one.restore))
  const comingBack = (on: boolean) => cards.find((card) => !sameSet(restoredFrom(card), on ? before(card) : []))
  const marked = cards.filter((card) => card.restore).length * 2 >= cards.length && cards.length > 0
  const comeBack = comingBack(marked) === undefined || comingBack(!marked) !== undefined ? marked : !marked
  const notBack = comingBack(comeBack)
  if (notBack !== undefined) inexact.push(`${named}, on ${cardWords(notBack)}, comes back to ${listed(restoredFrom(notBack))}: on the lists coming back is one switch, ${comeBack ? `now on, so it comes back to ${listed(before(notBack))}` : "now off, so it stays"}`)
  const steps = cards.map((card): AccountStep<C> => ({ program: card.program, credential: card.credential, serves: { kind: "only", models: card.serves } }))
  return { steps, comeBack, nearlySpent, inexact }
}

const modelsAsList = (map: ModelsMap): { readonly steps: readonly ModelStep[]; readonly inexact: readonly string[] } => {
  const order = inMapOrder(map)
  const cards = order.flatMap((id) => map.cards.filter((card) => card.id === id))
  const named = `the Models map ${map.name}`
  const listed = (ids: readonly CardId[]): string => (ids.length === 0 ? "no model" : ids.flatMap((id) => cards.filter((card) => card.id === id)).map(modelStepWords).join(", "))
  const inexact: string[] = []
  if (cards.length === 0) inexact.push(`${named} has no model: today it still applies and each account runs the first model it serves; on the lists an item with no model is passed over, and the next item that lists models serves them`)
  const startAt = map.cards.findIndex((card) => card.id === map.start)
  const first = map.cards[startAt]
  const added = first === undefined ? [] : [first.id, ...map.cards.filter((card) => card !== first).map((card) => card.id)]
  const namesakeAbove = first !== undefined && map.cards.slice(0, startAt).some((card) => sameTarget(card.target, first.target))
  if (!sameOrder(added, order) || namesakeAbove) inexact.push(`${named} tries models, when none is locked, from its start and then in the order its cards were added, ${listed(added)}: on the lists they are tried along its lines, ${listed(order)}`)
  const lockedAt = cards.findIndex((card, at) => !sameOrder(reachedFrom(map.lines, card.id, every), order.slice(at + 1)))
  const locked = cards[lockedAt]
  if (locked !== undefined) inexact.push(`${named}, after a security block on ${modelStepWords(locked)}, moves to ${listed(reachedFrom(map.lines, locked.id, every))}: on the lists it moves to ${listed(order.slice(lockedAt + 1))}`)
  return { steps: cards.map((card) => ({ target: card.target, effort: card.effort })), inexact }
}

export const fallbacksOfMaps = <C>(maps: readonly FallbackItem<C>[], cardWords: (card: AccountCard<C>) => string): ReadFallbacks<C> => {
  const accounts = maps.filter((one): one is AccountsMap<C> => one.kind === "accounts")
  const models = maps.filter((one): one is ModelsMap => one.kind === "models")
  const taken = new Set<ModelsMap>()
  const inexact: string[] = []
  const paired = accounts.map((map): Fallbacks<C> => {
    const partner = models.find((one) => one.name === map.name) ?? null
    if (partner !== null) taken.add(partner)
    const read = accountsAsLists(map, cardWords)
    const steps = partner === null ? { steps: [], inexact: [] } : modelsAsList(partner)
    inexact.push(...read.inexact, ...steps.inexact)
    if (partner !== null && appliesKey(partner.applies) !== appliesKey(map.applies)) inexact.push(`the ${MAP_KIND_WORDS.models} map ${partner.name} applied to other Tendies than the Accounts map ${map.name}: on the lists both apply where the accounts did`)
    return { kind: "fallbacks", name: map.name, applies: map.applies, accounts: read.steps, models: steps.steps, comeBack: read.comeBack, nearlySpent: read.nearlySpent }
  })
  const alone = models
    .filter((one) => !taken.has(one))
    .map((map): Fallbacks<C> => {
      const steps = modelsAsList(map)
      inexact.push(...steps.inexact)
      return { kind: "fallbacks", name: map.name, applies: map.applies, accounts: [], models: steps.steps, comeBack: true, nearlySpent: "stay" }
    })
  return { fallbacks: [...paired, ...alone], inexact }
}
