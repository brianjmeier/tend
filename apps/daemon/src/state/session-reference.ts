import { callsignKey } from "../../../../packages/protocol/src/callsign-words"
import { speakably } from "../../../../packages/protocol/src/errors"

export type ReferableSession = { readonly id: string; readonly callsign: string; readonly archived: boolean }

export type ResolvedReference =
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "ambiguous"; readonly matches: readonly ReferableSession[] }
  | { readonly kind: "unknown" }

const ID_HEAD = "sess-"
const ID_PREFIX = /^sess-[0-9a-f]{8}/
const PARTIAL_ID = /^sess-[0-9a-f]{8}(-[0-9a-f]{0,3})?$/
const NAMED_SESSIONS = 8
const NONE_NEAR = ", and none is near it. sessions.peers lists the sessions you can reach."

const FULL_ID = /^sess-[0-9a-f]{8}-[0-9a-f]{4}$/

export const isIdPrefix = (reference: string): boolean => ID_PREFIX.test(reference)

export const isFullId = (reference: string): boolean => FULL_ID.test(reference)

const distinct = (sessions: readonly ReferableSession[]): ReferableSession[] => {
  const byId = new Map<string, ReferableSession>()
  for (const session of sessions) {
    const known = byId.get(session.id)
    if (known === undefined || (known.archived && !session.archived)) byId.set(session.id, session)
  }
  return [...byId.values()]
}

const chosen = (matches: readonly ReferableSession[]): ResolvedReference => {
  if (matches.length === 0) return { kind: "unknown" }
  if (matches.length === 1) return { kind: "session", id: matches[0]!.id }
  return { kind: "ambiguous", matches }
}

/** Whether a reference is this callsign, in whatever case it is written and whether a space or a hyphen joins its words. */
export const isCalled = (callsign: string, reference: string): boolean => callsignKey(callsign) === callsignKey(reference)

/** The session a reference names across the sessions it may reach: an exact
 *  id, a callsign in any case, or an id prefix of sess- and eight hex
 *  characters that starts exactly one id. */
export const resolveSessionReference = (sessions: readonly ReferableSession[], reference: string): ResolvedReference => {
  const known = distinct(sessions)
  const exact = known.filter((session) => session.id === reference || isCalled(session.callsign, reference))
  if (exact.length > 0 || !isIdPrefix(reference)) return chosen(exact)
  return chosen(known.filter((session) => session.id.startsWith(reference)))
}

const named = (session: ReferableSession): string =>
  `${session.callsign} (${session.id}${session.archived ? ", archived" : ""})`

export const ambiguousReferenceWords = (reference: string, matches: readonly ReferableSession[]): string =>
  `"${reference}" names ${matches.length} sessions: ${matches.map(named).join(", ")}. Name one by its full id.`

const sharedHead = (left: string, right: string): number => {
  let length = 0
  while (length < left.length && left[length] === right[length]) length++
  return length
}

const wordsOf = (callsign: string): Set<string> => new Set(callsignKey(callsign).split(" "))

const closestIds = (sessions: readonly ReferableSession[], reference: string): ReferableSession[] => {
  const scored = sessions.map((session) => ({ session, shared: sharedHead(session.id, reference) }))
  const longest = Math.max(ID_HEAD.length, ...scored.map(({ shared }) => shared))
  return scored
    .filter(({ shared }) => shared === longest && shared > ID_HEAD.length)
    .map(({ session }) => session)
    .sort((left, right) => left.id.localeCompare(right.id))
    .slice(0, NAMED_SESSIONS)
}

const nearCallsigns = (sessions: readonly ReferableSession[], reference: string): string[] => {
  const asked = wordsOf(reference)
  return [...new Set(sessions.filter((session) => !session.archived).map((session) => session.callsign))]
    .map((callsign) => ({ callsign, shared: [...wordsOf(callsign)].filter((word) => asked.has(word)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((left, right) => right.shared - left.shared || left.callsign.localeCompare(right.callsign))
    .slice(0, NAMED_SESSIONS)
    .map(({ callsign }) => callsign)
}

/** Why a reference reached nobody, naming the sessions it most likely meant:
 *  for an id, those whose ids share its longest prefix; for a callsign, the
 *  live callsigns that share a word with it. */
export const missedReferenceWords = (sessions: readonly ReferableSession[], reference: string, where: string): string => {
  const known = distinct(sessions)
  if (reference.startsWith(ID_HEAD)) {
    const closest = closestIds(known, reference)
    const missed = `No session's id starts with "${reference}" ${where}`
    return closest.length === 0 ? `${missed}${NONE_NEAR}` : `${missed}. Closest: ${closest.map(named).join(", ")}.`
  }
  const near = nearCallsigns(known, reference)
  const missed = `No session called "${reference}" ${where}`
  return near.length === 0 ? `${missed}${NONE_NEAR}` : `${missed}. Live peers: ${near.join(", ")}.`
}

/** The id a reference names, refusing an ambiguous one and a partial id that
 *  starts no session; any other reference stays as it was. */
export const sessionIdOfReference = (sessions: readonly ReferableSession[], reference: string, where: string): string => {
  const resolved = resolveSessionReference(sessions, reference)
  if (resolved.kind === "session") return resolved.id
  if (resolved.kind === "ambiguous") return speakably(ambiguousReferenceWords(reference, resolved.matches))
  return PARTIAL_ID.test(reference) ? speakably(missedReferenceWords(sessions, reference, where)) : reference
}
