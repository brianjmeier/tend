import { decodeWith, flag, list, ModelId, nullable, ProgramName, RoleId, struct, union, words, type Decoder, type Json, type ListControl } from "../../../../packages/protocol/src/index"
import { CredentialName, Effort, type Credential, type Route } from "../../../../packages/programs/src/index"
import { BACK_AFTER_REFUSAL, LadderName, malformed, ON_WARNING, type Ladder, type OnRefusal } from "./routing"

const credential = union<Credential>({ home: { name: CredentialName }, tag: { name: CredentialName }, own: {} })

const route = struct<Route>({ program: ProgramName, credential, model: nullable(ModelId), effort: nullable(Effort) })

const onRefusal = struct<OnRefusal>({ program: ProgramName, credential: nullable(credential), model: nullable(ModelId), effort: nullable(Effort), back: words(BACK_AFTER_REFUSAL) })

const ladder: Decoder<Ladder> = struct<Ladder>({ name: LadderName, rungs: list(route), onWarning: words(ON_WARNING), returnOnReset: flag, onRefusal: nullable(onRefusal), serves: list(RoleId) })

export type ReadLadders = { readonly kind: "read"; readonly ladders: readonly Ladder[] } | { readonly kind: "refused"; readonly why: string }

const SHAPE = "models.ladders is a list of ladders, each with its name, rungs, onWarning, returnOnReset, onRefusal and the roles it serves"

export const readLadders = (value: Json): ReadLadders => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE }
  const ladders: Ladder[] = []
  for (const [index, item] of value.entries()) {
    const read = decodeWith(ladder, item)
    if (read.kind === "refused") return { kind: "refused", why: `ladder ${index + 1} does not read: ${read.why}` }
    const wrong = malformed(read.value)
    if (wrong !== null) return { kind: "refused", why: wrong }
    if (ladders.some((one) => one.name === read.value.name)) return { kind: "refused", why: `two ladders are named ${read.value.name}: give each its own name` }
    ladders.push(read.value)
  }
  return { kind: "read", ladders }
}

export const LADDERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  starts: { name: "", rungs: [], onRefusal: null, serves: [] },
  fields: [
    { path: ["name"], label: "Name", control: { kind: "text", trims: true }, when: null },
    { path: ["rungs"], label: "Rungs", control: { kind: "json" }, when: null },
    { path: ["onRefusal"], label: "On a refusal", control: { kind: "json" }, when: null },
    { path: ["serves"], label: "Serves", control: { kind: "json" }, when: null },
  ],
}

export const laddersRefusal = (value: Json): string | null => {
  const read = readLadders(value)
  return read.kind === "refused" ? read.why : null
}

export const laddersIn = (value: Json): readonly Ladder[] => {
  const items = Array.isArray(value) ? value : []
  const ladders = items.flatMap((item) => {
    const read = decodeWith(ladder, item)
    return read.kind === "decoded" ? [read.value] : []
  })
  return ladders.filter((one, index) => ladders.findIndex((other) => other.name === one.name) === index)
}

const named = (ladder: Ladder): readonly (readonly [string, ProgramName])[] => [
  ...ladder.rungs.map((rung, at) => [`rung ${at + 1}`, rung.program] as const),
  ...(ladder.onRefusal === null ? [] : [["refusal route", ladder.onRefusal.program] as const]),
]

export const unlistedRefusal = (ladders: readonly Ladder[], listed: readonly ProgramName[]): string | null => {
  for (const one of ladders) {
    const missing = named(one).find(([, program]) => !listed.includes(program)) ?? null
    if (missing !== null) return `the ladder ${one.name}'s ${missing[0]} names the program ${missing[1]}, which is not listed under Programs for this garden: list it there first`
  }
  return null
}
