import {
  at,
  closest,
  decodeWith,
  hand,
  idRefusalWords,
  isRecord,
  landing as landingCodec,
  limitKindWords,
  modelChoiceWords,
  list,
  pinnedOn,
  nullable,
  ProgramName,
  struct,
  text,
  union,
  whole,
  type Answer,
  type At,
  type Decoder,
  type Hand,
  type Json,
  type Landing,
  type LimitShown,
  type LandingReason,
  type ModelChoice,
  type Picked,
  type PickedCredential,
  type PinnedOn,
  type Refusal,
  type RoleId,
  type TendyId,
  type Until,
} from "../../../../packages/protocol/src/index"
import { CredentialName, WindowName, type Credential, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { doneAll, refusal, refused } from "../../../../packages/tend/src/answers"
import type { World } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey, Writer } from "../state/index"
import { accountOf, freeAt as freeAtOn, markOf, sameAccount, stampOf, withMark, type Account, type CredentialSetup, type Ledger, type Mark, type Reset } from "./ledger"
import { jitterOf, retryOf, type Retry, type RetryRecord } from "./retry"
import { cameAfter, CardId, crossingOf, decide as decideOn, wayBackOf, fenceRefuses, LadderName, mapOf, NOWHERE, orderOf, servingOf, walkOf, type Decision, type FallbackMap, type Walk, type Fence, type Ladder, type RoutingEvent, type Standing, type Why } from "./routing"

export * from "./ledger"
export * from "./retry"
export * from "./routing"
export * from "./timer"
export * from "./ladders"

export type ModelsOptions = {
  readonly world: Pick<World, "clock" | "random">
  readonly writer: Writer
  readonly ladders: (garden: TendyId) => readonly FallbackMap[]
  readonly gardenOf: (tendy: TendyId) => TendyId
  readonly usable: (garden: TendyId, program: ProgramName) => Usable
  readonly toolsRefusal: (garden: TendyId, role: RoleId, program: ProgramName) => string | null
  readonly fenceOf: (role: RoleId) => Fence
  readonly credentials: () => readonly CredentialSetup[]
}

export type Usable = { readonly kind: "here" } | { readonly kind: "elsewhere"; readonly why: string } | { readonly kind: "refused"; readonly why: string }

export type Spawn = { readonly kind: "route"; readonly route: Route } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Pinned = { readonly on: PinnedOn; readonly by: Hand; readonly at: At }

export type Placed = Omit<Standing, "warnedOff" | "came">

export type Crossing = { readonly role: RoleId; readonly ladder: LadderName; readonly why: string }

export const crossingWords = (crossing: Crossing): string =>
  `The ladder ${crossing.ladder} crosses the fence of the role ${crossing.role}: ${crossing.why}. Take the role off the ladder or change the rung.`

export const NO_PROGRAM_CHOSEN = "No program is chosen for this garden: pick a program when starting the Tendy, or list one under Programs and name it in a ladder under Models, in the garden's settings."

const pickedCredential = (credential: PickedCredential): Credential => (credential.kind === "own" ? credential : { kind: credential.kind, name: CredentialName.spelled(credential.name) })

export const pickedRoute = (picked: Picked): Route => ({ program: picked.program, credential: pickedCredential(picked.credential), model: picked.model, effort: picked.effort })

export type Added = Exclude<Credential, { readonly kind: "own" }>

const KIND_WORDS: Readonly<Record<Added["kind"], string>> = { home: "account", tag: "key tag" }

export const missingAccountWords = (program: ProgramName, credential: Added): string =>
  `this machine has no ${program} ${KIND_WORDS[credential.kind]} named ${credential.name}: add it under Accounts in this machine's settings`

export type Models = {
  resolveSpawn(garden: TendyId, role: RoleId, pin: PinnedOn | null): Spawn
  pickRefusal(garden: TendyId, role: RoleId, picked: Picked): Refusal | null
  held(garden: TendyId, role: RoleId): string | null
  decide(tendy: TendyId, role: RoleId, standing: Placed, event: RoutingEvent): Decision
  mark(account: Account, refusal: ModelRefusal): Promise<void>
  freeAt(account: Account): At | null
  pin(tendy: TendyId, role: RoleId, on: PinnedOn, by: Hand): Promise<Answer>
  unpin(tendy: TendyId, role: RoleId, by: Hand): Promise<Answer>
  pinned(tendy: TendyId): Pinned | null
  pinnable(garden: TendyId, role: RoleId): readonly LadderName[]
  serving(garden: TendyId, role: RoleId): LadderName | null
  moved(tendy: TendyId, role: RoleId, from: Route, to: Route, why: Why): Promise<void>
  land(tendy: TendyId, route: Route): Landing
  retry(tendy: TendyId, refusal: ModelRefusal, retried: number): Promise<Retry>
  refusedOn(tendy: TendyId, account: Account, refusal: ModelRefusal): void
  limit(tendy: TendyId, on: Route): LimitShown | null
  lastRetry(tendy: TendyId): RetryRecord | null
  forget(tendy: TendyId): Promise<void>
  addAccount(program: ProgramName, credential: Added): Promise<Answer>
  removeAccount(account: Account): Promise<Answer>
  schedule(account: Account, resets: readonly Reset[]): Promise<Answer>
  accounts(): readonly CredentialSetup[]
  marksOf(account: Account): readonly Mark[]
  crossings(garden: TendyId): readonly Crossing[]
}

const credential = union<Credential>({ home: { name: CredentialName }, tag: { name: CredentialName }, own: {} })

const account = struct<Account>({ program: ProgramName, credential })

const mark = struct<Mark>({ account, window: WindowName, until: nullable(at), reason: nullable(text) })

const reset = struct<Reset>({ window: WindowName, at: text, zone: text })

const credentialSetup = struct<CredentialSetup>({ account, resets: list(reset) })

const modelRefusal = union<ModelRefusal>({
  spent: { window: WindowName, resets: nullable(at), reason: nullable(text) },
  "spend-limit": {},
  "rate-limited": { resets: nullable(at) },
  overloaded: {},
  "server-error": {},
  "signed-out": {},
  "content-refused": {},
})

const retryCodec = union<Retry>({ at: { at }, never: { why: text } })

const retryRecord = struct<RetryRecord>({ at, refusal: modelRefusal, retried: whole, decision: retryCodec })

const pinned = struct<Pinned>({ on: pinnedOn, by: hand, at })

export type WarnedOff = { readonly account: Account; readonly at: At }

const warnedOff = struct<WarnedOff>({ account, at })

type KeptTendy = { readonly pin: Pinned | null; readonly retry: RetryRecord | null; readonly landing: Landing | null; readonly warnedOff: WarnedOff | null; readonly came: readonly CardId[] | null }

const keptNow = struct<KeptTendy>({ pin: nullable(pinned), retry: nullable(retryRecord), landing: nullable(landingCodec), warnedOff: nullable(warnedOff), came: nullable(list(CardId)) })

const keptBefore = struct<Omit<KeptTendy, "came">>({ pin: nullable(pinned), retry: nullable(retryRecord), landing: nullable(landingCodec), warnedOff: nullable(warnedOff) })

const keptTendy: Decoder<KeptTendy> = {
  decode: (value, where, refuse) => (isRecord(value) && !("came" in value) ? { ...keptBefore.decode(value, where, refuse), came: null } : keptNow.decode(value, where, refuse)),
}

const NOTHING_KEPT: KeptTendy = { pin: null, retry: null, landing: null, warnedOff: null, came: null }

const MARKS = partKey(["models", "marks"])
const ACCOUNTS = partKey(["models", "accounts"])
const tendyKey = (tendy: TendyId): PartKey => partKey(["models", "tendies", tendy])

const read = <T>(doc: Doc, key: PartKey, decoder: Decoder<T>, otherwise: T): T => {
  const value = doc.part(key)
  if (value === null) return otherwise
  const decoded = decodeWith(decoder, value)
  if (decoded.kind === "refused") throw new Error(`the models part ${key} does not read: ${decoded.why}`)
  return decoded.value
}

const choiceOf = (route: Route): ModelChoice => ({ program: route.program, model: route.model })

const sameChoice = (a: ModelChoice, b: ModelChoice): boolean => a.program === b.program && a.model === b.model

const REASONS: Readonly<Record<ModelRefusal["kind"], LandingReason>> = {
  spent: "budgetSpent",
  "spend-limit": "budgetSpent",
  "rate-limited": "rateLimited",
  "signed-out": "signedOut",
  "content-refused": "contentRefused",
  overloaded: "unavailable",
  "server-error": "unavailable",
}

const credentialWords = (credential: Credential): string => (credential.kind === "own" ? "own" : credential.name)

const heldKey = (garden: TendyId, role: RoleId): string => `${garden}\n${role}`

export const models = (options: ModelsOptions): Models => {
  const { world, writer, ladders, gardenOf, usable, toolsRefusal, fenceOf, credentials } = options
  const held = new Map<string, { readonly why: string; readonly settings: string }>()
  const refusals = new Map<TendyId, { readonly account: Account; readonly refusal: ModelRefusal }>()

  const now = (): At => stampOf(world.clock.now())
  const doc = (): Doc => writer.doc()
  const marks = (): readonly Mark[] => read(doc(), MARKS, list(mark), [])
  const added = (): readonly CredentialSetup[] => read(doc(), ACCOUNTS, list(credentialSetup), [])
  const kept = (tendy: TendyId): KeptTendy => read(doc(), tendyKey(tendy), keptTendy, NOTHING_KEPT)
  const ledger = (): Ledger => ({ at: now(), marks: marks() })

  const setups = (): readonly CredentialSetup[] => {
    const ours = added()
    return [...credentials().filter((given) => !ours.some((one) => sameAccount(one.account, given.account))), ...ours]
  }
  const has = (wanted: Account): boolean => wanted.credential.kind === "own" || setups().some((setup) => sameAccount(setup.account, wanted))
  const settingsOf = (garden: TendyId, role: RoleId): string => JSON.stringify({ ladders: ladders(garden), fence: fenceOf(role), setups: setups() })

  const keep = async (tendy: TendyId, change: (was: KeptTendy) => KeptTendy): Promise<void> => {
    const key = tendyKey(tendy)
    await writer.commit((now) => {
      const next = change(read(now, key, keptTendy, NOTHING_KEPT))
      const empty = next.pin === null && next.retry === null && next.landing === null && next.warnedOff === null && next.came === null
      return new Map<PartKey, Json | null>([[key, empty ? null : next]])
    })
  }

  const hold = (garden: TendyId, role: RoleId, why: string): Spawn => {
    held.set(heldKey(garden, role), { why, settings: settingsOf(garden, role) })
    return { kind: "refused", refusal: refusal("invalid", why) }
  }

  const pickRefusal = (garden: TendyId, role: RoleId, picked: Picked): Refusal | null => {
    const use = usable(garden, picked.program)
    if (use.kind !== "here") return refusal("invalid", `Picking ${picked.program} was refused: ${use.why}.`)
    const unfit = toolsRefusal(garden, role, picked.program)
    if (unfit !== null) return refusal("invalid", `Picking ${picked.program} was refused: ${unfit}.`)
    const credential = picked.credential
    if (credential.kind !== "own") {
      const named = CredentialName.parse(credential.name)
      const picking = `Picking ${picked.program} with the ${KIND_WORDS[credential.kind]} ${credential.name} was refused`
      if (named.kind === "refused") return refusal("invalid", `${picking}: ${idRefusalWords(named.refusal)}.`)
      const added: Added = { kind: credential.kind, name: named.id }
      if (!has({ program: picked.program, credential: added })) return refusal("invalid", `${picking}: ${missingAccountWords(picked.program, added)}.`)
    }
    const fenced = fenceRefuses(fenceOf(role), pickedRoute(picked))
    return fenced === null ? null : refusal("denied", `Picking ${picked.program} was refused: for the role ${role}, ${fenced}.`)
  }

  const maps = ladders
  const ladderOf = (garden: TendyId, role: RoleId, fence: Fence, pin: Extract<PinnedOn, { readonly kind: "ladder" }> | null): FallbackMap | null => {
    const all = maps(garden)
    return pin === null ? servingOf(all, role, fence) : (all.find((one) => one.name === pin.ladder) ?? null)
  }

  const resolveSpawn = (garden: TendyId, role: RoleId, pin: PinnedOn | null): Spawn => {
    if (pin !== null && pin.kind === "route") {
      const refusing = pickRefusal(garden, role, pin.route)
      return refusing === null ? { kind: "route", route: pickedRoute(pin.route) } : { kind: "refused", refusal: refusing }
    }
    const fence = fenceOf(role)
    const ladder = ladderOf(garden, role, fence, pin)
    if (ladder === null) return { kind: "refused", refusal: refusal("invalid", NO_PROGRAM_CHOSEN) }
    const fenced = orderOf(walkOf(ladder, fence, () => true))
    const walked = fenced.filter((rung) => toolsRefusal(garden, role, rung.program) === null)
    const unfit = fenced[0] === undefined ? null : toolsRefusal(garden, role, fenced[0].program)
    if (walked.length === 0 && unfit !== null) return hold(garden, role, `No rung of the ladder ${ladder.name} can run the role ${role}: ${unfit}.`)
    const first = walked.find((rung) => usable(garden, rung.program).kind !== "elsewhere") ?? walked[0] ?? null
    if (first === null) {
      return hold(garden, role, `Every rung of the ladder ${ladder.name} is refused on this machine for the role ${role}: the role's fence refuses them. Change the ladder or the fence in Settings › Models.`)
    }
    const use = usable(garden, first.program)
    if (use.kind !== "here") return { kind: "refused", refusal: refusal("invalid", `The ladder ${ladder.name} starts the role ${role} on ${first.program}, and ${use.why}.`) }
    const credential = first.credential
    if (credential.kind !== "own" && !has(accountOf(first))) {
      return { kind: "refused", refusal: refusal("invalid", `The ladder ${ladder.name} starts the role ${role} on ${first.program} with the ${KIND_WORDS[credential.kind]} ${credential.name}, and ${missingAccountWords(first.program, credential)}, or change the rung.`) }
    }
    return { kind: "route", route: first }
  }

  const heldWhy = (garden: TendyId, role: RoleId): string | null => {
    const key = heldKey(garden, role)
    const found = held.get(key) ?? null
    if (found === null) return null
    if (found.settings === settingsOf(garden, role)) return found.why
    held.delete(key)
    return null
  }

  const hereOnly = (garden: TendyId, role: RoleId, walk: Walk): Walk => {
    const fits = (program: ProgramName): boolean => toolsRefusal(garden, role, program) === null
    return { ...walk, cards: walk.cards.map((card) => ({ ...card, usable: card.usable && usable(garden, card.route.program).kind !== "elsewhere" && fits(card.route.program) })) }
  }

  const oneRung = (picked: Picked): FallbackMap => mapOf({ name: LadderName.spelled(picked.program), rungs: [pickedRoute(picked)], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: [] })

  const resetSince = (warned: WarnedOff): boolean =>
    marks().some((one) => sameAccount(one.account, warned.account) && one.until !== null && one.until > warned.at && Date.parse(one.until) <= world.clock.now())

  const walkFor = (tendy: TendyId, role: RoleId): Walk => {
    const fence = fenceOf(role)
    const garden = gardenOf(tendy)
    const on = kept(tendy).pin?.on ?? null
    const map = on !== null && on.kind === "route" ? oneRung(on.route) : ladderOf(garden, role, fence, on)
    return map === null ? NOWHERE(fence) : hereOnly(garden, role, walkOf(map, fence, has))
  }

  const decide = (tendy: TendyId, role: RoleId, standing: Placed, event: RoutingEvent): Decision => {
    const { pin, warnedOff: warned, came } = kept(tendy)
    const off = warned === null || resetSince(warned) ? null : warned.account
    return decideOn({ ...standing, startedHere: standing.startedHere && pin === null, warnedOff: off, came }, event, walkFor(tendy, role), ledger())
  }

  const markAccount = async (marked: Account, refused: ModelRefusal): Promise<void> => {
    const resets = setups().find((setup) => sameAccount(setup.account, marked))?.resets ?? []
    const left = markOf(marked, refused, now(), resets)
    if (left === null) return
    await writer.commit((doc) => new Map<PartKey, Json | null>([[MARKS, withMark(read(doc, MARKS, list(mark), []), left)]]))
  }

  const ladderRefusal = (tendy: TendyId, role: RoleId, name: LadderName): Answer | null => {
    const all = maps(gardenOf(tendy))
    const found = all.find((ladder) => ladder.name === name) ?? null
    if (found === null) return refused({ kind: "unknown", closest: closest(name, all.map((ladder) => ladder.name)) }, `There is no ladder named ${name}.`)
    const why = crossingOf(found, fenceOf(role))
    return why === null ? null : refused("denied", crossingWords({ role, ladder: name, why }))
  }

  const routeRefusal = (tendy: TendyId, role: RoleId, picked: Picked): Answer | null => {
    const refusing = pickRefusal(gardenOf(tendy), role, picked)
    return refusing === null ? null : { kind: "refused", refusal: refusing }
  }

  const pinWords = (on: PinnedOn): Json => (on.kind === "ladder" ? on.ladder : on.route.program)

  const pin = async (tendy: TendyId, role: RoleId, on: PinnedOn, by: Hand): Promise<Answer> => {
    const refusing = on.kind === "ladder" ? ladderRefusal(tendy, role, on.ladder) : routeRefusal(tendy, role, on.route)
    if (refusing !== null) return refusing
    const at = now()
    await keep(tendy, (was) => ({ ...was, pin: { on, by, at } }))
    return doneAll({ pinned: pinWords(on), at })
  }

  const unpin = async (tendy: TendyId, role: RoleId, by: Hand): Promise<Answer> => {
    const was = kept(tendy).pin
    if (was === null) return refused("invalid", `${tendy} is not pinned.`)
    if (servingOf(maps(gardenOf(tendy)), role, fenceOf(role)) === null) {
      return refused("invalid", `${tendy} stays pinned: no ladder in this garden serves the role ${role}, so unpinned it would have no route. Name the role in a ladder under Models first, or pin it on another route.`)
    }
    await keep(tendy, (kept) => ({ ...kept, pin: null }))
    return doneAll({ unpinned: pinWords(was.on), by })
  }

  const pinnable = (garden: TendyId, role: RoleId): readonly LadderName[] => {
    const fence = fenceOf(role)
    return maps(garden).filter((map) => crossingOf(map, fence) === null).map((map) => map.name)
  }

  const serving = (garden: TendyId, role: RoleId): LadderName | null => servingOf(maps(garden), role, fenceOf(role))?.name ?? null

  const untilOf = (from: Route, reason: LandingReason): Until => {
    const free = freeAtOn(ledger(), accountOf(from))
    if (free !== null) return { kind: "at", at: free }
    return reason === "signedOut" ? { kind: "signIn" } : { kind: "checking" }
  }

  const landingAfter = (was: Landing | null, from: Route, to: Route, why: Why): Landing | null => {
    const reason: LandingReason = why.kind === "left" ? REASONS[why.refusal.kind] : "asAsked"
    const landed = choiceOf(to)
    if (was !== null && sameChoice(was.requested, landed)) return null
    if (reason === "asAsked") return was === null ? null : { ...was, landed }
    return { requested: was?.requested ?? choiceOf(from), landed, reason, until: untilOf(from, reason) }
  }

  const warnedAfter = (was: WarnedOff | null, from: Route, to: Route, why: Why): WarnedOff | null => {
    if (why.kind === "warned") return { account: accountOf(from), at: now() }
    return was !== null && sameAccount(was.account, accountOf(to)) ? null : was
  }

  const moved = async (tendy: TendyId, role: RoleId, from: Route, to: Route, why: Why): Promise<void> => {
    const walk = walkFor(tendy, role)
    await keep(tendy, (was) => ({ ...was, landing: landingAfter(was.landing, from, to, why), warnedOff: warnedAfter(was.warnedOff, from, to, why), came: cameAfter(walk, was.came ?? wayBackOf(walk, from), from, to) }))
  }

  const land = (tendy: TendyId, route: Route): Landing =>
    kept(tendy).landing ?? { requested: choiceOf(route), landed: choiceOf(route), reason: "asAsked", until: { kind: "checking" } }

  const retry = async (tendy: TendyId, refused: ModelRefusal, retried: number): Promise<Retry> => {
    const at = now()
    const decision = retryOf(refused, retried, at, jitterOf(world.random))
    await keep(tendy, (was) => ({ ...was, retry: { at, refusal: refused, retried, decision } }))
    return decision
  }

  const limit = (tendy: TendyId, on: Route): LimitShown | null => {
    const heard = refusals.get(tendy)
    if (heard === undefined || heard.refusal.kind === "signed-out") return null
    const window = markOf(heard.account, heard.refusal, now(), [])?.window ?? null
    if (window === null) return null
    const found = marks().find((one) => sameAccount(one.account, heard.account) && one.window === window)
    if (found === undefined || (found.until !== null && Date.parse(found.until) <= world.clock.now())) return null
    const reason = heard.refusal.kind === "spent" ? heard.refusal.reason : null
    const until: Until = found.until === null ? { kind: "checking" } : { kind: "at", at: found.until }
    return {
      kind: "spent",
      account: heard.account.credential.kind === "own" ? heard.account.program : heard.account.credential.name,
      limit: limitKindWords(window, reason),
      frees: found.until,
      reason,
      then: sameAccount(heard.account, accountOf(on)) ? { kind: "held", until } : { kind: "moved", to: modelChoiceWords({ program: on.program, model: on.model }) },
    }
  }

  const addAccount = async (program: ProgramName, credential: Added): Promise<Answer> => {
    const name = credential.name
    if (added().some((setup) => setup.account.program === program && setup.account.credential.kind !== "own" && setup.account.credential.name === name)) {
      return refused("invalid", `${program} already has an account named ${name}.`)
    }
    await writer.commit((doc) => new Map<PartKey, Json | null>([[ACCOUNTS, [...read(doc, ACCOUNTS, list(credentialSetup), []), { account: { program, credential }, resets: [] }]]]))
    return doneAll({ added: name, program })
  }

  const removeAccount = async (gone: Account): Promise<Answer> => {
    if (!added().some((setup) => sameAccount(setup.account, gone))) return refused("invalid", `${gone.program} has no account ${credentialWords(gone.credential)} that Tend added.`)
    await writer.commit((doc) => new Map<PartKey, Json | null>([
      [ACCOUNTS, read(doc, ACCOUNTS, list(credentialSetup), []).filter((setup) => !sameAccount(setup.account, gone))],
      [MARKS, read(doc, MARKS, list(mark), []).filter((one) => !sameAccount(one.account, gone))],
    ]))
    return doneAll({ removed: credentialWords(gone.credential), program: gone.program })
  }

  const marksOf = (wanted: Account): readonly Mark[] =>
    marks().filter((one) => sameAccount(one.account, wanted) && (one.until === null || Date.parse(one.until) > world.clock.now()))

  const schedule = async (scheduled: Account, resets: readonly Reset[]): Promise<Answer> => {
    if (!added().some((setup) => sameAccount(setup.account, scheduled))) {
      return refused("invalid", `Only an account Tend added declares when it resets; ${scheduled.program} has no account ${credentialWords(scheduled.credential)} that Tend added.`)
    }
    await writer.commit((doc) => {
      const now = read(doc, ACCOUNTS, list(credentialSetup), [])
      return new Map<PartKey, Json | null>([[ACCOUNTS, now.map((setup) => (sameAccount(setup.account, scheduled) ? { ...setup, resets } : setup))]])
    })
    return doneAll({ scheduled: credentialWords(scheduled.credential), program: scheduled.program })
  }

  const crossings = (garden: TendyId): readonly Crossing[] =>
    maps(garden).flatMap((ladder) =>
      ladder.serves.flatMap((role) => {
        const why = crossingOf(ladder, fenceOf(role))
        return why === null ? [] : [{ role, ladder: ladder.name, why }]
      }),
    )

  return {
    resolveSpawn,
    pickRefusal,
    held: heldWhy,
    decide,
    mark: markAccount,
    freeAt: (wanted) => freeAtOn(ledger(), wanted),
    pin,
    unpin,
    pinned: (tendy) => kept(tendy).pin,
    pinnable,
    serving,
    moved,
    land,
    retry,
    lastRetry: (tendy) => kept(tendy).retry,
    refusedOn: (tendy, refused, refusal) => {
      refusals.set(tendy, { account: refused, refusal })
    },
    limit,
    forget: async (tendy) => {
      refusals.delete(tendy)
      await writer.commit(() => new Map<PartKey, Json | null>([[tendyKey(tendy), null]]))
    },
    addAccount,
    removeAccount,
    schedule,
    accounts: added,
    marksOf,
    crossings,
  }
}
