import { CALLSIGN_WORDS, callsignKey } from "../../../../packages/protocol/src/callsign-words"
import { sessionIdOfReference as resolvedIdOf, type ReferableSession } from "./session-reference"
import type { StateDocument } from "./state-document"
import { everyTendy, tendiesIn } from "./tendies"

const WORDS = CALLSIGN_WORDS.map((word) => `${word[0]!.toUpperCase()}${word.slice(1)}`)

const PAIRS = WORDS.length * WORDS.length

const fnv1a = (text: string): number => {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

const firstFree = (count: number, from: number, nameAt: (index: number) => string | null, held: ReadonlySet<string>): string | null => {
  for (let step = 0; step < count; step++) {
    const name = nameAt((from + step) % count)
    if (name !== null && !held.has(callsignKey(name))) return name
  }
  return null
}

const pairAt = (index: number): string | null => {
  const first = WORDS[Math.floor(index / WORDS.length)]!
  const second = WORDS[index % WORDS.length]!
  return first === second ? null : `${first} ${second}`
}

const lapped = (lap: number) => (index: number): string | null => {
  const pair = pairAt(index)
  return pair === null || lap === 1 ? pair : `${pair} ${lap}`
}

/** The name a session is called by, derived from its id so a spawn and a
 *  backfill agree: one plant word written as a name, the first free one
 *  after the id's own; two plant words once every single one is taken. A
 *  name is taken whatever case it is held in, and whether a space or a
 *  hyphen joins its words. */
export const callsignOf = (sessionId: string, taken: ReadonlySet<string>): string => {
  const hash = fnv1a(sessionId)
  const held = new Set([...taken].map(callsignKey))
  const single = firstFree(WORDS.length, hash % WORDS.length, (index) => WORDS[index]!, held)
  if (single !== null) return single
  for (let lap = 1; ; lap++) {
    const pair = firstFree(PAIRS, hash % PAIRS, lapped(lap), held)
    if (pair !== null) return pair
  }
}

type Sessions = Pick<StateDocument, "stations" | "tendies" | "archived">

export const takenCallsigns = (document: Sessions): Set<string> =>
  new Set(everyTendy(document).map((session) => session.callsign))

/** Every session a document holds, as a reference may name it. */
export const referableSessions = (document: Sessions): ReferableSession[] => [
  ...tendiesIn(document).map(({ session: { id, callsign } }) => ({ id, callsign, archived: false })),
  ...document.archived.map(({ session: { id, callsign } }) => ({ id, callsign, archived: true })),
]

/** The session id a reference names: an id, a callsign or an id prefix
 *  becomes the id of the session it names; anything else stays as it was. */
export const sessionIdOfReference = (
  document: Sessions,
  reference: string,
): string => resolvedIdOf(referableSessions(document), reference, "on this machine")
