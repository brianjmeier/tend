import { expectExactRecord, expectNonEmptyString, expectOneOf, expectRecord, type Refuse } from "./decode"
import { cloneGardenBoard, decodeGardenBoard, type GardenBoard } from "./garden-board"

export const HOME_GARDEN_ID = "home"

export const HOME_MACHINE: string = "local"

export type HomeTendy = { readonly kind: "none" } | { readonly kind: "tendy"; readonly id: string }

export type WireHomeGarden = { readonly board: GardenBoard; readonly tendy: HomeTendy }

export const cloneHomeGarden = (home: WireHomeGarden): WireHomeGarden => ({ board: cloneGardenBoard(home.board), tendy: { ...home.tendy } })

export const sameHomeGarden = (left: WireHomeGarden, right: WireHomeGarden): boolean => JSON.stringify(left) === JSON.stringify(right)

export const decodeHomeTendy = (value: unknown, where: string, refuse: Refuse): HomeTendy => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, ["none", "tendy"] as const, `${where}.kind`, refuse)
  if (kind === "none") {
    expectExactRecord(value, ["kind"], where, refuse)
    return { kind }
  }
  const record = expectExactRecord(value, ["kind", "id"], where, refuse)
  return { kind, id: expectNonEmptyString(record.id, `${where}.id`, refuse) }
}

export const decodeHomeGarden = (value: unknown, where: string, refuse: Refuse): WireHomeGarden => {
  const record = expectExactRecord(value, ["board", "tendy"], where, refuse)
  return { board: decodeGardenBoard(record.board, `${where}.board`, refuse), tendy: decodeHomeTendy(record.tendy, `${where}.tendy`, refuse) }
}
