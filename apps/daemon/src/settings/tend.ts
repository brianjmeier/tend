import { SettingId, writeAt, type Answer, type Automations, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import type { ProgramEntry } from "../../../../packages/programs/src/entries"
import { parseRemote } from "../../../../packages/repo/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import type { SettingDecl } from "../../../../packages/tend/src/declare"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import type { Safety } from "../gate/index"
import { laddersIn, unlistedRefusal } from "../models/index"
import type { Registry } from "../registry/index"
import type { Scope, Settings } from "./index"

export const GATE_SAFETY = SettingId.spelled("gate.safety")

export const AUTOMATIONS = SettingId.spelled("automations")

export const PROGRAMS = SettingId.spelled("programs")

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

export const APPEARANCE = SettingId.spelled("appearance")

export const MODELS_RELEASE = SettingId.spelled("models.release")

export const CODE_OWN = SettingId.spelled("code.own")

export const CODE_OWN_SETTING: SettingDecl = {
  id: CODE_OWN,
  label: "Your folder of toolkits/ and roles/, loaded beside Tend's own",
  default: "",
  control: { kind: "text" },
  refuses: (value) => (typeof value === "string" && value !== "" && !value.startsWith("/") ? `${CODE_OWN} names your folder from the root, like /Users/you/tend-code, and ${value} does not start at /` : null),
}

export const ownFoldersOf = (chosen: Json | null): readonly string[] => (typeof chosen === "string" && chosen !== "" ? [chosen] : [])

export const safetyOf = (value: SettingValue | null): Safety => ((value?.chosen ?? value?.default) === "yolo" ? "yolo" : "reviewing")

export const automationsOf = (value: SettingValue | null): Automations => ((value?.chosen ?? value?.default) === "on" ? "on" : "off")

export const valueOf = (read: SettingValue | null): Json => (read === null ? {} : (read.chosen ?? read.default))

export const writtenValue = (read: SettingValue | null, path: readonly string[], value: Json | null): Json | null => {
  if (path.length === 0) return value ?? read?.default ?? null
  return writeAt(valueOf(read), path, value ?? null)
}

const repositoriesOf = (registry: Registry): readonly SettingId[] =>
  registry.roles().flatMap((info) => {
    const role = registry.role(info.id)
    return role !== null && role.worksIn.kind === "worktree" ? [role.worksIn.repository] : []
  })

export const repositoryRefusal = (id: SettingId, value: Json | null): string | null => {
  if (value === null || value === "") return null
  if (typeof value === "string" && typeof parseRemote(value) === "string") return null
  return `${id} names the repository a Tendy's worktree is checked out from, and ${JSON.stringify(value)} is not a repository git can fetch`
}

export type GardenWriteOptions = {
  readonly settings: Pick<Settings, "read" | "write">
  readonly registry: () => Registry
  readonly programsIn: (garden: TendyId) => readonly ProgramEntry[]
  readonly root: () => TendyId | null
}

export const gardenWrite =
  ({ settings, registry, programsIn, root }: GardenWriteOptions): ((garden: TendyId, id: SettingId, path: readonly string[], value: Json | null) => Promise<Answer>) =>
  async (garden, id, path, value) => {
    const at: Scope = garden === root() ? { kind: "home" } : { kind: "garden", garden }
    if (repositoriesOf(registry()).includes(id)) {
      const refusing = repositoryRefusal(id, writtenValue(settings.read(garden, id), path, value))
      if (refusing !== null) return refused("invalid", refusing)
    }
    if (id === MODELS_LADDERS) {
      const whole = writtenValue(settings.read(garden, id), path, value)
      const unlisted = whole === null ? null : unlistedRefusal(laddersIn(whole), programsIn(garden).map((entry) => entry.name))
      if (unlisted !== null) return refused("invalid", `${id} cannot take that value: ${unlisted}`)
    }
    return settings.write(at, id, path, value)
  }
