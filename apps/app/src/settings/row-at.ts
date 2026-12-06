import type { From, RoleId, TendyId } from "../../../../packages/protocol/src/index"
import type { Choice } from "../../../../packages/view/src/index"
import type { ToolsRead } from "../../../../packages/view/src/item-fields"
import type { SecretWords } from "../../../../packages/view/src/machines"
import type { ProgramsRead } from "../../../../packages/view/src/set-up"
import type { FolderPlace } from "../kit/folder-picker"
import type { Recents } from "../kit/route-picker"
import type { ViewerClock } from "../transcript/turn-time"
import type { ReadCarried } from "./carrying"
import type { FieldPlace } from "./kind-fields"
import type { ItemOffers } from "./item-entry"
import type { ReadMachinePicks } from "./machine-picks"
import type { ReviewerPlace } from "./safety-row"
import type { ReadStarts } from "./starting"
import type { ReadHosts } from "./use-hosts"

export type Marks = "home" | "garden" | "machine"

export type RowFacts = {
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly mapRoles: readonly Choice<RoleId>[]
  readonly gardens: readonly Choice<TendyId>[]
  readonly secrets: SecretWords
  readonly now: number
  readonly viewer: ViewerClock
}

export type RowCalls = {
  readonly recents: Recents
  readonly hosts: ReadHosts
  readonly folders: FolderPlace
  readonly programsOn: (machine: string) => Promise<ProgramsRead>
  readonly toolsOf: (server: string) => Promise<ToolsRead>
  readonly readPicks: ReadMachinePicks
  readonly readCarried: ReadCarried
  readonly readStarts: ReadStarts
  readonly reviewer: ReviewerPlace
}

export type RowAt = {
  readonly here: From
  readonly name: string
  readonly marks: Marks
  readonly nameOf: (at: TendyId) => string
  readonly facts: RowFacts
  readonly calls: RowCalls
}

export const fieldPlaceOf = (at: RowAt): FieldPlace => ({ machines: at.facts.machines, roles: at.facts.roles, timeZone: at.facts.viewer.timeZone, folders: at.calls.folders, hosts: at.calls.hosts })

export const offersOf = (at: RowAt): ItemOffers => ({ ...fieldPlaceOf(at), programsOn: at.calls.programsOn, toolsOf: at.calls.toolsOf })

export const gardenOf = (at: RowAt): TendyId | null => (at.here.kind === "chosen" ? at.here.at : null)
