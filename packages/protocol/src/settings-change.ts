import { json, struct, type Decoder, type Json, type Schemed } from "./decode"
import { SettingId, TendyId } from "./ids"

export type SettingChange = { readonly id: SettingId; readonly value: Json; readonly was: Json }

export type SettingsChange = { readonly garden: TendyId; readonly changes: readonly SettingChange[] }

export type SettingsAsked = { readonly garden: TendyId }

const said = <T>(decoder: Decoder<T> & { readonly schema: Json }, description: string): Schemed<T> => ({ ...decoder, schema: { ...(decoder.schema as Readonly<Record<string, Json>>), description } })

const anyValue = (description: string): Schemed<Json> => ({ ...json, schema: { description } })

const GARDEN = "The id of the garden: your own, or one inside it."

const settingChange = struct<SettingChange>({
  id: said(SettingId, "The setting's id, as settings.read gives it."),
  value: anyValue("Its new value, of the shape settings.read says it takes; null to take what the garden above holds again. A list is the whole list this garden holds itself."),
  was: anyValue("What settings.read gave as here for it: what this garden holds itself, null when it takes the garden above's. For a role's models or accounts, the now settings.read gave."),
})

const changesOf: Schemed<readonly SettingChange[]> = {
  decode: (value, where, refuse) => (Array.isArray(value) ? value.map((one, at) => settingChange.decode(one, `${where}[${at}]`, refuse)) : refuse(`${where} must be a list`)),
  schema: { type: "array", items: settingChange.schema, description: "Every change of the set, each setting named once." },
}

export const settingsChange = struct<SettingsChange>({ garden: said(TendyId, GARDEN), changes: changesOf })

export const settingsAsked = struct<SettingsAsked>({ garden: said(TendyId, GARDEN) })

export const SETTINGS_READ_SAYS =
  `Reads a garden's settings, to set the garden up as the person asks. Each setting comes by id with its label, what it holds now, what this garden holds itself as here (null when it takes the garden above's), what it takes, and critical: why a press on it on a board asks the person first, or null. Also the roles here, the toolkits a role may be given and the boards a role may start from, each by its id and the name the person reads. Under runs, each role's models and accounts, each by an id to change it with (roles.<role>.models, roles.<role>.accounts), what it is now, its words as the settings page shows them, the garden it comes from and critical. Under machines, what each machine offers: its programs, with the models and accounts each offers, or why nothing is offered from it. To show settings to the person, draw them on your board with board.describe in the parts the Settings page draws with: SettingRow(garden, id) for one, as SettingRow("home", "pr.landNeedsApproval"), GardenSettings(garden, shows) for a garden's, shows "set here" or "all", or a section such as GardensSection(); what the person presses there is written as theirs.`

export const SETTINGS_CHANGE_SAYS =
  'Proposes a set of changes to a garden\'s settings, written all or none. Each change names a setting by its id, its new value and was, the here settings.read gave for it. Nothing is written yet: every set waits as one question on your proposals card, drawn as the settings\' own rows, where the person may change any of them and then picks Change to write the set as they left it, or Drop. Their answer reaches you as a letter that says, for each setting they changed, what you proposed and what they set. A newer set from you replaces your waiting one. A list\'s value is the whole list this garden holds itself, as [{"role":"gardener","toolkit":"reviewers"}] for each role\'s toolkits here. A role\'s models are changed by roles.<role>.models with the list it runs down, as [{"model":"<a model id settings.read offers>","effort":null}], model null for the program\'s default; its accounts by roles.<role>.accounts, as [{"program":"<program>","account":{"kind":"own"}}]. A role\'s models and accounts are shown on the question in words the person reads, naming the accounts the role would try in order when the set changes them, and a set that would leave the role unable to start is refused; was is the now settings.read gave, and no other role\'s changes. A secret is never in a set, and a garden\'s repository is chosen with garden.chooseRepository.'
