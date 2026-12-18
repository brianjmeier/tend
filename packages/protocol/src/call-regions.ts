import { closest } from "./answer"
import type { Wants } from "./ask"
import type { SourceBinding } from "./garden-template"

export type WantsKind = Wants["kind"]

export type Counted = { readonly one: string; readonly many: string }

export type CallPlace = { readonly id: string; readonly title: string; readonly none: string; readonly counted: Counted }

export type CallRegion = ({ readonly kind: "own" } & CallPlace) | { readonly kind: "shared" }

export const SHARED_CALLS: CallPlace = { id: "asks", title: "Needs you", none: "Nothing waits on you.", counted: { one: "question", many: "questions" } }

export const CALL_REGIONS: { readonly [K in WantsKind]: CallRegion } = {
  answer: { kind: "shared" },
  secret: { kind: "shared" },
  signIn: { kind: "shared" },
  look: { kind: "own", id: "looks", title: "To look at", none: "Nothing to look at.", counted: { one: "to look at", many: "to look at" } },
  trouble: { kind: "shared" },
}

export const CALL_KINDS = Object.keys(CALL_REGIONS) as readonly WantsKind[]

const isWantsKind = (word: string): word is WantsKind => Object.hasOwn(CALL_REGIONS, word)

export const CALLS_SOURCE = "garden.calls"

export const ALL_CALLS_SOURCE = "garden.asks"

export const callKindsOf = (source: SourceBinding): readonly WantsKind[] => (source.name === CALLS_SOURCE ? (source.params.kinds ?? "").split(" ").filter(isWantsKind) : CALL_KINDS)

export const kindsWords = (source: SourceBinding): readonly string[] => {
  const given = source.params.kinds
  if (source.name !== CALLS_SOURCE || given === undefined || given === "") return []
  const strange = given.split(" ").filter((word) => !isWantsKind(word))
  return strange.length === 0 ? [] : [`${CALLS_SOURCE} shows the kinds ${CALL_KINDS.join(", ")}, written apart by one space. Not a kind: ${strange.map((word) => JSON.stringify(word)).join(", ")}; the closest is ${closest(strange[0]!, CALL_KINDS)[0]}.`]
}

export const callPlaceOf = (kinds: readonly WantsKind[]): CallPlace => {
  const [only] = kinds
  const region = only === undefined || kinds.length > 1 ? null : CALL_REGIONS[only]
  return region?.kind === "own" ? region : SHARED_CALLS
}

const CALL_PLACES: readonly CallPlace[] = [SHARED_CALLS, ...CALL_KINDS.flatMap((kind) => {
  const region = CALL_REGIONS[kind]
  return region.kind === "own" ? [region] : []
})]

export const countedCalls = (kinds: readonly WantsKind[]): readonly string[] =>
  CALL_PLACES.flatMap((place) => {
    const count = kinds.filter((kind) => callPlaceOf([kind]) === place).length
    return count === 0 ? [] : [`${count} ${count === 1 ? place.counted.one : place.counted.many}`]
  })
