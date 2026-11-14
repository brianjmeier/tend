import { HOME_ROLE, type Answer, type Ask, type AskId, type At, type CheckId, type Hand, type Json, type PageBody, type PageId, type Refusal, type RegionId, type RoleId, type TendyId, type ThreadId, type View, type WorkState } from "../../protocol/src/index"
import type { MachineId } from "../../world/src/index"
import type { ToolJsonSchema } from "./action-schema"
import type { Role } from "./declare"
import type { CallName, ListenerId } from "./ids"
import type { Tend } from "./tend"
import type { ListenerSource, Work } from "./work"

export type Caller = { readonly who: Hand; readonly role: RoleId | null; readonly garden: TendyId }

export type RosterEntry = {
  readonly id: TendyId
  readonly name: string
  readonly role: RoleId
  readonly parent: TendyId | null
  readonly host: MachineId
  readonly worktree: string | null
  readonly state: WorkState
  readonly helping: RoleId | null
}

export type Roster = { readonly entries: readonly RosterEntry[] }

export type TendyRef = string

export const getTendy = (roster: Roster, id: TendyId): RosterEntry | null => roster.entries.find((entry) => entry.id === id) ?? null

export const standsIn = (entry: RosterEntry): TendyId => entry.parent ?? entry.id

const HEAD_AT_LEAST = 8

export const nameKey = (name: string): string =>
  name
    .toLowerCase()
    .split(/[ -]/)
    .filter((word) => word !== "")
    .join(" ")

export const tendiesNamed = (ref: TendyRef, known: Iterable<{ readonly id: TendyId; readonly name: string }>): TendyId[] => {
  const called = nameKey(ref)
  const isHead = ref.startsWith("t-") && [...ref.slice(2)].length >= HEAD_AT_LEAST
  const exact: TendyId[] = []
  const heads: TendyId[] = []
  for (const { id, name } of known) {
    if (id === ref || nameKey(name) === called) exact.push(id)
    else if (isHead && id.startsWith(ref)) heads.push(id)
  }
  return [...new Set(exact.length > 0 ? exact : heads)].sort()
}

const named = (roster: Roster, ref: TendyRef): RosterEntry[] =>
  tendiesNamed(ref, roster.entries).flatMap((id) => {
    const entry = getTendy(roster, id)
    return entry === null ? [] : [entry]
  })

export const findTendy = (roster: Roster, ref: TendyRef): RosterEntry | null => {
  const found = named(roster, ref)
  return found.length === 1 ? found[0]! : null
}

export const ambiguousTendy = (roster: Roster, ref: TendyRef): string | null => {
  const found = named(roster, ref)
  if (found.length < 2) return null
  const each = found.map((entry) => `${entry.name} (${entry.id})`)
  return `${ref} names ${found.length} Tendies: ${each.join(", ")}. Name one by its full id.`
}

export const treeBelow = (roster: Roster, root: TendyId): RosterEntry[] => {
  const seen = new Set<TendyId>([root])
  const below: RosterEntry[] = []
  const parents: TendyId[] = [root]
  while (parents.length > 0) {
    const parent = parents.pop()!
    roster.entries
      .filter((entry) => entry.parent === parent && !seen.has(entry.id))
      .forEach((child) => {
        seen.add(child.id)
        below.push(child)
        parents.push(child.id)
      })
  }
  return below
}

export const peersOf = (roster: Roster, of: TendyId): RosterEntry[] => {
  const own = getTendy(roster, of)
  if (own === null) return []
  const below = new Set(treeBelow(roster, of).map((entry) => entry.id))
  const reads = (entry: RosterEntry): boolean => own.role === HOME_ROLE || entry.parent === own.parent || below.has(entry.id)
  return roster.entries.filter((entry) => entry.id !== of && entry.helping === null && reads(entry))
}

export type Picked = { readonly role: RoleId; readonly by: TendyId }

export type Picks = ReadonlyMap<TendyId, readonly RoleId[]>

export const seenBy = (roster: Roster, who: Hand): Roster => (who.kind === "tendy" ? { entries: roster.entries.filter((entry) => entry.helping === null || entry.id === who.tendy) } : roster)

export const supervisorsOver = (roster: Roster, picks: Picks, tendy: TendyId): Picked[] => {
  const picked: Picked[] = []
  const seen = new Set<TendyId>()
  let at = getTendy(roster, tendy)
  while (at !== null && !seen.has(at.id)) {
    const by = at.id
    seen.add(by)
    const chosen = picks.get(by) ?? []
    chosen.filter((role) => !picked.some((one) => one.role === role)).forEach((role) => picked.push({ role, by }))
    at = at.parent === null ? null : getTendy(roster, at.parent)
  }
  return picked
}

export const coveredBy = (roster: Roster, picker: TendyId): RosterEntry[] => {
  const own = getTendy(roster, picker)
  const tree = own === null ? [] : [own, ...treeBelow(roster, picker)]
  return tree.filter((entry) => entry.helping === null)
}

export type TendyLookup = {
  find(ref: TendyRef): RosterEntry | null
  get(id: TendyId): RosterEntry | null
  ended(ref: TendyRef): boolean
  ambiguous(ref: TendyRef): string | null
  now(): Roster
  watch(seen: (roster: Roster) => void, signal: AbortSignal): void
}

export type Said = { readonly line: string; readonly answered: string | null; readonly at: At }

export type Told = { readonly brief: string | null; readonly said: readonly Said[] }

export type Telling = { readonly kind: "told"; readonly told: Told } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Words = {
  told(tendy: TendyId): Promise<Telling>
}

export type RoleBook = {
  role(id: RoleId): Role | null
  roles(): readonly RoleId[]
  input(call: CallName): ToolJsonSchema | null
}

export type Call = { readonly caller: Caller; readonly call: CallName; readonly input: Json }

export type Admitted = { readonly caller: Caller }

export type Admission = { readonly kind: "admitted"; readonly admitted: Admitted } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Admit = {
  admit(call: Call): Admission
}

export type CallKind = "edit" | "read" | "mcp" | "web" | "other"

export type Gated =
  | { readonly kind: "command"; readonly line: string; readonly cwd: string }
  | { readonly kind: "tool"; readonly call: CallName; readonly input: Json; readonly onlyReads: boolean }
  | { readonly kind: "program"; readonly tool: string; readonly input: Json; readonly callKind: CallKind; readonly subject: string | null; readonly cwd: string }

export type MadeBy = { readonly kind: "caller" } | { readonly kind: "listener"; readonly listener: ListenerId }

export type GatedCall = { readonly check: CheckId; readonly caller: Caller; readonly gated: Gated; readonly at: At; readonly madeBy: MadeBy }

export const byCaller = (check: CheckId, caller: Caller, gated: Gated, at: At): GatedCall => ({ check, caller, gated, at, madeBy: { kind: "caller" } })

export type Quoted = { readonly tendy: TendyId; readonly quote: string }

export type Settle = { readonly kind: "allow"; readonly reason: string; readonly words: Quoted | null } | { readonly kind: "refuse"; readonly reason: string }

export type AskedOption = { readonly label: string; readonly consequence: string; readonly settles: Settle }

export type Ruling = Settle | { readonly kind: "ask"; readonly context: string; readonly question: string; readonly options: readonly AskedOption[] }

export type Verdict =
  | { readonly kind: "allow"; readonly reason: string; readonly by: RoleId; readonly words: Quoted | null }
  | { readonly kind: "refuse"; readonly reason: string; readonly by: RoleId }

export const settledBy = (settle: Settle, by: RoleId): Verdict => {
  if (settle.kind === "allow") return { kind: "allow", reason: settle.reason, by, words: settle.words }
  return { kind: "refuse", reason: settle.reason, by }
}

export type Allowed = { readonly reason: string; readonly by: RoleId; readonly words: Quoted | null }

export type Checked =
  | { readonly kind: "allowed"; readonly allowed: readonly Allowed[] }
  | { readonly kind: "refused"; readonly reason: string; readonly by: RoleId }
  | { readonly kind: "asking"; readonly ask: AskId }

export type Checker = {
  check(call: GatedCall): Promise<Checked>
}

export type Listed = { readonly call: CallName; readonly input: ToolJsonSchema }

export type ToolListing = { readonly tools: readonly Listed[] }

declare const CALL_HASH: unique symbol

export type CallHash = string & { readonly [CALL_HASH]: true }

export type Repeat = { readonly listener: ListenerId; readonly allowed: CallHash }

const canonical = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== "object") return value
  const fields = value as { readonly [key: string]: Json }
  return Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map((name) => [name, canonical(fields[name]!)]),
  )
}

export const callHash = (call: CallName, input: Json): CallHash => {
  const hash = new Bun.CryptoHasher("sha256")
  hash.update(call)
  hash.update(new Uint8Array([0]))
  hash.update(JSON.stringify(canonical(input)))
  return hash.digest("hex") as CallHash
}

export type McpTools = {
  list(caller: TendyId): ToolListing
  call(caller: TendyId, call: CallName, input: Json): Promise<Answer>
  check(caller: TendyId, repeat: Repeat, call: CallName, input: Json): Promise<Answer>
}

export type Verb =
  | { readonly kind: "handOff"; readonly to: RoleId; readonly work: Work }
  | { readonly kind: "start"; readonly role: RoleId; readonly brief: string; readonly once: string | null }
  | { readonly kind: "end"; readonly tendy: TendyId; readonly why: string }
  | { readonly kind: "ask"; readonly ask: Ask }
  | { readonly kind: "withdraw"; readonly ask: AskId; readonly why: string }
  | { readonly kind: "close"; readonly ask: AskId; readonly why: string; readonly answeredElsewhere: string | null }
  | { readonly kind: "mail"; readonly to: TendyId; readonly body: string }
  | { readonly kind: "draw"; readonly region: RegionId; readonly view: View }
  | { readonly kind: "page"; readonly region: RegionId; readonly page: PageId; readonly body: PageBody }
  | { readonly kind: "reply"; readonly thread: ThreadId; readonly body: string }
  | { readonly kind: "resolve"; readonly thread: ThreadId }
  | { readonly kind: "listen"; readonly listener: ListenerSource }
  | { readonly kind: "unlisten"; readonly listener: ListenerId }

export type Verbs = {
  act(caller: Caller, verb: Verb): Promise<Answer>
  listeners(caller: Caller): readonly ListenerSource[]
}

export type Isolated = { readonly kind: "answered"; readonly value: Json } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Isolate = {
  run(source: string, tend: Tend, args: readonly Json[], limitMs: number): Promise<Isolated>
}
