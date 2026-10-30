import { sessionIdOfReference as resolvedIdOf, type ReferableSession } from "./session-reference"

const ADJECTIVES = [
  "amber", "ashen", "autumn", "bold", "brave", "brisk", "bronze", "calm", "cedar", "clever",
  "coral", "cosmic", "crisp", "dapper", "dawn", "deft", "dusky", "eager", "early", "elder",
  "fair", "fern", "fleet", "foggy", "frosty", "gentle", "gilded", "glad", "golden", "grand",
  "hardy", "hazel", "humble", "icy", "ivory", "jade", "jolly", "keen", "kind", "lively",
  "lucky", "lunar", "maple", "merry", "misty", "mossy", "nimble", "noble", "oaken", "olive",
  "pale", "plucky", "polar", "proud", "quick", "quiet", "rapid", "rosy", "ruby", "rustic",
  "sage", "sandy", "scarlet", "silent", "silver", "sleek", "snowy", "solar", "spry", "steady",
  "stormy", "sunny", "swift", "tawny", "tidal", "tidy", "topaz", "tranquil", "true", "velvet",
  "vivid", "warm", "wild", "windy", "wise", "witty", "woolly", "young", "zesty", "zinc",
] as const

const NOUNS = [
  "badger", "bear", "beaver", "bison", "crane", "cricket", "crow", "deer", "dingo", "dolphin",
  "eagle", "egret", "elk", "falcon", "ferret", "finch", "fox", "gecko", "gopher", "grouse",
  "hare", "hawk", "heron", "ibex", "ibis", "jackal", "jaguar", "jay", "kestrel", "kite",
  "koala", "lark", "lemur", "lion", "llama", "lynx", "magpie", "marmot", "marten", "mink",
  "mole", "moose", "moth", "newt", "ocelot", "orca", "oriole", "osprey", "otter", "owl",
  "panda", "panther", "parrot", "pelican", "petrel", "pika", "plover", "puffin", "puma", "quail",
  "rabbit", "raven", "robin", "salmon", "seal", "shrike", "skunk", "sparrow", "stoat", "stork",
  "swallow", "swan", "tapir", "tern", "thrush", "tiger", "toucan", "trout", "turtle", "vole",
  "walrus", "warbler", "weasel", "whale", "wolf", "wombat", "wren", "yak", "zebra", "zorilla",
] as const

const PAIRS = ADJECTIVES.length * NOUNS.length

const fnv1a = (text: string): number => {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

const pairAt = (index: number): string =>
  `${ADJECTIVES[Math.floor(index / NOUNS.length)]}-${NOUNS[index % NOUNS.length]}`

/** The word pair a session is called by, derived from its id so a spawn and a
 *  backfill agree; the first free pair after the id's own wins a collision. */
export const callsignOf = (sessionId: string, taken: ReadonlySet<string>): string => {
  const start = fnv1a(sessionId) % PAIRS
  for (let lap = 1; ; lap++) {
    for (let step = 0; step < PAIRS; step++) {
      const pair = pairAt((start + step) % PAIRS)
      const callsign = lap === 1 ? pair : `${pair}-${lap}`
      if (!taken.has(callsign)) return callsign
    }
  }
}

type CallsignBearer = { readonly id: string; readonly callsign: string }

export const takenCallsigns = (document: {
  readonly stations: readonly { readonly sessions: readonly CallsignBearer[] }[]
  readonly archived: readonly { readonly session: CallsignBearer }[]
}): Set<string> =>
  new Set([
    ...document.stations.flatMap((station) => station.sessions.map((session) => session.callsign)),
    ...document.archived.map((entry) => entry.session.callsign),
  ])

/** Every session a document holds, as a reference may name it. */
export const referableSessions = (document: Parameters<typeof takenCallsigns>[0]): ReferableSession[] => [
  ...document.stations.flatMap((station) => station.sessions.map(({ id, callsign }) => ({ id, callsign, archived: false }))),
  ...document.archived.map(({ session: { id, callsign } }) => ({ id, callsign, archived: true })),
]

/** The session id a reference names: an id, a callsign or an id prefix
 *  becomes the id of the session it names; anything else stays as it was. */
export const sessionIdOfReference = (
  document: Parameters<typeof takenCallsigns>[0],
  reference: string,
): string => resolvedIdOf(referableSessions(document), reference, "on this machine")
