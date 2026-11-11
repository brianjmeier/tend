import { expectExactRecord, expectList, expectNonEmptyString, expectOneOf, expectRecord, type Refuse } from "./decode"
import { isIsoStamp } from "./wire-vocabulary"

export const HOME_GARDEN_ID = "home"

export const GARDEN_NAME_MAX = 80

export type GardenParent =
  | { readonly kind: "home" }
  | { readonly kind: "garden"; readonly id: string }

export type WireGarden = {
  readonly id: string
  readonly name: string
  readonly parent: GardenParent
  readonly machine: string
  readonly createdAt: string
}

export const gardenNameRefusal = (name: string): string | undefined => {
  if (name.trim() !== name || name.length === 0) return "A garden's name is words with no space around them."
  if (name.length > GARDEN_NAME_MAX) return `A garden's name is at most ${GARDEN_NAME_MAX} characters.`
  if (/[\r\n]/.test(name)) return "A garden's name is one line."
  return undefined
}

export const cloneGarden = (garden: WireGarden): WireGarden => ({ ...garden, parent: { ...garden.parent } })

export const sameGardens = (left: readonly WireGarden[], right: readonly WireGarden[]): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

export const gardenIsKnown = (gardens: readonly Pick<WireGarden, "id">[], id: string): boolean =>
  id === HOME_GARDEN_ID || gardens.some((garden) => garden.id === id)

const decodeParent = (value: unknown, where: string, refuse: Refuse): GardenParent => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, ["home", "garden"] as const, `${where}.kind`, refuse)
  if (kind === "home") {
    expectExactRecord(value, ["kind"], where, refuse)
    return { kind }
  }
  const record = expectExactRecord(value, ["kind", "id"], where, refuse)
  return { kind, id: expectNonEmptyString(record.id, `${where}.id`, refuse) }
}

const decodeGarden = (value: unknown, where: string, refuse: Refuse): WireGarden => {
  const record = expectExactRecord(value, ["id", "name", "parent", "machine", "createdAt"], where, refuse)
  const id = expectNonEmptyString(record.id, `${where}.id`, refuse)
  if (id === HOME_GARDEN_ID) refuse(`${where}.id must not be "${HOME_GARDEN_ID}", Home's own`)
  const name = expectNonEmptyString(record.name, `${where}.name`, refuse)
  const nameRefusal = gardenNameRefusal(name)
  if (nameRefusal !== undefined) refuse(`${where}.name: ${nameRefusal}`)
  const createdAt = record.createdAt
  if (!isIsoStamp(createdAt)) refuse(`${where}.createdAt must be a date`)
  return {
    id,
    name,
    parent: decodeParent(record.parent, `${where}.parent`, refuse),
    machine: expectNonEmptyString(record.machine, `${where}.machine`, refuse),
    createdAt,
  }
}

export const decodeGardens = (value: unknown, where: string, refuse: Refuse): WireGarden[] => {
  const gardens = expectList(value, where, refuse, decodeGarden)
  const seen = new Set<string>()
  gardens.forEach((garden, index) => {
    if (seen.has(garden.id)) refuse(`${where}[${index}].id repeats "${garden.id}"`)
    if (garden.parent.kind === "garden" && !seen.has(garden.parent.id)) {
      refuse(`${where}[${index}].parent names "${garden.parent.id}", which no garden before it is`)
    }
    seen.add(garden.id)
  })
  return gardens
}
