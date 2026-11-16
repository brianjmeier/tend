import { hand, type Hand } from "./answer"
import { at, flag, list, nullable, struct, text, whole, type At } from "./decode"
import { RoleId, SkillName, TendyId } from "./ids"
import { workState, type WorkState } from "./state"

export const GARDENER = RoleId.spelled("gardener")

export type RoleInfo = {
  readonly id: RoleId
  readonly name: string
  readonly slot: number
  readonly pickable: boolean
}

export const roleInfo = struct<RoleInfo>({ id: RoleId, name: text, slot: whole, pickable: flag })

export type Skill = { readonly name: SkillName; readonly body: string }

export const skill = struct<Skill>({ name: SkillName, body: text })

export type ResultMark = { readonly outcome: string; readonly at: At }

export const resultMark = struct<ResultMark>({ outcome: text, at })

export type TendyResult = { readonly outcome: string; readonly words: string; readonly at: At }

export const tendyResult = struct<TendyResult>({ outcome: text, words: text, at })

export type TendyLine = {
  readonly id: TendyId
  readonly name: string
  readonly role: RoleId
  readonly parent: TendyId | null
  readonly machine: string
  readonly supervisors: readonly RoleId[]
  readonly helping: RoleId | null
  readonly state: WorkState
  readonly result: ResultMark | null
}

export const tendyLine = struct<TendyLine>({
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  machine: text,
  supervisors: list(RoleId),
  helping: nullable(RoleId),
  state: workState,
  result: nullable(resultMark),
})

export type ArchivedLine = {
  readonly id: TendyId
  readonly name: string
  readonly role: RoleId
  readonly parent: TendyId | null
  readonly startedAt: At
  readonly endedAt: At
  readonly endedBy: Hand
  readonly why: string | null
  readonly kept: boolean
}

export const archivedLine = struct<ArchivedLine>({
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  startedAt: at,
  endedAt: at,
  endedBy: hand,
  why: nullable(text),
  kept: flag,
})
