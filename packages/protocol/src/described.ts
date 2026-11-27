import { struct, text, union, whole } from "./decode"
import { TendyId } from "./ids"

export type Described = { readonly kind: "none" } | { readonly kind: "described"; readonly text: string; readonly kit: number }

export const described = union<Described>({ none: {}, described: { text, kit: whole } })

export const NOT_DESCRIBED: Described = { kind: "none" }

export type GardenPress = { readonly tendy: TendyId; readonly word: string; readonly what: string }

export const gardenPress = struct<GardenPress>({ tendy: TendyId, word: text, what: text })
