import { at, dict, external, flag, inner, list, nullable, struct, tagged, text, unit, whole, words, type At } from "./decode"
import { hand, type Hand } from "./answer"
import { AskId, GardenId, RoleId, RoleName, SettingId, SkillName, TemplateId, TendyId } from "./ids"
import { view, type View } from "./view"

export const HOME_ROLE = RoleId.spelled("home")
export const ERRANDS = GardenId.spelled("errands")
export const GARDEN_TEMPLATE = TemplateId.spelled("garden")
export const SAFETY = SettingId.spelled("gate.safety")
export const NEW_ROLES = SettingId.spelled("gardens.newRoles")
export const NEW_SAFETY = SettingId.spelled("gardens.newSafety")
export const NEW_TEMPLATE = SettingId.spelled("gardens.newTemplate")

export type SafetySetting = "reviewing" | "yolo"

export const safetySetting = words<SafetySetting>(["reviewing", "yolo"])

export type NoteKind = { readonly kind: "steppedIn" } | { readonly kind: "refusedBy"; readonly by: string }

export type GardenNote = { readonly kind: NoteKind; readonly at: At; readonly text: string }

const gardenNote = struct<GardenNote>({ kind: external<NoteKind>({ steppedIn: unit, refusedBy: inner("by", text) }), at, text })

export type EndMet = { readonly why: string; readonly by: Hand; readonly at: At }

export type GardenPlan = { readonly corner: string; readonly view: View; readonly finished: readonly boolean[] }

export type Garden = {
  readonly id: GardenId
  readonly name: string
  readonly goal: string | null
  readonly endCondition: string | null
  readonly endMet: EndMet | null
  readonly roles: readonly RoleId[]
  readonly slot: number
  readonly machine: string
  readonly notes: readonly GardenNote[]
  readonly plan: GardenPlan | null
  readonly safety: SafetySetting
  readonly template: TemplateId | null
  readonly within: GardenId | null
}

export const garden = struct<Garden>({
  id: GardenId,
  name: text,
  goal: nullable(text),
  endCondition: nullable(text),
  endMet: nullable(struct<EndMet>({ why: text, by: hand, at })),
  roles: list(RoleId),
  slot: whole,
  machine: text,
  notes: list(gardenNote),
  plan: nullable(struct<GardenPlan>({ corner: text, view, finished: list(flag) })),
  safety: safetySetting,
  template: nullable(TemplateId),
  within: nullable(GardenId),
})

export const nextSlot = (gardens: readonly Garden[]): number => {
  let slot = 1
  while (gardens.some((each) => each.slot === slot)) slot += 1
  return slot
}

export const gardensInside = (gardens: readonly Garden[], root: GardenId): Garden[] => {
  const found: Garden[] = []
  const grow = (parent: GardenId): void => {
    const children = gardens.filter((each) => each.within === parent && each.id !== root && !found.some((seen) => seen.id === each.id))
    found.push(...children)
    children.forEach((child) => grow(child.id))
  }
  grow(root)
  return found
}

export type NewGarden = {
  readonly name: string
  readonly goal: string
  readonly endCondition: string | null
  readonly roles: readonly RoleId[]
  readonly handOffs: Readonly<Record<RoleName, RoleId>>
}

export const newGarden = struct<NewGarden>({ name: text, goal: text, endCondition: nullable(text), roles: list(RoleId), handOffs: dict(RoleName, RoleId) })

export type GardenSuggestion = {
  readonly garden: GardenId
  readonly new: NewGarden
  readonly template: TemplateId
  readonly within: GardenId
  readonly why: string
  readonly by: Hand
  readonly at: At
}

export const gardenSuggestion = struct<GardenSuggestion>({ garden: GardenId, new: newGarden, template: TemplateId, within: GardenId, why: text, by: hand, at })

export type RoleInfo = {
  readonly id: RoleId
  readonly name: string
  readonly slot: number
  readonly codeOnly: boolean
  readonly base: boolean
  readonly pickable: boolean
}

export const roleInfo = struct<RoleInfo>({ id: RoleId, name: text, slot: whole, codeOnly: flag, base: flag, pickable: flag })

export type Skill = { readonly name: SkillName; readonly body: string }

export const skill = struct<Skill>({ name: SkillName, body: text })

export type TendyState =
  | { readonly kind: "working"; readonly word: string }
  | { readonly kind: "restarting"; readonly since: At }
  | { readonly kind: "outage"; readonly cause: string; readonly since: At; readonly failed: number }
  | { readonly kind: "stopped"; readonly since: At }
  | { readonly kind: "waitingOnYou"; readonly ask: AskId; readonly since: At }

export const tendyState = tagged<TendyState>("state", {
  working: struct({ word: text }),
  restarting: struct({ since: at }),
  outage: struct({ cause: text, since: at, failed: whole }),
  stopped: struct({ since: at }),
  waitingOnYou: struct({ ask: AskId, since: at }),
})

export type CodeTendy = { readonly id: TendyId; readonly name: string; readonly role: RoleId; readonly garden: GardenId; readonly state: TendyState }

export const codeTendy = struct<CodeTendy>({ id: TendyId, name: text, role: RoleId, garden: GardenId, state: tendyState })
