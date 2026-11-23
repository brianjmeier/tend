import { isRecord, RoleId, SettingId, writeAt, type Answer, type Automations, type Json, type ListControl, type ListedSetting, type ListItem, type RolesCarried, type TendyId } from "../../../../packages/protocol/src/index"
import type { ProgramEntry } from "../../../../packages/programs/src/entries"
import { parseRemote } from "../../../../packages/repo/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { refusesNothing, type SettingDecl } from "../../../../packages/tend/src/declare"
import { carriable, carriedRefusal, carriedWhy, type Carried, type KeptCarry } from "../../../../packages/tend/src/holding"
import { ToolkitId } from "../../../../packages/tend/src/ids"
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
  label: "Your folder of toolkits/ and roles/",
  default: "",
  control: { kind: "folder" },
  refuses: refusesNothing,
}

export const ownFoldersOf = (chosen: Json | null): readonly string[] => (typeof chosen === "string" && chosen !== "" ? [chosen] : [])

export const ROLES_CARRY = SettingId.spelled("roles.carry")

const PAIR_WORDS = "each pair names a role and a toolkit it carries, as { role, toolkit }"

const pairOf = (item: Json): Carried | null => {
  if (!isRecord(item) || typeof item.role !== "string" || typeof item.toolkit !== "string") return null
  const role = RoleId.parse(item.role)
  const toolkit = ToolkitId.parse(item.toolkit)
  return role.kind === "id" && toolkit.kind === "id" ? { role: role.id, toolkit: toolkit.id } : null
}

export const carriedPairsRefusal = (value: Json): string | null => {
  if (!Array.isArray(value)) return `${ROLES_CARRY} is a list of pairs: ${PAIR_WORDS}`
  const bad = value.findIndex((item) => pairOf(item) === null)
  return bad === -1 ? null : `pair ${bad + 1} is not one: ${PAIR_WORDS}`
}

const ROLES_CARRY_LIST: ListControl = {
  kind: "list",
  titledBy: "role",
  starts: { role: "", toolkit: "" },
  fields: [
    { path: ["role"], label: "Role", control: { kind: "role", none: null }, when: null },
    { path: ["toolkit"], label: "Toolkit", control: { kind: "toolkit" }, when: null },
  ],
}

export const ROLES_CARRY_SETTING: SettingDecl = { id: ROLES_CARRY, label: "Toolkits each role carries here", default: [], control: ROLES_CARRY_LIST, refuses: carriedPairsRefusal }

export const carriedIn = (value: SettingValue | null): readonly Carried[] => {
  const read = valueOf(value)
  return Array.isArray(read) ? read.flatMap((item) => pairOf(item) ?? []) : []
}

const samePair = (one: Carried, other: Carried): boolean => one.role === other.role && one.toolkit === other.toolkit

const carriedWritten = (registry: Registry, kept: readonly Carried[], whole: Json | null): string | null => {
  const roles = registry.roles().flatMap((info) => registry.role(info.id) ?? [])
  const added = carriedIn({ chosen: whole, default: [] }).filter((pair) => !kept.some((one) => samePair(one, pair)))
  return added.flatMap((pair) => carriedRefusal(roles, registry.toolkits(), pair) ?? [])[0] ?? null
}

const keptAt = (settings: Pick<Settings, "items">, garden: TendyId): readonly Carried[] =>
  settings.items(garden, ROLES_CARRY).flatMap((item) => (item.from.kind === "chosen" && item.from.at === garden ? (pairOf(item.value) ?? []) : []))

export const keptIn = (items: readonly ListItem[]): readonly KeptCarry[] =>
  items.flatMap((item) => {
    const pair = pairOf(item.value)
    return pair === null || item.from.kind !== "chosen" ? [] : [{ ...pair, at: item.from.at }]
  })

export const rolesCarriedOf = (registry: Registry, yours: readonly ToolkitId[], listed: readonly ListedSetting[]): RolesCarried => ({
  roles: registry.roles().map((info) => ({ id: info.id, name: info.name })),
  carriable: registry
    .toolkits()
    .filter(carriable)
    .map((toolkit) => ({ id: toolkit.id, name: toolkit.name, from: yours.includes(toolkit.id) ? "yours" : "tend" })),
  carried: carriedWhy(
    registry,
    registry.roles().map((info) => info.id),
    keptIn(listed.find((one) => one.setting.id === ROLES_CARRY)?.items ?? []),
  ),
})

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
  readonly settings: Pick<Settings, "read" | "items" | "write">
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
    if (id === ROLES_CARRY) {
      const refusing = carriedWritten(registry(), keptAt(settings, garden), writtenValue(settings.read(garden, id), path, value))
      if (refusing !== null) return refused("invalid", `${id} cannot take that value: ${refusing}`)
    }
    if (id === MODELS_LADDERS) {
      const whole = writtenValue(settings.read(garden, id), path, value)
      const unlisted = whole === null ? null : unlistedRefusal(laddersIn(whole), programsIn(garden).map((entry) => entry.name))
      if (unlisted !== null) return refused("invalid", `${id} cannot take that value: ${unlisted}`)
    }
    return settings.write(at, id, path, value)
  }
