import { isRecord, REPOSITORY, TendyId, unseenEscaped, type Answer, type Control, type FieldControl, type Json, type ListControl, type SettingChange, type SettingsAsked, type SettingsChange, type View } from "../../../../packages/protocol/src/index"
import { done, doneAll, refused } from "../../../../packages/tend/src/answers"
import { derivedToolkit } from "../../../../packages/tend/src/derived"
import type { Tend } from "../../../../packages/tend/src/tend"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { thisMachineWords, type Chosen, type Scope, type SettingShown, type Settings } from "./index"
import { runChangeOf, type RoleRuns, type RunChange, type Worded } from "./roles"
import { MODELS_LADDERS, type GardenRefusal } from "./tend"
import type { Drawn } from "../../../../packages/view/src/index"

export const SETTINGS_REGION = "settings"

const SETTINGS_TOOLKIT = "settings"

export const SETTINGS_PROPOSED = "Nothing is written yet: the person sees every change of the set on one card with your asks, and presses Change to write it or Drop. You are told which they pressed, or when nothing could be written because a value moved since."

export type Changer = { readonly kind: "page" } | { readonly kind: "card"; readonly tendy: TendyId } | { readonly kind: "tendy"; readonly tendy: TendyId }

export const CARD_CHANGED = "What this card would change changed since it was drawn, so nothing was changed: it is drawn again as it now reads"

const isCardChanged = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.why === CARD_CHANGED

export type Offer = { readonly id: string; readonly name: string }

export type Offered = { readonly roles: readonly Offer[]; readonly toolkits: readonly Offer[]; readonly boards: readonly Offer[] }

type Names = { readonly role: (id: string) => string | null; readonly toolkit: (id: string) => string | null; readonly component: (id: string) => string | null }

const namedIn = (offers: readonly Offer[]) => (id: string): string | null => offers.find((one) => one.id === id)?.name ?? null

const namesOf = (offered: Offered): Names => ({ role: namedIn(offered.roles), toolkit: namedIn(offered.toolkits), component: namedIn(offered.boards) })

export type ChangeOptions = {
  readonly settings: Pick<Settings, "declared" | "own" | "read" | "listed" | "refusal" | "writeAll" | "written">
  readonly gardenRefusal: GardenRefusal
  readonly root: () => TendyId | null
  readonly hosts: (garden: TendyId) => boolean
  readonly above: (garden: TendyId) => readonly TendyId[]
  readonly named: (garden: TendyId) => string
  readonly offered: () => Offered
  readonly drawn: (tendy: TendyId) => readonly Drawn[]
  readonly runs: RoleRuns
}

export type Checked = { readonly kind: "checked"; readonly critical: boolean; readonly chosen: readonly Chosen[]; readonly runs: readonly Worded[] } | { readonly kind: "refused"; readonly answer: Answer }

export type Changing = {
  read(changer: Changer, garden: TendyId): Promise<Answer>
  check(changer: Changer, input: SettingsChange): Promise<Checked>
  write(changer: Changer, input: SettingsChange, chosen: readonly Chosen[]): Promise<Answer>
  change(changer: Changer, input: SettingsChange, card: (view: View) => Promise<Answer>): Promise<Answer>
  byPerson(input: SettingsChange): Promise<Answer>
  pressed(input: SettingsChange, answer: Answer): Promise<{ readonly view: View; readonly letter: string }>
}

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

const counted = (count: number): string => `${count} setting${count === 1 ? "" : "s"}`

const twice = (changes: readonly SettingChange[]): string | null => changes.map((one) => String(one.id)).find((id, at, all) => all.indexOf(id) !== at) ?? null

const fieldAt = (item: Json, path: readonly string[]): Json => path.reduce<Json>((at, key) => (isRecord(at) && Object.hasOwn(at, key) ? (at[key] as Json) : null), item)

const ON_OFF = (value: Json): string => (value === true ? "On" : "Off")

const SHOWN_CHARS = 120

const coded = (text: string): string => unseenEscaped(text).replaceAll("`", "\\u0060")

const asWritten = (text: string): string => {
  const chars = Array.from(text)
  if (chars.length <= SHOWN_CHARS) return `\`${coded(text)}\``
  return `\`${coded(chars.slice(0, SHOWN_CHARS).join(""))}…\` (${chars.length} characters in all)`
}

const controlWords = (control: Control | FieldControl, value: Json, names: Names): string | null => {
  if (control.kind === "toggle") return ON_OFF(value)
  if (control.kind === "select") return control.options.find((one) => one.value === value)?.words ?? null
  if (control.kind === "role" && value === null) return control.none
  if (control.kind === "role") return names.role(String(value))
  if (control.kind === "toolkit") return names.toolkit(String(value))
  if (control.kind === "component") return names.component(String(value))
  if (control.kind === "count" || control.kind === "duration") return typeof value === "number" ? String(value) : null
  if (control.kind === "json" || control.kind === "mcpTools") return null
  if (value === "" || value === null) return "none"
  return typeof value === "string" ? asWritten(value) : null
}

const allWorded = (words: readonly (string | null)[]): readonly string[] | null => (words.every((one): one is string => one !== null) ? words : null)

const appliesTo = (item: Json) => (field: ListControl["fields"][number]): boolean => field.when === null || field.when.is.includes(String(fieldAt(item, field.when.path)))

const itemsWords = (control: ListControl, items: readonly Json[], names: Names): string | null => {
  const titled = control.fields.find((field) => field.path[0] === control.titledBy)
  const restOf = (item: Json): string | null => allWorded(control.fields.filter((field) => field !== titled && appliesTo(item)(field)).map((field) => controlWords(field.control, fieldAt(item, field.path), names)))?.join(", ") ?? null
  const rests = allWorded(items.map(restOf))
  if (rests === null) return null
  if (titled === undefined) return rests.join("; ")
  const titles = allWorded(items.map((item) => controlWords(titled.control, fieldAt(item, titled.path), names)))
  if (titles === null) return null
  const grouped = new Map<string, string[]>()
  titles.forEach((title, at) => grouped.set(title, [...(grouped.get(title) ?? []), rests[at]!]))
  return [...grouped].map(([title, each]) => `${title}: ${each.join(", ")}`).join("; ")
}

const fieldTakes = (control: Control | FieldControl): string => {
  if (control.kind === "select") return `one of ${control.options.map((one) => `"${one.value}" (${one.words})`).join(", ")}`
  if (control.kind === "toggle") return "true or false"
  if (control.kind === "count") return `a whole number from ${control.least} to ${control.most}`
  if (control.kind === "duration") return `milliseconds, at least ${control.least}`
  if (control.kind === "json") return "JSON"
  if (control.kind === "role") return "a role's id, as roles lists"
  if (control.kind === "toolkit") return "a toolkit's id, as toolkits lists"
  if (control.kind === "component") return "a board's id, as boards lists"
  if (control.kind === "folder") return "a folder's whole path"
  return "text"
}

const takesOf = (control: Control): string => {
  if (control.kind !== "list") return fieldTakes(control)
  return `a list, each { ${control.fields.map((field) => `"${field.path.join(".")}": ${fieldTakes(field.control)}`).join(", ")} }`
}

const listed = (value: Json): readonly Json[] => (Array.isArray(value) ? value : [])

const valueWords = (shown: SettingShown, value: Json, names: Names): string | null => {
  if (shown.control.kind !== "list") return controlWords(shown.control, value, names)
  const items = listed(value)
  return items.length === 0 ? "none" : itemsWords(shown.control, items, names)
}

const UNSAID = "a value only the settings page shows"

type Line = { readonly kind: "line"; readonly line: string } | { readonly kind: "unworded"; readonly label: string }

type Lines = { readonly kind: "lines"; readonly lines: readonly string[] } | { readonly kind: "unworded"; readonly label: string }

const unwordedWords = (label: string): string => `${label} cannot be said in words on the card the person presses, so a Tendy does not change it: leave it out of the set, and the person changes it on the settings page`

const lineOf = (shown: SettingShown, value: Json, now: string | null, names: Names): string | null => {
  const was = now === null ? "" : ` (now ${now})`
  if (value === null) return `- **${shown.label}**: as the garden above holds it${was}`
  const words = valueWords(shown, value, names)
  return words === null ? null : `- **${shown.label}**: ${words}${was}`
}

const waitingIn = (view: View): TendyId | null => {
  const gardens = (view.kind === "card" ? view.items : []).flatMap((item) => (item.kind === "press" && isRecord(item.input) && Array.isArray(item.input.changes) && item.input.changes.length > 0 && typeof item.input.garden === "string" ? [TendyId.spelled(item.input.garden)] : []))
  return gardens[0] ?? null
}

const proseIn = (view: View): readonly string[] => (view.kind === "card" ? view.items : []).flatMap((item) => (item.kind === "prose" ? [item.markdown] : []))

const takenDown = (name: string): string => `Your card for ${name} was still waiting for the person's press: it is taken down, and nothing of it was written.`

export const settingsChanging = (options: ChangeOptions): Changing => {
  const { settings } = options
  const scopeOf = (garden: TendyId): Scope => (garden === options.root() ? { kind: "home" } : { kind: "garden", garden })
  const nameOf = (garden: TendyId): string => (garden === options.root() ? "Home" : options.named(garden))

  const movedWords = (changer: Changer, label: string): string => {
    if (changer.kind === "card") return `${label} changed since this card was drawn, so nothing was changed`
    if (changer.kind === "tendy") return `${label} changed since it was read, so nothing was changed: read it again with settings.read`
    return `${label} changed since it was read, so nothing was changed`
  }

  const secretWords = (changer: Changer, label: string): string =>
    changer.kind === "tendy" ? `${label} is a secret, and a secret never passes through a Tendy: leave it out of the set, since it is given on the settings page, where its field says whether one is given` : `${label} is a secret: it is given on its own, never in a set of settings`

  const reachRefusal = (changer: Changer, garden: TendyId): Answer | null => {
    if (changer.kind !== "tendy") return null
    if (changer.tendy !== garden && !options.above(garden).includes(changer.tendy)) return refused("denied", `${nameOf(garden)} is not your garden nor one inside it: its settings are changed by the Tendy heading it or one above, so nothing was changed`)
    return options.hosts(garden) ? null : refused("unreachable", `${nameOf(garden)} is hosted on another machine, and a Tendy changes the settings only of a garden hosted on its own machine for now, so nothing was changed`)
  }

  const changeRefusal = (changer: Changer, garden: TendyId, change: SettingChange): Answer | null => {
    const shown = settings.declared(change.id)
    if (shown === null) return refused("invalid", `nothing declares the setting ${change.id}: settings.read lists the settings of ${nameOf(garden)}`)
    if (shown.control.kind === "secret") return refused("invalid", secretWords(changer, shown.label))
    if (changer.kind === "tendy" && change.id === REPOSITORY) return refused("invalid", "a garden's repository is chosen with garden.chooseRepository, which checks that the machine holds it: leave it out of the set")
    return shown.here ? refused("invalid", thisMachineWords(change.id)) : null
  }

  const chosenOf = (change: SettingChange): Chosen => ({ id: change.id, value: change.id === REPOSITORY && change.value === "" ? null : change.value, was: change.was })

  const runOf = (change: SettingChange): RunChange | null => {
    const run = runChangeOf(String(change.id), options.offered().roles)
    return run === null ? null : { ...run, value: change.value, was: change.was }
  }

  const check = async (changer: Changer, input: SettingsChange): Promise<Checked> => {
    const refusing = (answer: Answer): Checked => ({ kind: "refused", answer })
    if (input.changes.length === 0) return refusing(refused("invalid", "a set names at least one change, so nothing was changed"))
    const doubled = twice(input.changes)
    if (doubled !== null) return refusing(refused("invalid", `${doubled} is named twice in the set: name each setting once, with its whole value, so nothing was changed`))
    const unreached = reachRefusal(changer, input.garden)
    if (unreached !== null) return refusing(unreached)
    const runs = input.changes.flatMap((change) => runOf(change) ?? [])
    const plain = input.changes.filter((change) => runOf(change) === null)
    if (runs.length > 0 && plain.some((change) => change.id === MODELS_LADDERS)) return refusing(refused("invalid", "a set changes a role's models or accounts, or Fallbacks whole, not both, so nothing was changed"))
    const each = plain.map((change) => changeRefusal(changer, input.garden, change) ?? options.gardenRefusal(input.garden, change.id, change.value)).find((one) => one !== null)
    if (each !== undefined) return refusing(each)
    const composed = runs.length === 0 ? null : await options.runs.compose(input.garden, runs, (label) => movedWords(changer, label))
    if (composed !== null && composed.kind === "refused") return refusing(refused("invalid", composed.why))
    const ladders = composed === null ? [] : [{ id: MODELS_LADDERS, value: composed.own, was: settings.own(input.garden, MODELS_LADDERS) }]
    const laddersRefused = ladders.map((one) => options.gardenRefusal(input.garden, one.id, one.value)).find((one) => one !== null)
    if (laddersRefused !== undefined) return refusing(laddersRefused)
    const chosen = [...plain.map(chosenOf), ...ladders]
    const whole = settings.refusal(scopeOf(input.garden), chosen, (label) => movedWords(changer, label))
    if (whole !== null) return refusing(whole)
    const critical = plain.some((change) => settings.declared(change.id)?.critical !== null) || runs.some((run) => run.decl.critical !== null)
    return { kind: "checked", critical, chosen, runs: composed === null ? [] : composed.lines }
  }

  const write = (changer: Changer, input: SettingsChange, chosen: readonly Chosen[]): Promise<Answer> => settings.writeAll(scopeOf(input.garden), chosen, (label) => movedWords(changer, label))

  const read = async (changer: Changer, garden: TendyId): Promise<Answer> => {
    const unreached = reachRefusal(changer, garden)
    if (unreached !== null) return unreached
    const offered = options.offered()
    const shown = settings.listed(garden).flatMap((one) => {
      const declared = settings.declared(one.setting.id)
      if (declared === null || declared.control.kind === "secret") return []
      return [{ id: one.setting.id, label: declared.label, now: one.setting.value, here: settings.own(garden, one.setting.id), takes: takesOf(declared.control), critical: declared.critical === null ? null : declared.critical.why }]
    })
    const runs = await options.runs.read(garden)
    return doneAll({ garden: nameOf(garden), settings: shown, roles: offered.roles, toolkits: offered.toolkits, boards: offered.boards, runs: runs.runs, machines: runs.machines })
  }

  const lineFor = (input: SettingsChange, change: SettingChange, withNow: boolean, names: Names): Line => {
    const shown = settings.declared(change.id)
    if (shown === null) return { kind: "unworded", label: String(change.id) }
    const read = settings.read(input.garden, change.id)
    const now = withNow ? (valueWords(shown, settings.written(change.id, read === null ? null : (read.chosen ?? read.default)), names) ?? UNSAID) : null
    const line = lineOf(shown, change.value === null ? null : settings.written(change.id, change.value), now, names)
    return line === null ? { kind: "unworded", label: shown.label } : { kind: "line", line }
  }

  const linesOf = (input: SettingsChange, withNow: boolean, worded: readonly Worded[]): Lines => {
    const names = namesOf(options.offered())
    const runs = input.changes.map(runOf)
    const runLine = (at: number): Line | null => {
      const run = runs[at] === null ? undefined : worded[runs.slice(0, at).filter((one) => one !== null).length]
      return run === undefined ? null : { kind: "line", line: `- **${run.label}**: ${run.now}${withNow ? ` (now ${run.was})` : ""}${run.tries === null ? "" : `; ${run.tries}`}` }
    }
    const each = input.changes.map((change, at) => runLine(at) ?? lineFor(input, change, withNow, names))
    const unworded = each.find((one) => one.kind === "unworded")
    if (unworded?.kind === "unworded") return unworded
    return { kind: "lines", lines: each.flatMap((one) => (one.kind === "line" ? [one.line] : [])) }
  }

  const pressInput = (input: SettingsChange): Json => ({ garden: input.garden, changes: input.changes.map((one) => ({ id: one.id, value: one.value, was: one.was })) })

  const proposalWords = (input: SettingsChange, lines: readonly string[]): string => [`Change in ${nameOf(input.garden)}:`, "", ...lines].join("\n")

  const settingsCardOf = (tendy: TendyId) => options.drawn(tendy).find((one) => String(one.region) === SETTINGS_REGION && one.made.kind === "toolkit" && String(one.made.toolkit) === SETTINGS_TOOLKIT)

  const proposal = (input: SettingsChange, lines: readonly string[]): View => ({
    kind: "card",
    items: [
      { kind: "prose", markdown: proposalWords(input, lines) },
      { kind: "press", label: `Change ${counted(input.changes.length)}`, tool: "settings.change", input: pressInput(input), open: [], glyph: "play" },
      { kind: "press", label: "Drop", tool: "settings.change", input: { garden: input.garden, changes: [] }, open: [], glyph: "trash" },
    ],
  })

  const changedLines = async (input: SettingsChange): Promise<readonly string[]> => {
    const lines = linesOf(input, false, await options.runs.worded(input.garden, input.changes.flatMap((change) => runOf(change) ?? [])))
    return lines.kind === "lines" ? lines.lines : [`- ${counted(input.changes.length)}`]
  }

  const redrawnCard = async (input: SettingsChange): Promise<View | null> => {
    const checked = await check({ kind: "page" }, input)
    const lines = checked.kind === "checked" ? linesOf(input, true, checked.runs) : null
    if (lines === null || lines.kind !== "lines") return null
    const card = proposal(input, lines.lines)
    return card.kind === "card" ? { kind: "card", items: [{ kind: "prose", markdown: `${CARD_CHANGED}.` }, ...card.items] } : null
  }

  const pressed = async (input: SettingsChange, answer: Answer): Promise<{ readonly view: View; readonly letter: string }> => {
    const name = nameOf(input.garden)
    if (input.changes.length === 0) return { view: { kind: "card", items: [{ kind: "prose", markdown: `Dropped: nothing was changed in ${name}.` }] }, letter: `The person dropped your card: nothing was changed in ${name}.` }
    const redrawn = isCardChanged(answer) ? await redrawnCard(input) : null
    if (redrawn !== null) return { view: redrawn, letter: `The person pressed your card for ${name}, but what it would change had changed since it was drawn, so nothing was written: it is drawn again as it now reads, for their press.` }
    if (answer.kind === "refused") {
      return {
        view: { kind: "card", items: [{ kind: "prose", markdown: `${sentence(answer.refusal.why)}.` }] },
        letter: `The person pressed your card for ${name}: ${answer.refusal.why}. Read its settings again with settings.read and change them again.`,
      }
    }
    return {
      view: { kind: "card", items: [{ kind: "prose", markdown: [`Changed in ${name}:`, "", ...(await changedLines(input))].join("\n") }] },
      letter: `The person pressed your card: ${counted(input.changes.length)} changed in ${name}.`,
    }
  }

  const change = async (changer: Changer, input: SettingsChange, card: (view: View) => Promise<Answer>): Promise<Answer> => {
    if (changer.kind === "card" && input.changes.length === 0) return done("dropped", input.garden)
    const checked = await check(changer, input)
    if (checked.kind === "refused") return checked.answer
    if (changer.kind === "card") {
      const lines = linesOf(input, true, checked.runs)
      const shownCard = settingsCardOf(changer.tendy)
      const held = lines.kind === "lines" && shownCard !== undefined && !proseIn(shownCard.view).includes(proposalWords(input, lines.lines))
      return held ? refused("invalid", CARD_CHANGED) : write(changer, input, checked.chosen)
    }
    if (changer.kind !== "tendy" || !checked.critical) return write(changer, input, checked.chosen)
    const shown = settingsCardOf(changer.tendy)
    const earlier = shown === undefined ? null : waitingIn(shown.view)
    const lines = linesOf(input, true, checked.runs)
    if (lines.kind === "unworded") return refused("invalid", unwordedWords(lines.label))
    const drawn = await card(proposal(input, lines.lines))
    if (drawn.kind !== "done") return drawn
    return done("proposed", earlier === null ? SETTINGS_PROPOSED : `${SETTINGS_PROPOSED} ${takenDown(nameOf(earlier))}`)
  }

  const byPerson = async (input: SettingsChange): Promise<Answer> => {
    const checked = await check({ kind: "page" }, input)
    return checked.kind === "refused" ? checked.answer : write({ kind: "page" }, input, checked.chosen)
  }

  return { read, check, write, change, byPerson, pressed }
}

export const ONLY_ITS_OWN_CARD = "settings are changed by a press only from the card settings.change drew with that set: this press was drawn by something else, so nothing was changed"

export const NOT_BY_A_TOOLKIT = "a toolkit's own code changes no settings with settings.change: a Tendy changes its garden's settings, or the person does"

const drawnBySettings = (tend: Tend): boolean => tend.madeBy.kind === "pressed" && tend.madeBy.pressed.drawnBy.kind === "toolkit" && tend.madeBy.pressed.drawnBy.toolkit === SETTINGS_TOOLKIT

type ChangerOf = { readonly kind: "changer"; readonly changer: Changer } | { readonly kind: "refused"; readonly answer: Answer }

const changerOf = (tend: Tend): ChangerOf => {
  if (tend.caller.kind === "tendy") return { kind: "changer", changer: { kind: "tendy", tendy: tend.caller.who.tendy } }
  if (tend.caller.kind !== "person") return { kind: "refused", answer: refused("denied", NOT_BY_A_TOOLKIT) }
  if (tend.madeBy.kind !== "pressed") return { kind: "changer", changer: { kind: "page" } }
  return drawnBySettings(tend) ? { kind: "changer", changer: { kind: "card", tendy: tend.caller.garden } } : { kind: "refused", answer: refused("denied", ONLY_ITS_OWN_CARD) }
}

export const readPort =
  (changing: () => Changing) =>
  async (tend: Tend, input: SettingsAsked): Promise<Answer> => {
    const changer = changerOf(tend)
    return changer.kind === "refused" ? changer.answer : await changing().read(changer.changer, input.garden)
  }

export const PRESSED_ALREADY = "this card was pressed already, so nothing more was changed"

export const changePort =
  (changing: () => Changing, pressed: Set<TendyId>) =>
  async (tend: Tend, input: SettingsChange): Promise<Answer> => {
    const changer = changerOf(tend)
    if (changer.kind === "refused") return changer.answer
    if (changer.changer.kind === "card" && pressed.has(tend.caller.garden)) return refused("invalid", PRESSED_ALREADY)
    if (changer.changer.kind === "card") pressed.add(tend.caller.garden)
    const answer = await changing().change(changer.changer, input, (view) => {
      if (changer.changer.kind === "tendy") pressed.delete(changer.changer.tendy)
      return tend.draw(SETTINGS_REGION, view, "own")
    })
    if (changer.changer.kind !== "card") return answer
    const after = await changing().pressed(input, answer)
    await tend.draw(SETTINGS_REGION, after.view, "own")
    await tend.mail(tend.caller.garden, after.letter)
    if (isCardChanged(answer)) pressed.delete(tend.caller.garden)
    return answer
  }

export const settingsToolkits = (changing: () => Changing): readonly Toolkit[] => [derivedToolkit("settings.read", "Settings", "gardenHead", readPort(changing)), derivedToolkit("settings.change", "Settings", "gardenHead", changePort(changing, new Set()))]
