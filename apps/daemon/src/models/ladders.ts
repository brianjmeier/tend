import { decodeWith, isKeptLadder, isKeptWithBack, keptLadderCodec, keptMapOf, union, type Decoded, type Decoder, type Json, type ListControl, type ProgramName } from "../../../../packages/protocol/src/index"
import { CredentialName, sameRoute, type Credential } from "../../../../packages/programs/src/index"
import { malformed, mapOf, type FallbackMap, type Ladder } from "./routing"

const credential = union<Credential>({ home: { name: CredentialName }, tag: { name: CredentialName }, own: {} })

const ladder: Decoder<Ladder> = keptLadderCodec(credential)

const keptMap = keptMapOf(credential, sameRoute)

const mapIn = (item: Json): Decoded<FallbackMap> => {
  if (!isKeptLadder(item)) return keptMap(item)
  const read = decodeWith(ladder, item)
  if (read.kind === "refused") return read
  const wrong = malformed(read.value)
  return wrong === null ? { kind: "decoded", value: mapOf(read.value) } : { kind: "refused", why: wrong }
}

export type ReadLadders = { readonly kind: "read"; readonly maps: readonly FallbackMap[] } | { readonly kind: "refused"; readonly why: string }

const SHAPE = "models.ladders is a list of fallback maps, each with its name, the roles it serves, the card it starts on, its cards and its lines"

export const readLadders = (value: Json): ReadLadders => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE }
  const maps: FallbackMap[] = []
  for (const [index, item] of value.entries()) {
    const read = mapIn(item)
    if (read.kind === "refused") return { kind: "refused", why: `fallback map ${index + 1} does not read: ${read.why}` }
    if (maps.some((one) => one.name === read.value.name)) return { kind: "refused", why: `two fallback maps are named ${read.value.name}: give each its own name` }
    maps.push(read.value)
  }
  return { kind: "read", maps }
}

export const LADDERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  starts: { name: "", serves: [], start: null, cards: [], lines: [] },
  fields: [
    { path: ["name"], label: "Name", control: { kind: "text", trims: true }, when: null },
    { path: ["start"], label: "Starts on", control: { kind: "json" }, when: null },
    { path: ["cards"], label: "Cards", control: { kind: "json" }, when: null },
    { path: ["lines"], label: "Lines", control: { kind: "json" }, when: null },
    { path: ["serves"], label: "Serves", control: { kind: "json" }, when: null },
  ],
}

export const laddersRefusal = (value: Json): string | null => {
  const ladder = Array.isArray(value) ? value.findIndex(isKeptLadder) : -1
  if (ladder !== -1) return `fallback map ${ladder + 1} is written as a ladder: write a map, with its start, cards and lines`
  const backed = Array.isArray(value) ? value.findIndex(isKeptWithBack) : -1
  if (backed !== -1) return `fallback map ${backed + 1} has a way back written on a line: draw each way back as a line of its own`
  const read = readLadders(value)
  return read.kind === "refused" ? read.why : null
}

export const laddersIn = (value: Json): readonly FallbackMap[] => {
  const items = Array.isArray(value) ? value : []
  const maps = items.flatMap((item) => {
    const read = mapIn(item)
    return read.kind === "decoded" ? [read.value] : []
  })
  return maps.filter((one, index) => maps.findIndex((other) => other.name === one.name) === index)
}

export const unlistedRefusal = (maps: readonly FallbackMap[], listed: readonly ProgramName[]): string | null => {
  for (const one of maps) {
    const missing = one.cards.find((card) => !listed.includes(card.route.program)) ?? null
    if (missing !== null) return `the fallback map ${one.name}'s card ${missing.id} names the program ${missing.route.program}, which is not listed under Programs for this garden: list it there first`
  }
  return null
}
