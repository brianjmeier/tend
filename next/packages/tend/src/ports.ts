import { HOME, HOME_ROLE, type Answer, type Ask, type AskId, type At, type CheckId, type GardenId, type Hand, type Json, type PageBody, type PageId, type Refusal, type RegionId, type RoleId, type RoleName, type SessionId, type ThreadId, type View, type WorkState } from "../../protocol/src/index"
import type { MachineId } from "../../world/src/index"
import type { ToolJsonSchema } from "./action-schema"
import type { Role } from "./declare"
import type { CallName, MonitorId } from "./ids"
import type { Monitored, MonitorSpec, Work } from "./work"

export type Caller = { readonly who: Hand; readonly role: RoleId; readonly garden: GardenId }

export type RosterEntry = {
  readonly id: SessionId
  readonly callsign: string
  readonly role: RoleId
  readonly garden: GardenId
  readonly host: MachineId
  readonly worktree: string | null
  readonly state: WorkState
  readonly parent: SessionId | null
}

export type Roster = { readonly entries: readonly RosterEntry[] }

export type SessionRef = string

export const getSession = (roster: Roster, id: SessionId): RosterEntry | null => roster.entries.find((entry) => entry.id === id) ?? null

const HEAD_AT_LEAST = 8

export const callsignKey = (callsign: string): string =>
  callsign
    .toLowerCase()
    .split(/[ -]/)
    .filter((word) => word !== "")
    .join(" ")

export const sessionsNamed = (ref: SessionRef, known: Iterable<{ readonly id: SessionId; readonly callsign: string }>): SessionId[] => {
  const called = callsignKey(ref)
  const isHead = ref.startsWith("s-") && [...ref.slice(2)].length >= HEAD_AT_LEAST
  const exact: SessionId[] = []
  const heads: SessionId[] = []
  for (const { id, callsign } of known) {
    if (id === ref || callsignKey(callsign) === called) exact.push(id)
    else if (isHead && id.startsWith(ref)) heads.push(id)
  }
  return [...new Set(exact.length > 0 ? exact : heads)].sort()
}

const named = (roster: Roster, ref: SessionRef): RosterEntry[] =>
  sessionsNamed(ref, roster.entries).flatMap((id) => {
    const entry = getSession(roster, id)
    return entry === null ? [] : [entry]
  })

export const findSession = (roster: Roster, ref: SessionRef): RosterEntry | null => {
  const found = named(roster, ref)
  return found.length === 1 ? found[0]! : null
}

export const ambiguousSession = (roster: Roster, ref: SessionRef): string | null => {
  const found = named(roster, ref)
  if (found.length < 2) return null
  const each = found.map((entry) => `${entry.callsign} (${entry.id})`)
  return `${ref} names ${found.length} sessions: ${each.join(", ")}. Name one by its full id.`
}

export const readsGarden = (role: RoleId, stands: GardenId, garden: GardenId): boolean => stands === garden || (stands === HOME && role === HOME_ROLE)

export const treeBelow = (roster: Roster, root: SessionId): RosterEntry[] => {
  const seen = new Set<SessionId>([root])
  const below: RosterEntry[] = []
  const parents: SessionId[] = [root]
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

export const peersOf = (roster: Roster, of: SessionId): RosterEntry[] => {
  const own = getSession(roster, of)
  if (own === null) return []
  const below = new Set(treeBelow(roster, of).map((entry) => entry.id))
  return roster.entries.filter((entry) => entry.id !== of && (readsGarden(own.role, own.garden, entry.garden) || below.has(entry.id)))
}

export type SessionLookup = {
  find(ref: SessionRef): RosterEntry | null
  get(id: SessionId): RosterEntry | null
  ended(ref: SessionRef): boolean
  ambiguous(ref: SessionRef): string | null
  now(): Roster
  watch(seen: (roster: Roster) => void, signal: AbortSignal): void
}

export type Said = { readonly line: string; readonly answered: string | null; readonly at: At }

export type Told = { readonly brief: string | null; readonly said: readonly Said[] }

export type Telling = { readonly kind: "told"; readonly told: Told } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Words = {
  told(session: SessionId): Promise<Telling>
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
  | { readonly kind: "tool"; readonly call: CallName; readonly input: Json }
  | { readonly kind: "program"; readonly tool: string; readonly input: Json; readonly callKind: CallKind; readonly subject: string | null; readonly cwd: string }

export type MadeBy = { readonly kind: "caller" } | { readonly kind: "monitor"; readonly monitor: MonitorId }

export type GatedCall = { readonly check: CheckId; readonly caller: Caller; readonly gated: Gated; readonly at: At; readonly madeBy: MadeBy }

export const byCaller = (check: CheckId, caller: Caller, gated: Gated, at: At): GatedCall => ({ check, caller, gated, at, madeBy: { kind: "caller" } })

export type Quoted = { readonly session: SessionId; readonly quote: string }

export type Verdict =
  | { readonly kind: "allow"; readonly reason: string; readonly by: Hand; readonly words: Quoted | null }
  | { readonly kind: "refuse"; readonly reason: string; readonly by: Hand }
  | { readonly kind: "unavailable"; readonly why: string }

export type Settle = { readonly kind: "allow"; readonly reason: string; readonly words: Quoted | null } | { readonly kind: "refuse"; readonly reason: string }

export const settledBy = (settle: Settle, by: Hand): Verdict => {
  if (settle.kind === "allow") return { kind: "allow", reason: settle.reason, by, words: settle.words }
  return { kind: "refuse", reason: settle.reason, by }
}

export type Allowed = { readonly reason: string; readonly by: Hand; readonly words: Quoted | null }

export type Judgment = { readonly kind: "verdict"; readonly verdict: Verdict } | { readonly kind: "pending"; readonly why: string }

export type Judge = {
  judge(call: GatedCall): Promise<Judgment>
  late(check: CheckId): Promise<Verdict | null>
}

export type Checker = {
  check(call: GatedCall): Promise<Verdict>
}

export type Listed = { readonly call: CallName; readonly input: ToolJsonSchema }

export type ToolListing = { readonly tools: readonly Listed[] }

declare const CALL_HASH: unique symbol

export type CallHash = string & { readonly [CALL_HASH]: true }

export type Repeat = { readonly monitor: MonitorId; readonly allowed: CallHash }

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
  list(caller: SessionId): ToolListing
  call(caller: SessionId, call: CallName, input: Json): Promise<Answer>
  check(caller: SessionId, repeat: Repeat, call: CallName, input: Json): Promise<Answer>
}

export type Verb =
  | { readonly kind: "handOff"; readonly garden: GardenId; readonly to: RoleName; readonly work: Work }
  | { readonly kind: "start"; readonly garden: GardenId; readonly role: RoleId; readonly brief: string; readonly once: string | null }
  | { readonly kind: "end"; readonly session: SessionId; readonly why: string }
  | { readonly kind: "ask"; readonly ask: Ask }
  | { readonly kind: "withdraw"; readonly ask: AskId; readonly why: string }
  | { readonly kind: "close"; readonly ask: AskId; readonly why: string; readonly answeredElsewhere: string | null }
  | { readonly kind: "mail"; readonly to: SessionId; readonly body: string }
  | { readonly kind: "draw"; readonly region: RegionId; readonly view: View }
  | { readonly kind: "page"; readonly region: RegionId; readonly page: PageId; readonly body: PageBody }
  | { readonly kind: "reply"; readonly thread: ThreadId; readonly body: string }
  | { readonly kind: "resolve"; readonly thread: ThreadId }
  | { readonly kind: "monitor"; readonly spec: MonitorSpec }
  | { readonly kind: "unmonitor"; readonly monitor: MonitorId }

export type Verbs = {
  act(caller: Caller, verb: Verb): Promise<Answer>
  monitors(caller: Caller): readonly Monitored[]
}

export const VERDICT_CALL = "safety.verdict" as CallName
