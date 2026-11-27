import { appliesClash, decodeWith, isKeptLadder, isKeptWithBack, isMapOfAKind, keptFallbacksOf, keptLadderCodec, union, type Decoded, type Decoder, type Json, type ListControl, type ProgramName, type Read } from "../../../../packages/protocol/src/index"
import { CredentialName, sameRoute, type Credential } from "../../../../packages/programs/src/index"
import { malformed, type FallbackItem, type Ladder } from "./routing"

export const credential = union<Credential>({ home: { name: CredentialName }, tag: { name: CredentialName }, own: {} })

const ladder: Decoder<Ladder> = keptLadderCodec(credential)

const kept = keptFallbacksOf(credential, sameRoute)

const itemIn = (item: Json): Decoded<Read<Credential>> => {
  if (!isKeptLadder(item)) return kept(item)
  const read = decodeWith(ladder, item)
  if (read.kind === "refused") return read
  const wrong = malformed(read.value)
  return wrong === null ? kept(item) : { kind: "refused", why: wrong }
}

export type ReadLadders = { readonly kind: "read"; readonly maps: readonly FallbackItem[] } | { readonly kind: "refused"; readonly why: string }

const SHAPE = "models.ladders is a list of fallback maps, each an Accounts map or a Models map with its name, what it applies to, the card it starts on, its cards and its lines"

const KIND_WORDS = { accounts: "Accounts", models: "Models" } as const

export const readLadders = (value: Json): ReadLadders => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE }
  const maps: FallbackItem[] = []
  for (const [index, item] of value.entries()) {
    const read = itemIn(item)
    if (read.kind === "refused") return { kind: "refused", why: `fallback map ${index + 1} does not read: ${read.why}` }
    const twice = read.value.maps.find((one) => maps.some((other) => other.kind === one.kind && other.name === one.name))
    if (twice !== undefined) return { kind: "refused", why: `two ${KIND_WORDS[twice.kind]} maps are named ${twice.name}: give each its own name` }
    maps.push(...read.value.maps)
  }
  const clash = appliesClash(maps)
  return clash === null ? { kind: "read", maps } : { kind: "refused", why: clash }
}

export const LADDERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  starts: { kind: "accounts", name: "", applies: { kind: "everything" }, start: null, cards: [], lines: [] },
  fields: [
    { path: ["name"], label: "Name", control: { kind: "text", trims: true }, when: null },
    { path: ["kind"], label: "Kind", control: { kind: "json" }, when: null },
    { path: ["applies"], label: "Applies to", control: { kind: "json" }, when: null },
    { path: ["start"], label: "Starts on", control: { kind: "json" }, when: null },
    { path: ["cards"], label: "Cards", control: { kind: "json" }, when: null },
    { path: ["lines"], label: "Lines", control: { kind: "json" }, when: null },
  ],
}

const oldShape = (item: Json): string => {
  if (isKeptLadder(item)) return "a ladder: write it as an Accounts map and a Models map"
  if (isKeptWithBack(item)) return "a map with its way back on its lines: write it as an Accounts map and a Models map, with the restore mark on the account card"
  return "one map of whole routes: write it as an Accounts map and a Models map"
}

export const laddersRefusal = (value: Json): string | null => {
  const old = Array.isArray(value) ? value.findIndex((item) => !isMapOfAKind(item)) : -1
  if (Array.isArray(value) && old !== -1) return `fallback map ${old + 1} is written as ${oldShape(value[old]!)}`
  const read = readLadders(value)
  return read.kind === "refused" ? read.why : null
}

export const laddersIn = (value: Json): readonly FallbackItem[] => {
  const items = Array.isArray(value) ? value : []
  const maps = items.flatMap((item) => {
    const read = itemIn(item)
    return read.kind === "decoded" ? read.value.maps : []
  })
  return maps.filter((one, index) => maps.findIndex((other) => other.kind === one.kind && other.name === one.name) === index)
}

export const unlistedRefusal = (maps: readonly FallbackItem[], listed: readonly ProgramName[]): string | null => {
  const missing = maps.flatMap((one) => (one.kind === "accounts" ? one.cards.filter((card) => !listed.includes(card.program)).map((card) => ({ map: one.name, card })) : []))[0]
  return missing === undefined ? null : `the Accounts map ${missing.map}'s card ${missing.card.id} names the program ${missing.card.program}, which is not listed under Programs for this garden: list it there first`
}
