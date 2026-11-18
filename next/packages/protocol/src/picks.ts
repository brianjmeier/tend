import { at, flag, list, nullable, struct, text, union, type At } from "./decode"
import { Effort, LadderName, ModelId, ProgramName, RoleId, TendyId } from "./ids"

export type Picked = { readonly program: ProgramName; readonly model: ModelId | null; readonly effort: Effort | null }
export const picked = struct<Picked>({ program: ProgramName, model: nullable(ModelId), effort: nullable(Effort) })

export type PinnedOn = { readonly kind: "ladder"; readonly ladder: LadderName } | { readonly kind: "route"; readonly route: Picked }
export const pinnedOn = union<PinnedOn>({ ladder: { ladder: LadderName }, route: { route: picked } })

export type ModelOffer = { readonly id: ModelId; readonly name: string; readonly efforts: readonly Effort[]; readonly defaultEffort: Effort | null; readonly preferred: boolean }
export const modelOffer = struct<ModelOffer>({ id: ModelId, name: text, efforts: list(Effort), defaultEffort: nullable(Effort), preferred: flag })

export type KeptModels = {
  readonly listed: { readonly models: readonly ModelOffer[]; readonly at: At } | null
  readonly failed: { readonly why: string; readonly at: At } | null
}
export const keptModels = struct<KeptModels>({
  listed: nullable(struct({ models: list(modelOffer), at })),
  failed: nullable(struct({ why: text, at })),
})

export type PickEntry = { readonly name: ProgramName; readonly kind: string; readonly on: boolean; readonly models: KeptModels | null }
export const pickEntry = struct<PickEntry>({ name: ProgramName, kind: text, on: flag, models: nullable(keptModels) })

export type Pickable = { readonly entries: readonly PickEntry[]; readonly ladders: readonly LadderName[] }
export const pickable = struct<Pickable>({ entries: list(pickEntry), ladders: list(LadderName) })

export type PicksOf =
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "start"; readonly parent: TendyId; readonly role: RoleId; readonly machine: string }
  | { readonly kind: "garden"; readonly garden: TendyId; readonly machine: string }
export const picksOf = union<PicksOf>({ tendy: { tendy: TendyId }, start: { parent: TendyId, role: RoleId, machine: text }, garden: { garden: TendyId, machine: text } })
