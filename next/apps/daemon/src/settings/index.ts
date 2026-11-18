import { canWrite, isRecord, SettingId, writeAt, type Answer, type Control, type From, type Json, type ListedSetting, type ListItem, type RoleId, type TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { refusesNothing, type Refuses, type SecretDecl, type SettingDecl } from "../../../../packages/tend/src/declare"
import { toolOf, type ToolId } from "../../../../packages/tend/src/ids"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import type { Registry } from "../registry/index"
import { partKey } from "../runtime/stores"
import type { Change, Doc, PartKey, Writer } from "../state/index"

export type Owner = { readonly kind: "tool"; readonly id: ToolId } | { readonly kind: "role"; readonly id: RoleId } | { readonly kind: "tend" }

type Declared = {
  readonly owner: Owner
  readonly label: string
  readonly default: Json
  readonly control: Control
  readonly refuses: Refuses
}

const opaque: unique symbol = Symbol("declarations")

export type Declarations = { readonly [opaque]: ReadonlyMap<SettingId, Declared> }

export type Scope = { readonly kind: "home" } | { readonly kind: "garden"; readonly garden: TendyId }

export type SecretStore = {
  read(id: SettingId): Promise<string | null>
  keep(id: SettingId, value: string): Promise<void>
  remove(id: SettingId): Promise<void>
}

export type GardenValue = { readonly id: SettingId; readonly value: Json; readonly from: From; readonly items: readonly ListItem[] | null }

export type GardenValues = { readonly garden: TendyId; readonly values: readonly GardenValue[] }

export type SettingsOptions = {
  readonly writer: Writer
  readonly declarations: () => Declarations
  readonly above: (garden: TendyId) => readonly TendyId[]
  readonly root: () => TendyId | null
  readonly secrets: SecretStore
  readonly homeAlone: readonly SettingId[]
  readonly gardenAlone: readonly SettingId[]
  readonly hosts: (garden: TendyId) => boolean
  readonly far: (garden: TendyId) => readonly GardenValue[] | null
  readonly touched: () => void
}

export type Settings = {
  read(garden: TendyId, id: SettingId): SettingValue | null
  secret(id: SettingId): SettingValue | null
  listed(garden: TendyId): readonly ListedSetting[]
  listing(gardens: readonly TendyId[]): readonly GardenValues[]
  write(at: Scope, id: SettingId, path: readonly string[], value: Json | null): Promise<Answer>
  keepSecret(id: SettingId, value: string | null): Promise<Answer>
  forget(garden: TendyId): Promise<void>
}

export type SettingsOpening = { readonly kind: "opened"; readonly settings: Settings } | { readonly kind: "refused"; readonly why: string }

const ownerWords = (owner: Owner): string => (owner.kind === "tend" ? "Tend" : `the ${owner.kind} ${owner.id}`)

const isUnder = (owner: string, id: string): boolean => id === owner || id.startsWith(`${owner}.`)

const declaredOf = (owner: Owner, settings: readonly SettingDecl[], secrets: readonly SecretDecl[]): readonly (readonly [SettingId, Declared])[] => [
  ...settings.map((setting) => [setting.id, { owner, label: setting.label, default: setting.default, control: setting.control, refuses: setting.refuses }] as const),
  ...secrets.map((secret) => [secret.id, { owner, label: secret.label, default: null, control: { kind: "secret" }, refuses: refusesNothing }] as const),
]

export const declarationsOf = (registry: Registry, own: readonly SettingDecl[]): { readonly kind: "declared"; readonly declarations: Declarations } | { readonly kind: "refused"; readonly why: string } => {
  const roles = registry.roles().flatMap((info) => {
    const role = registry.role(info.id)
    return role === null ? [] : [role]
  })
  const toolIds = [...new Set(roles.flatMap((role) => role.tools.map(toolOf)))]
  const tools = toolIds.flatMap((id) => {
    const tool = registry.tool(id)
    return tool === null ? [] : [tool]
  })
  const all = [
    ...declaredOf({ kind: "tend" }, own, []),
    ...tools.flatMap((tool) => declaredOf({ kind: "tool", id: tool.id }, tool.settings, tool.secrets)),
    ...roles.flatMap((role) => declaredOf({ kind: "role", id: role.id }, role.settings, role.secrets)),
  ]
  const declared = new Map<SettingId, Declared>()
  const refusals: string[] = []
  for (const [id, one] of all) {
    const earlier = declared.get(id)
    if (one.owner.kind !== "tend" && !isUnder(one.owner.id, id)) refusals.push(`${ownerWords(one.owner)} declares ${id}, outside its own name: name it ${one.owner.id} or ${one.owner.id}.<name>`)
    if (earlier !== undefined) refusals.push(`${ownerWords(earlier.owner)} and ${ownerWords(one.owner)} both declare ${id}: one id has one declaration`)
    if (earlier === undefined) declared.set(id, one)
  }
  if (refusals.length > 0) return { kind: "refused", why: refusals.join("; ") }
  return { kind: "declared", declarations: { [opaque]: declared } as Declarations }
}

type Reach = "inherited" | "homeAlone" | "gardenAlone"

type Part = { readonly key: PartKey; readonly at: TendyId }

type Seen = { readonly value: Json; readonly from: From; readonly items: readonly ListItem[] | null }

type Choices = { readonly [id: string]: Json }

const HOME_PART = partKey(["settings", "home"])
const GIVEN_PART = partKey(["settings", "secrets"])

const choicesIn = (value: Json | null): Choices => (isRecord(value) ? (value as Choices) : {})

const givenIn = (value: Json | null): readonly string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [])

const whyOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const itemsOf = (value: Json, from: From): readonly ListItem[] => (Array.isArray(value) ? value.map((item: Json) => ({ value: item, from })) : [])

const without = (choices: Choices, id: string): Choices => Object.fromEntries(Object.entries(choices).filter(([kept]) => kept !== id))

type Held = { readonly kind: "held"; readonly held: Map<SettingId, string> } | { readonly kind: "refused"; readonly why: string }

const heldIn = async (secrets: SecretStore, ids: readonly string[]): Promise<Held> => {
  const held = new Map<SettingId, string>()
  for (const text of ids) {
    const id = SettingId.spelled(text)
    try {
      const words = await secrets.read(id)
      if (words !== null) held.set(id, words)
    } catch (error) {
      return { kind: "refused", why: `the secret ${id} could not be read: ${whyOf(error)}` }
    }
  }
  return { kind: "held", held }
}

export const settingsOn = async (options: SettingsOptions): Promise<SettingsOpening> => {
  const { writer, root, secrets } = options
  const opening = await heldIn(secrets, givenIn(writer.doc().part(GIVEN_PART)))
  if (opening.kind === "refused") return opening
  const { held } = opening

  const partOf = (garden: TendyId): Part => ({ key: garden === root() ? HOME_PART : partKey(["settings", "gardens", garden]), at: garden })

  const scopePart = (scope: Scope): Part | null => {
    if (scope.kind === "garden") return partOf(scope.garden)
    const at = root()
    return at === null ? null : partOf(at)
  }

  const topOf = (): readonly TendyId[] => {
    const at = root()
    return at === null ? [] : [at]
  }

  const reachOf = (id: SettingId, declared: Declared): Reach => {
    if (declared.control.kind === "secret" || options.homeAlone.includes(id)) return "homeAlone"
    if (options.gardenAlone.includes(id)) return "gardenAlone"
    return "inherited"
  }

  const wayUp = (garden: TendyId, reach: Reach): readonly TendyId[] => {
    if (reach === "homeAlone") return topOf()
    if (reach === "gardenAlone") return [garden]
    const way = [garden, ...options.above(garden), ...topOf()]
    return way.filter((one, index) => way.indexOf(one) === index)
  }

  const declarationsNow = (): ReadonlyMap<SettingId, Declared> => options.declarations()[opaque]

  const given = (): readonly string[] => givenIn(writer.doc().part(GIVEN_PART))

  const fallen = (declared: Declared): Seen => {
    const from: From = { kind: "default" }
    return { value: declared.default, from, items: declared.control.kind === "list" ? itemsOf(declared.default, from) : null }
  }

  const listedFor = (garden: TendyId, id: SettingId, declared: Declared): Seen => {
    const found = options.far(garden)?.find((one) => one.id === id)
    return found === undefined ? fallen(declared) : { value: found.value, from: found.from, items: found.items }
  }

  const grown = (own: Json, from: From, further: Seen): Seen => {
    const items = [...itemsOf(own, from), ...(further.items ?? [])]
    return { value: items.map((item) => item.value), from, items }
  }

  const walked = (part: (key: PartKey) => Json | null, way: readonly TendyId[], id: SettingId, declared: Declared): Seen => {
    const [at, ...rest] = way
    if (at === undefined) return fallen(declared)
    if (!options.hosts(at)) return listedFor(at, id, declared)
    const choices = choicesIn(part(partOf(at).key))
    if (!Object.hasOwn(choices, id)) return walked(part, rest, id, declared)
    const from: From = { kind: "chosen", at }
    if (declared.control.kind === "list") return grown(choices[id]!, from, walked(part, rest, id, declared))
    return { value: choices[id]!, from, items: null }
  }

  const seen = (part: (key: PartKey) => Json | null, garden: TendyId, id: SettingId, declared: Declared): Seen => walked(part, wayUp(garden, reachOf(id, declared)), id, declared)

  const listedOne = (garden: TendyId, id: SettingId, declared: Declared): ListedSetting => {
    const doc = writer.doc()
    const part = (key: PartKey): Json | null => doc.part(key)
    const setting = { id, path: [], label: declared.label, control: declared.control }
    if (declared.control.kind === "secret") {
      const from: From = given().includes(id) ? { kind: "chosen", at: garden } : { kind: "default" }
      return { setting: { ...setting, value: null }, chosen: from.kind === "chosen" && from.at === garden, from, above: { kind: "default" }, default: null, items: null }
    }
    const read = seen(part, garden, id, declared)
    const above = walked(part, wayUp(garden, reachOf(id, declared)).filter((one) => one !== garden), id, declared).from
    return { setting: { ...setting, value: read.value }, chosen: read.from.kind === "chosen" && read.from.at === garden, from: read.from, above, default: declared.default, items: read.items }
  }

  const listedIn = (garden: TendyId, id: SettingId, declared: Declared): boolean => {
    if (reachOf(id, declared) !== "homeAlone") return true
    if (garden !== root()) return false
    return declared.control.kind === "secret" || options.hosts(garden)
  }

  const committed = async (failing: string, change: (doc: Doc) => Change): Promise<Answer | null> => {
    try {
      await writer.commit(change)
      options.touched()
      return null
    } catch (error) {
      return refused("unreachable", `${failing}: ${whyOf(error)}`)
    }
  }

  const stored = async (id: SettingId, value: string | null): Promise<Answer | null> => {
    try {
      if (value === null) await secrets.remove(id)
      if (value !== null) await secrets.keep(id, value)
      if (value === null) held.delete(id)
      if (value !== null) held.set(id, value)
      return null
    } catch (error) {
      return refused("unreachable", `the secret ${id} was not ${value === null ? "cleared" : "kept"}: ${whyOf(error)}`)
    }
  }

  const writeOne = async (at: Scope, id: SettingId, path: readonly string[], value: Json | null): Promise<Answer> => {
    const declared = declarationsNow().get(id)
    if (declared === undefined) return refused("invalid", `nothing declares the setting ${id}`)
    if (declared.control.kind === "secret") return refused("invalid", `${id} is a secret: keep it through keepSecret, never as a setting's value`)
    const part = scopePart(at)
    if (part === null) return refused("unreachable", `${id} is chosen in Home's settings, on the machine Home runs on, and this daemon has not yet heard from Home which Tendy is Home's`)
    if (!options.hosts(part.at)) return refused("unreachable", `${id} is chosen for ${part.at} on the machine that hosts it, and this daemon does not`)
    if (reachOf(id, declared) === "homeAlone" && part.at !== root()) return refused("invalid", `${id} is chosen once, in Home's settings, for every garden`)
    let answer: Answer = done("written", id)
    const failed = await committed(`${id} was not written`, (doc) => {
      const choices = choicesIn(doc.part(part.key))
      if (path.length === 0 && value === null) {
        answer = done("cleared", id)
        return new Map([[part.key, without(choices, id)]])
      }
      const now = seen((key) => doc.part(key), part.at, id, declared).value
      const whole = writeAt(now, path, value)
      if (whole === null) {
        answer = refused("invalid", `${id} holds no place at ${path.join(".")}`)
        return new Map()
      }
      if (!canWrite(declared.control, whole)) {
        answer = refused("invalid", `${id} cannot take that value: its ${declared.control.kind} field cannot write it`)
        return new Map()
      }
      const refusal = declared.refuses(whole)
      if (refusal !== null) {
        answer = refused("invalid", `${id} cannot take that value: ${refusal}`)
        return new Map()
      }
      return new Map([[part.key, { ...choices, [id]: whole }]])
    })
    return failed ?? answer
  }

  const settings: Settings = {
    read: (garden, id) => {
      const declared = declarationsNow().get(id)
      if (declared === undefined || declared.control.kind === "secret") return null
      const doc = writer.doc()
      const read = seen((key) => doc.part(key), garden, id, declared)
      return { chosen: read.from.kind === "chosen" ? read.value : null, default: declared.default }
    },
    secret: (id) => {
      const declared = declarationsNow().get(id)
      if (declared === undefined || declared.control.kind !== "secret") return null
      return { chosen: held.get(id) ?? null, default: null }
    },
    listing: (gardens) => {
      const doc = writer.doc()
      const values = [...declarationsNow()].filter(([id, declared]) => reachOf(id, declared) !== "homeAlone")
      return gardens.map((garden) => ({ garden, values: values.map(([id, declared]) => ({ id, ...seen((key) => doc.part(key), garden, id, declared) })) }))
    },
    listed: (garden) => [...declarationsNow()].filter(([id, declared]) => listedIn(garden, id, declared)).map(([id, declared]) => listedOne(garden, id, declared)),
    write: writeOne,
    keepSecret: async (id, value) => {
      const declared = declarationsNow().get(id)
      if (declared === undefined || declared.control.kind !== "secret") return refused("invalid", `nothing declares the secret ${id}`)
      const unstored = await stored(id, value)
      if (unstored !== null) return unstored
      const failed = await committed(`the secret ${id} is ${value === null ? "cleared" : "kept"}, but Tend could not record that, so it shows as it did before: do it again`, (doc) => {
        const kept = givenIn(doc.part(GIVEN_PART)).filter((one) => one !== id)
        return new Map([[GIVEN_PART, value === null ? kept : [...kept, id]]])
      })
      return failed ?? done(value === null ? "cleared" : "kept", id)
    },
    forget: async (garden) => {
      if (garden === root()) return
      const part = partOf(garden)
      await writer.commit(() => new Map([[part.key, null]]))
      options.touched()
    },
  }
  return { kind: "opened", settings }
}
