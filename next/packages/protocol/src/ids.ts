import type { Codec } from "./decode"

declare const ID: unique symbol

export type Id<Kind extends string> = string & { readonly [ID]: Kind }

export type IdRefusal = { readonly kind: string; readonly text: string; readonly grammar: string }

export type ParsedId<T> = { readonly kind: "id"; readonly id: T } | { readonly kind: "refused"; readonly refusal: IdRefusal }

export type IdKind<T> = Codec<T> & {
  readonly name: string
  readonly grammar: string
  readonly parse: (text: string) => ParsedId<T>
  readonly spelled: (text: string) => T
}

const LONGEST = 128
const FENCE = "fence."

const isLetterOrDigit = (char: string): boolean => /^[A-Za-z0-9]$/.test(char)
const isMark = (char: string): boolean => char === "." || char === "_" || char === ":" || char === "-"

const passesParts = (text: string, joined: boolean, longest: number): boolean => {
  if (text.length === 0 || text.length > longest) return false
  const parts = joined ? text.split("/") : [text]
  return parts.every((part) => part.length > 0 && isLetterOrDigit(part[0]!) && [...part].every((char) => isLetterOrDigit(char) || isMark(char)))
}

export const passes = (text: string): boolean => passesParts(text, false, LONGEST)

const passesJoined = (text: string): boolean => passesParts(text, true, LONGEST)

const passesSetting = (text: string): boolean => passesParts(text, false, LONGEST + FENCE.length)

const passesSegment = (text: string): boolean => passes(text) && !/[A-Z:]/.test(text)

export const GRAMMAR = "1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit"

export const idKind = <T extends string>(name: string, grammar: string, check: (text: string) => boolean): IdKind<T> => {
  const parse = (text: string): ParsedId<T> => (check(text) ? { kind: "id", id: text as T } : { kind: "refused", refusal: { kind: name, text, grammar } })
  return {
    name,
    grammar,
    parse,
    spelled: (text) => {
      const parsed = parse(text)
      if (parsed.kind === "refused") throw new Error(idRefusalWords(parsed.refusal))
      return parsed.id
    },
    decode: (value, where, refuse) => {
      if (typeof value !== "string") return refuse(`${where} must be a ${name}`)
      const parsed = parse(value)
      return parsed.kind === "id" ? parsed.id : refuse(`${where}: ${idRefusalWords(parsed.refusal)}`)
    },
    encode: (id) => id,
  }
}

export const idRefusalWords = (refusal: IdRefusal): string => `not a ${refusal.kind}: ${JSON.stringify(refusal.text)} (${refusal.grammar})`

const common = <T extends string>(name: string): IdKind<T> => idKind<T>(name, GRAMMAR, passes)

export type TemplateId = Id<"TemplateId">
export type ComponentId = Id<"ComponentId">
export type RegionId = Id<"RegionId">
export type SessionId = Id<"SessionId">
export type AskId = Id<"AskId">
export type RoleName = Id<"RoleName">
export type GardenId = Id<"GardenId">
export type TendyId = Id<"TendyId">
export type RoleId = Id<"RoleId">
export type ProgramName = Id<"ProgramName">
export type CheckId = Id<"CheckId">
export type BoardId = Id<"BoardId">
export type PageId = Id<"PageId">
export type ThreadId = Id<"ThreadId">
export type ActionId = Id<"ActionId">
export type SettingId = Id<"SettingId">
export type ModelId = Id<"ModelId">
export type SkillName = Id<"SkillName">

export const TemplateId = common<TemplateId>("TemplateId")
export const ComponentId = common<ComponentId>("ComponentId")
export const RegionId = common<RegionId>("RegionId")
export const SessionId = common<SessionId>("SessionId")
export const AskId = common<AskId>("AskId")
export const RoleName = common<RoleName>("RoleName")
export const GardenId = common<GardenId>("GardenId")
export const TendyId = common<TendyId>("TendyId")
export const RoleId = common<RoleId>("RoleId")
export const ProgramName = common<ProgramName>("ProgramName")
export const CheckId = common<CheckId>("CheckId")
export const BoardId = common<BoardId>("BoardId")
export const PageId = common<PageId>("PageId")
export const ThreadId = common<ThreadId>("ThreadId")
export const ActionId = common<ActionId>("ActionId")
export const SettingId = idKind<SettingId>("SettingId", "1 to 134 letters, digits, '.', '_', ':' or '-', starting with a letter or digit", passesSetting)
export const ModelId = idKind<ModelId>(
  "ModelId",
  "1 to 128 letters, digits, '.', '_', ':', '-' or '/', each part between slashes starting with a letter or digit",
  passesJoined,
)
export const SkillName = idKind<SkillName>("SkillName", "1 to 128 lowercase letters, digits, '.', '_' or '-', starting with a lowercase letter or digit", passesSegment)

const SESSION_HEAD = "s-"

export const gardenOfSession = (session: SessionId): GardenId => session as string as GardenId

export const sessionOfGarden = (garden: GardenId): SessionId | null => (garden.startsWith(SESSION_HEAD) ? (garden as string as SessionId) : null)
