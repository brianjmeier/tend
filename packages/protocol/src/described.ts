import { expectList, expectString, struct, text, union, whole, type Decoder } from "./decode"
import { TendyId } from "./ids"

export type Described = { readonly kind: "none" } | { readonly kind: "described"; readonly text: string; readonly kit: number }

export const described = union<Described>({ none: {}, described: { text, kit: whole } })

export const NOT_DESCRIBED: Described = { kind: "none" }

export type SetValue = string | number | boolean | readonly string[]

export type PressDone = { readonly kind: "pressed" } | { readonly kind: "set"; readonly value: SetValue } | { readonly kind: "set secret" }

const setValue: Decoder<SetValue> = {
  decode: (value, where, refuse) => {
    if (typeof value === "string" || typeof value === "boolean") return value
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (Array.isArray(value)) return expectList(value, where, refuse, expectString)
    return refuse(`${where} must be words, a number, on or off, or a list of words`)
  },
}

export const pressDone = union<PressDone>({ pressed: {}, set: { value: setValue }, "set secret": {} })

export type GardenPress = { readonly tendy: TendyId; readonly word: string; readonly what: string; readonly done: PressDone }

export const gardenPress = struct<GardenPress>({ tendy: TendyId, word: text, what: text, done: pressDone })

export type GardenDescription = { readonly tendy: TendyId; readonly text: string; readonly kit: number }

export const gardenDescription = struct<GardenDescription>({ tendy: TendyId, text, kit: whole })
