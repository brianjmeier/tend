import {
  at,
  closest,
  decodeWith,
  hand,
  landing as landingCodec,
  list,
  ModelId,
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
  type LandingReason,
  type ModelChoice,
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
import { crossingOf, decide as decideOn, fenceRefuses, LadderName, NOWHERE, servingOf, walkOf, type Decision, type Fence, type Ladder, type RoutingEvent, type Standing, type Why } from "./routing"

export * from "./ledger"
export * from "./retry"
export * from "./routing"
export * from "./timer"

export type ModelsOptions = {
  readonly world: Pick<World, "clock" | "random">
  readonly writer: Writer
  readonly ladders: () => readonly Ladder[]
  readonly fenceOf: (role: RoleId) => Fence
  readonly credentials: () => readonly CredentialSetup[]
}

export type Spawn = { readonly kind: "route"; readonly route: Route } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Pinned = { readonly ladder: LadderName; readonly by: Hand; readonly at: At }

export type Crossing = { readonly role: RoleId; readonly ladder: LadderName; readonly why: string }

export const crossingWords = (crossing: Crossing): string =>
  `The ladder ${crossing.ladder} crosses the fence of the role ${crossing.role}: ${crossing.why}. Take the role off the ladder or change the rung.`

export type Models = {
  resolveSpawn(role: RoleId, program: ProgramName | null, credential: Credential | null, model: ModelId | null): Spawn
  held(role: RoleId): string | null
  decide(tendy: TendyId, role: RoleId, standing: Standing, event: RoutingEvent): Decision
  mark(account: Account, refusal: ModelRefusal): Promise<void>
  freeAt(account: Account): At | null
  pin(tendy: TendyId, role: RoleId, ladder: LadderName, by: Hand): Promise<Answer>
  unpin(tendy: TendyId, by: Hand): Promise<Answer>
  pinned(tendy: TendyId): Pinned | null
  pinnable(role: RoleId): readonly LadderName[]
  moved(tendy: TendyId, from: Route, to: Route, why: Why): Promise<void>
  land(tendy: TendyId, route: Route): Landing
  retry(tendy: TendyId, refusal: ModelRefusal, retried: number): Promise<Retry>
  lastRetry(tendy: TendyId): RetryRecord | null
  forget(tendy: TendyId): Promise<void>
  addAccount(program: ProgramName, name: CredentialName): Promise<Answer>
  schedule(account: Account, resets: readonly Reset[]): Promise<Answer>
  crossings(): readonly Crossing[]
}

const credential = union<Credential>({ home: { name: CredentialName }, tag: { name: CredentialName }, own: {} })

const account = struct<Account>({ program: ProgramName, credential })

const mark = struct<Mark>({ account, window: WindowName, until: nullable(at) })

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

const pinned = struct<Pinned>({ ladder: LadderName, by: hand, at })

type KeptTendy = { readonly pin: Pinned | null; readonly retry: RetryRecord | null; readonly landing: Landing | null }

const keptTendy = struct<KeptTendy>({ pin: nullable(pinned), retry: nullable(retryRecord), landing: nullable(landingCodec) })

const NOTHING_KEPT: KeptTendy = { pin: null, retry: null, landing: null }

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

const DEFAULT_MODEL = ModelId.spelled("default")

const choiceOf = (route: Route): ModelChoice => ({ program: route.program, model: route.model ?? DEFAULT_MODEL })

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

export const models = (options: ModelsOptions): Models => {
  const { world, writer, ladders, fenceOf, credentials } = options
  const held = new Map<RoleId, { readonly why: string; readonly settings: string }>()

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
  const settingsOf = (role: RoleId): string => JSON.stringify({ ladders: ladders(), fence: fenceOf(role), setups: setups() })

  const keep = async (tendy: TendyId, change: (was: KeptTendy) => KeptTendy): Promise<void> => {
    const key = tendyKey(tendy)
    await writer.commit((now) => {
      const next = change(read(now, key, keptTendy, NOTHING_KEPT))
      const empty = next.pin === null && next.retry === null && next.landing === null
      return new Map<PartKey, Json | null>([[key, empty ? null : next]])
    })
  }

  const hold = (role: RoleId, why: string): Spawn => {
    held.set(role, { why, settings: settingsOf(role) })
    return { kind: "refused", refusal: refusal("invalid", why) }
  }

  const startOf = (role: RoleId, program: ProgramName | null, given: Credential | null, model: ModelId | null): Spawn => {
    const fence = fenceOf(role)
    const ladder = servingOf(ladders(), role, fence)
    const rungs = ladder === null ? [] : walkOf(ladder, fence, has).rungs
    const on = (route: Route): Spawn => ({ kind: "route", route })
    if (program !== null && given !== null) return on({ program, credential: given, model: null, effort: null })
    if (program !== null) {
      const fits = rungs.find((rung) => rung.program === program && model !== null && rung.model === model) ?? null
      if (fits !== null) return on(fits)
      return on({ program, credential: rungs.find((rung) => rung.program === program)?.credential ?? { kind: "own" }, model: null, effort: null })
    }
    const first = rungs[0] ?? null
    if (first !== null) return on(first)
    if (ladder === null) return { kind: "refused", refusal: refusal("invalid", `No ladder serves the role ${role}, so a start must name its program.`) }
    return hold(
      role,
      `Every rung of the ladder ${ladder.name} is refused on this machine for the role ${role}: it has none of their credentials, or the role's fence refuses them. Change the ladder or the fence in Settings › Models.`,
    )
  }

  const resolveSpawn = (role: RoleId, program: ProgramName | null, given: Credential | null, model: ModelId | null): Spawn => {
    const start = startOf(role, program, given, model)
    if (start.kind === "refused") return start
    const route: Route = { ...start.route, model: model ?? start.route.model }
    const why = fenceRefuses(fenceOf(role), route)
    if (why !== null) return { kind: "refused", refusal: refusal("denied", `The role ${role} may not start on this: ${why}.`) }
    if (!has(accountOf(route))) {
      return { kind: "refused", refusal: refusal("invalid", `This machine has no credential ${credentialWords(route.credential)} for ${route.program}; add it in Settings › Models.`) }
    }
    return { kind: "route", route }
  }

  const heldWhy = (role: RoleId): string | null => {
    const found = held.get(role) ?? null
    if (found === null) return null
    if (found.settings === settingsOf(role)) return found.why
    held.delete(role)
    return null
  }

  const decide = (tendy: TendyId, role: RoleId, standing: Standing, event: RoutingEvent): Decision => {
    const pin = kept(tendy).pin
    const fence = fenceOf(role)
    const ladder = pin === null ? servingOf(ladders(), role, fence) : (ladders().find((one) => one.name === pin.ladder) ?? null)
    const walk = ladder === null ? NOWHERE(fence) : walkOf(ladder, fence, has)
    return decideOn({ ...standing, startedHere: standing.startedHere && pin === null }, event, walk, ledger())
  }

  const markAccount = async (marked: Account, refused: ModelRefusal): Promise<void> => {
    const resets = setups().find((setup) => sameAccount(setup.account, marked))?.resets ?? []
    const left = markOf(marked, refused, now(), resets)
    if (left === null) return
    await writer.commit((doc) => new Map<PartKey, Json | null>([[MARKS, withMark(read(doc, MARKS, list(mark), []), left)]]))
  }

  const pin = async (tendy: TendyId, role: RoleId, name: LadderName, by: Hand): Promise<Answer> => {
    const all = ladders()
    const found = all.find((ladder) => ladder.name === name) ?? null
    if (found === null) return refused({ kind: "unknown", closest: closest(name, all.map((ladder) => ladder.name)) }, `There is no ladder named ${name}.`)
    const why = crossingOf(found, fenceOf(role))
    if (why !== null) return refused("denied", crossingWords({ role, ladder: name, why }))
    const at = now()
    await keep(tendy, (was) => ({ ...was, pin: { ladder: name, by, at } }))
    return doneAll({ pinned: name, at })
  }

  const unpin = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const was = kept(tendy).pin
    if (was === null) return refused("invalid", `${tendy} is not pinned.`)
    await keep(tendy, (kept) => ({ ...kept, pin: null }))
    return doneAll({ unpinned: was.ladder, by })
  }

  const pinnable = (role: RoleId): readonly LadderName[] => {
    const fence = fenceOf(role)
    return ladders().filter((ladder) => crossingOf(ladder, fence) === null).map((ladder) => ladder.name)
  }

  const untilOf = (from: Route, reason: LandingReason): Until => {
    const free = freeAtOn(ledger(), accountOf(from))
    if (free !== null) return { kind: "at", at: free }
    return reason === "signedOut" ? { kind: "signIn" } : { kind: "checking" }
  }

  const landingAfter = (was: Landing | null, from: Route, to: Route, why: Why): Landing | null => {
    const reason: LandingReason = why.kind === "freed" ? "asAsked" : REASONS[why.refusal.kind]
    const landed = choiceOf(to)
    if (was !== null && sameChoice(was.requested, landed)) return null
    if (reason === "asAsked") return was === null ? null : { ...was, landed }
    return { requested: was?.requested ?? choiceOf(from), landed, reason, until: untilOf(from, reason) }
  }

  const moved = async (tendy: TendyId, from: Route, to: Route, why: Why): Promise<void> => {
    await keep(tendy, (was) => ({ ...was, landing: landingAfter(was.landing, from, to, why) }))
  }

  const land = (tendy: TendyId, route: Route): Landing =>
    kept(tendy).landing ?? { requested: choiceOf(route), landed: choiceOf(route), reason: "asAsked", until: { kind: "checking" } }

  const retry = async (tendy: TendyId, refused: ModelRefusal, retried: number): Promise<Retry> => {
    const at = now()
    const decision = retryOf(refused, retried, at, jitterOf(world.random))
    await keep(tendy, (was) => ({ ...was, retry: { at, refusal: refused, retried, decision } }))
    return decision
  }

  const addAccount = async (program: ProgramName, name: CredentialName): Promise<Answer> => {
    const home: Account = { program, credential: { kind: "home", name } }
    if (added().some((setup) => sameAccount(setup.account, home))) return refused("invalid", `${program} already has an account named ${name}.`)
    await writer.commit((doc) => new Map<PartKey, Json | null>([[ACCOUNTS, [...read(doc, ACCOUNTS, list(credentialSetup), []), { account: home, resets: [] }]]]))
    return doneAll({ added: name, program })
  }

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

  const crossings = (): readonly Crossing[] =>
    ladders().flatMap((ladder) =>
      ladder.serves.flatMap((role) => {
        const why = crossingOf(ladder, fenceOf(role))
        return why === null ? [] : [{ role, ladder: ladder.name, why }]
      }),
    )

  return {
    resolveSpawn,
    held: heldWhy,
    decide,
    mark: markAccount,
    freeAt: (wanted) => freeAtOn(ledger(), wanted),
    pin,
    unpin,
    pinned: (tendy) => kept(tendy).pin,
    pinnable,
    moved,
    land,
    retry,
    lastRetry: (tendy) => kept(tendy).retry,
    forget: async (tendy) => {
      await writer.commit(() => new Map<PartKey, Json | null>([[tendyKey(tendy), null]]))
    },
    addAccount,
    schedule,
    crossings,
  }
}
