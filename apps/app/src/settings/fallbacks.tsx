import { useRef, useState, type ReactNode } from "react"

import { accountCardWords, appliesClash, CONDITION_WORDS, credentialWords, duplicateMap, duplicateWords, LadderName, MAP_KIND_WORDS, modelOfTarget, sameTarget, SettingId, sameCredential, targetOf, type CardId, type Effort, type Json, type MapApplies, type ModelTarget, type Picked, type PickedCredential, type PickEntry, type ProgramName, type RoleId, type TendyId } from "../../../../packages/protocol/src/index"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import type { Measure } from "../kit/measure"
import type { MenuEntry } from "../kit/menu"
import { IconButton, Press, pressClass, TYPED } from "../kit/primitives"
import { kindIn, ProgramMark } from "../kit/program-mark"
import type { Notice } from "../kit/refusal"
import { OPENS_ON_ROUTE, RoutePicker, type PickerHost, type Picks } from "../kit/route-picker"
import { Segmented } from "../kit/segmented"
import { SourceMarkOrNone } from "../kit/source-mark"
import {
  accountConditions,
  addAccount,
  addLine,
  addModel,
  changeAccount,
  changeModel,
  conditionsBetween,
  idsInOrder,
  lineAt,
  offeredTargets,
  placeCard,
  rankOf,
  readKept,
  removeCard,
  removeLine,
  restoreOf,
  retimed,
  tidy,
  withLine,
  type Condition,
  type ShownAccount,
  type ShownAccounts,
  type ShownItem,
  type ShownModel,
  type ShownModels,
} from "./fallback-map"
import { Opener, useFocusBack } from "./focus-back"
import { allPicks, type MachinePicks } from "./machine-picks"
import { MapDrawing, type CanvasCard, type CanvasLine, type DrawActs, type Drawing } from "./map-canvas"
import { Note } from "./note"

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

type Write = (own: readonly Json[]) => Promise<Notice | null>

type Choice<T> = { readonly value: T; readonly label: string }

type Machines = readonly Choice<string>[]

export type KeptMap = { readonly value: Json; readonly keptAbove: string | null }

export type MapOffers = { readonly picks: MachinePicks; readonly machines: Machines; readonly roles: readonly Choice<RoleId>[]; readonly gardens: readonly Choice<TendyId>[] }

export type FallbackMapsProps = { readonly maps: readonly KeptMap[]; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly write: Write }

type Kind = ShownItem["kind"]

const ADD_WORDS: Readonly<Record<Kind, string>> = { accounts: "Add an Accounts map", models: "Add a Models map" }

const entriesOf = (picks: Picks): readonly PickEntry[] => (picks.kind === "read" ? picks.pickable.entries : [])

const hasAccount = (entry: PickEntry, credential: PickedCredential): boolean => credential.kind === "own" || entry.accounts.some((one) => one.kind === credential.kind && one.name === credential.name)

const missingAccounts = (program: ProgramName, credential: PickedCredential, held: MachinePicks, machines: Machines): readonly string[] => {
  if (credential.kind === "own") return []
  return [...held.entries()].flatMap(([machine, picks]) => {
    const entry = picks.kind === "read" ? picks.pickable.entries.find((one) => one.name === program) : undefined
    if (entry === undefined || hasAccount(entry, credential)) return []
    const label = machines.find((one) => one.value === machine)?.label ?? machine
    return [`Not on ${label}. Tendies pass it over.`]
  })
}

const machineOf = (program: ProgramName, held: MachinePicks, machines: Machines): string | null => {
  const found = [...held.entries()].find(([, picks]) => picks.kind === "read" && picks.pickable.entries.some((one) => one.name === program))
  return found === undefined ? null : (machines.find((one) => one.value === found[0])?.label ?? found[0])
}

type Seen = { readonly entries: readonly PickEntry[]; readonly picks: Picks; readonly held: MachinePicks; readonly machines: Machines; readonly servedBy: (target: ModelTarget) => readonly string[] }

const listedOf = (entry: PickEntry | undefined): readonly { readonly id: ModelTarget; readonly name: string; readonly route: string | null; readonly efforts: readonly Effort[] }[] =>
  (entry?.models?.listed?.models ?? []).map((offer) => ({ id: { kind: "model", model: offer.id }, name: offer.name, route: offer.route, efforts: offer.efforts }))

const DEFAULT_WORDS = "The program's default"

const modelName = (target: ModelTarget, entries: readonly PickEntry[]): string => {
  if (target.kind === "default") return DEFAULT_WORDS
  return entries.flatMap((entry) => entry.models?.listed?.models ?? []).find((offer) => offer.id === target.model)?.name ?? target.model
}

const modelCardWords = (card: Pick<ShownModel, "target" | "effort">, entries: readonly PickEntry[]): string => `${modelName(card.target, entries)} · ${card.effort ?? "default effort"}`

const servedWords = (card: ShownAccount, entries: readonly PickEntry[]): string => {
  const names = card.serves.map((target) => (target.kind === "default" ? "the program's default" : modelName(target, entries)))
  if (names.length < 3) return `Serves ${names.join(" and ")}`
  return `Serves ${names[0]}, ${names[1]} and ${names.length - 2} more`
}

const everyModel = (program: ProgramName, entries: readonly PickEntry[]): readonly ModelTarget[] => [{ kind: "default" }, ...listedOf(entries.find((one) => one.name === program)).map((one) => one.id)]

function StartsHere() {
  return (
    <span data-starts="" className="flex items-center gap-0.5 text-meta text-muted">
      <Icon name="play" size={10} />
      Starts here
    </span>
  )
}

function AccountFace({ card, starts, seen }: { readonly card: ShownAccount; readonly starts: boolean; readonly seen: Seen }) {
  const unlisted = seen.picks.kind === "read" && !seen.entries.some((one) => one.name === card.program) ? [`${card.program} is not listed under Programs for this garden`] : []
  const missing = missingAccounts(card.program, card.credential, seen.held, seen.machines)
  const runsOn = machineOf(card.program, seen.held, seen.machines)
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span className="flex w-full items-center gap-1 pr-3 text-ui font-medium text-ink">
        <ProgramMark kind={kindIn(seen.entries, card.program)} size={14} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{card.program}</span>
      </span>
      {starts ? <StartsHere /> : null}
      <span className="text-meta text-muted [overflow-wrap:anywhere]">{credentialWords(card.credential)}</span>
      {runsOn === null ? null : (
        <span data-card-machine="" className="text-meta text-muted [overflow-wrap:anywhere]">
          Runs on {runsOn}
        </span>
      )}
      <span className="text-meta text-ink [overflow-wrap:anywhere]">{servedWords(card, seen.entries)}</span>
      {unlisted.map((words) => (
        <span key={words} data-card-refused="" className="text-meta text-red [overflow-wrap:anywhere]">
          {words}
        </span>
      ))}
      {missing.map((words) => (
        <span key={words} data-card-refused="" className="text-meta text-muted [overflow-wrap:anywhere]">
          {words}
        </span>
      ))}
    </span>
  )
}

function ModelFace({ card, starts, seen }: { readonly card: ShownModel; readonly starts: boolean; readonly seen: Seen }) {
  const servedBy = seen.servedBy(card.target)
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span data-card-title="" className="w-full pr-3 text-ui font-medium text-ink [overflow-wrap:anywhere]">
        {modelName(card.target, seen.entries)}
      </span>
      {servedBy.length === 0 ? null : (
        <span data-card-marks="" className="flex flex-wrap items-center gap-1">
          {servedBy.map((kind) => (
            <ProgramMark key={kind} kind={kind} size={14} />
          ))}
        </span>
      )}
      {starts ? <StartsHere /> : null}
      <span className="text-meta text-muted [overflow-wrap:anywhere]">{card.effort ?? "default effort"}</span>
    </span>
  )
}

const pressedClass = (on: boolean): string => cx(pressClass(on ? "quiet" : "ghost"), on && "bg-selected")

function ModelPicker({ title, seen, picker, onModel, onPicked, onClose }: { readonly title: string; readonly seen: Seen; readonly picker: PickerHost; readonly onModel: ((picked: Picked) => void) | null; readonly onPicked: (picked: Picked) => void; readonly onClose: () => void }) {
  return (
    <RoutePicker
      title={title}
      picks={seen.picks}
      chosen={null}
      ladders="none"
      opens={OPENS_ON_ROUTE}
      host={picker}
      working={false}
      onModel={onModel}
      onChoose={(choice) => {
        onClose()
        if (choice.kind === "picked") onPicked(choice.picked)
      }}
      onSettings={onClose}
      onClose={onClose}
    />
  )
}

function Choices<T extends string>({ label, choices, words, chosen, onChoose }: { readonly label: string; readonly choices: readonly T[]; readonly words: (choice: T) => string; readonly chosen: T | null; readonly onChoose: (choice: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="w-28 flex-none text-meta text-muted">{label}</span>
      <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
        {choices.map((choice) => (
          <button key={choice} type="button" aria-pressed={chosen === choice} className={pressedClass(chosen === choice)} onClick={() => onChoose(choice)}>
            <Icon name={chosen === choice ? "check" : "down"} size={12} />
            {words(choice)}
          </button>
        ))}
      </div>
    </div>
  )
}

function Toggle({ label, tag, on, disabled, onPress }: { readonly label: string; readonly tag: string | null; readonly on: boolean; readonly disabled: boolean; readonly onPress: () => void }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} className={pressedClass(on)} onClick={onPress}>
      <Icon name={on ? "check" : "plus"} size={12} />
      {label}
      {tag === null ? null : <span className="text-meta text-faint">{` · ${tag}`}</span>}
    </button>
  )
}

const PANEL = "flex flex-col gap-2 rounded-card border border-line p-2"

function Cancel({ onCancel }: { readonly onCancel: () => void }) {
  return (
    <Press kind="ghost" icon="x" onClick={onCancel}>
      Cancel
    </Press>
  )
}

type AccountChoice = { readonly program: ProgramName; readonly credential: PickedCredential }

const accountChoices = (entries: readonly PickEntry[]): readonly AccountChoice[] =>
  entries.filter((entry) => entry.on).flatMap((entry) => [{ kind: "own" } as const, ...entry.accounts].map((credential) => ({ program: entry.name, credential })))

const sameChoice = (a: AccountChoice, b: AccountChoice): boolean => a.program === b.program && sameCredential(a.credential, b.credential)

type AccountPick = { readonly kind: "adds" } | { readonly kind: "chooses"; readonly chosen: AccountChoice | null }

const chosenIn = (pick: AccountPick, choice: AccountChoice): boolean | undefined => (pick.kind === "adds" ? undefined : pick.chosen !== null && sameChoice(choice, pick.chosen))

const choiceClass = (on: boolean | undefined): string => (on === undefined ? pressedClass(false) : cx(pressClass("quiet"), on && "bg-selected"))

function AccountButtons({ seen, taken, pick, onChoose }: { readonly seen: Seen; readonly taken: readonly AccountChoice[]; readonly pick: AccountPick; readonly onChoose: (choice: AccountChoice) => void }) {
  return (
    <>
      {accountChoices(seen.entries).filter((choice) => !taken.some((one) => sameChoice(one, choice))).map((choice) => {
        const on = chosenIn(pick, choice)
        return (
          <button key={accountCardWords(choice)} type="button" aria-label={accountCardWords(choice)} aria-pressed={on} className={choiceClass(on)} onClick={() => onChoose(choice)}>
            <ProgramMark kind={kindIn(seen.entries, choice.program)} size={12} />
            {choice.program}
            <span className="text-muted">{credentialWords(choice.credential)}</span>
          </button>
        )
      })}
    </>
  )
}

function AccountPanel({ label, seen, taken, onChoose, onCancel }: { readonly label: string; readonly seen: Seen; readonly taken: readonly AccountChoice[]; readonly onChoose: (choice: AccountChoice) => void; readonly onCancel: () => void }) {
  return (
    <div role="group" aria-label={label} className={cx(PANEL, "flex-row flex-wrap items-center")}>
      <AccountButtons seen={seen} taken={taken} pick={{ kind: "adds" }} onChoose={onChoose} />
      <Cancel onCancel={onCancel} />
    </div>
  )
}

const servedOptions = (card: ShownAccount, entries: readonly PickEntry[]): readonly { readonly target: ModelTarget; readonly name: string; readonly tag: string | null }[] => {
  const listed = listedOf(entries.find((one) => one.name === card.program)).map((one) => ({ target: one.id, name: one.name, route: one.route }))
  const known = [{ target: { kind: "default" } as const, name: DEFAULT_WORDS, route: null }, ...listed]
  const kept = card.serves.filter((target) => !known.some((one) => sameTarget(one.target, target))).map((target) => ({ target, name: modelName(target, entries), route: null }))
  const all = [...known, ...kept]
  return all.map((one) => ({ target: one.target, name: one.name, tag: all.filter((other) => other.name === one.name).length > 1 ? (one.route ?? modelOfTarget(one.target)) : null }))
}

const missingWords = (entry: PickEntry | undefined, program: ProgramName): string | null => {
  if (entry?.models?.listed !== null && entry?.models?.listed !== undefined) return null
  const why = entry?.models?.failed?.why
  return why === undefined ? `${program} has not listed its models yet` : `${program} has not listed its models: ${why}`
}

function ServedPanel({ card, seen, picker, onServe, onDone }: { readonly card: ShownAccount; readonly seen: Seen; readonly picker: PickerHost; readonly onServe: (serves: readonly ModelTarget[]) => void; readonly onDone: () => void }) {
  const [picking, setPicking] = useState(false)
  const options = servedOptions(card, seen.entries)
  const serves = (target: ModelTarget): boolean => card.serves.some((one) => sameTarget(one, target))
  const toggled = (target: ModelTarget): readonly ModelTarget[] => options.map((one) => one.target).filter((one) => serves(one) !== sameTarget(one, target))
  const missing = missingWords(
    seen.entries.find((one) => one.name === card.program),
    card.program,
  )
  const words = accountCardWords(card)
  const chooser = picking ? (
    <ModelPicker
      title={`A model ${words} serves`}
      seen={seen}
      picker={picker}
      onModel={null}
      onPicked={(picked) => {
        if (picked.model !== null && !serves(targetOf(picked.model))) onServe([...card.serves, { kind: "model", model: picked.model }])
      }}
      onClose={() => setPicking(false)}
    />
  ) : null
  return (
    <div role="group" aria-label={`Models ${words} serves`} className={PANEL}>
      <div className="flex flex-wrap items-center gap-1">
        {options.map((one) => (
          <Toggle key={modelOfTarget(one.target) ?? "default"} label={one.name} tag={one.tag} on={serves(one.target)} disabled={serves(one.target) && card.serves.length === 1} onPress={() => onServe(toggled(one.target))} />
        ))}
      </div>
      {missing === null ? null : (
        <div className="relative flex flex-wrap items-center gap-2">
          <span className="text-meta text-muted">{missing}</span>
          <Press kind="quiet" icon="plus" onClick={() => setPicking(true)}>
            Choose a model…
          </Press>
          {chooser}
        </div>
      )}
      <div>
        <Press kind="ghost" icon="check" onClick={onDone}>
          Done
        </Press>
      </div>
    </div>
  )
}

type Panel =
  | { readonly kind: "connect"; readonly from: CardId; readonly on: Condition | null; readonly to: CardId | null }
  | { readonly kind: "line"; readonly at: number }
  | { readonly kind: "served"; readonly card: CardId }
  | { readonly kind: "account"; readonly card: CardId | null }
  | { readonly kind: "model"; readonly card: CardId | null }
  | { readonly kind: "start"; readonly leaving: CardId }

type Drawn = {
  readonly wordsOf: (id: CardId) => string
  readonly offered: (from: CardId) => readonly Condition[]
}

function ConnectPanel({ map, panel, drawn, onStep, onCancel }: { readonly map: ShownItem; readonly panel: Extract<Panel, { readonly kind: "connect" }>; readonly drawn: Drawn; readonly onStep: (next: Extract<Panel, { readonly kind: "connect" }>) => void; readonly onCancel: () => void }) {
  const { from, on, to } = panel
  const offered = drawn.offered(from).filter((one) => offeredTargets(map, from, one).some((id) => to === null || id === to))
  const label = to === null ? `Connect ${drawn.wordsOf(from)}` : `Connect ${drawn.wordsOf(from)} to ${drawn.wordsOf(to)}`
  return (
    <div role="group" aria-label={label} className={PANEL}>
      {on === null ? <Choices label="When" choices={offered} words={(one) => CONDITION_WORDS[one]} chosen={null} onChoose={(one) => onStep({ ...panel, on: one })} /> : null}
      {on !== null && to === null ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="w-28 flex-none text-meta text-muted">Goes to</span>
          <div role="group" aria-label="Which card it goes to" className="flex flex-wrap items-center gap-1">
            {offeredTargets(map, from, on).map((id) => (
              <Press key={id} kind="ghost" icon="down" onClick={() => onStep({ ...panel, to: id })}>
                {drawn.wordsOf(id)}
              </Press>
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        {on !== null && drawn.offered(from).length > 1 ? (
          <Press kind="ghost" icon="chevron_l" onClick={() => onStep({ ...panel, on: null })}>
            Back
          </Press>
        ) : null}
        <Cancel onCancel={onCancel} />
      </div>
    </div>
  )
}

function LinePanel({ map, at, drawn, onWrite, onDone }: { readonly map: ShownItem; readonly at: number; readonly drawn: Drawn; readonly onWrite: (next: ShownItem) => void; readonly onDone: () => void }) {
  const line = lineAt(map, at)
  const earlier = retimed(map, at, -1)
  const later = retimed(map, at, 1)
  const choices = conditionsBetween(map, at, drawn.offered(line.from))
  return (
    <div role="group" aria-label={`The line from ${drawn.wordsOf(line.from)} on ${CONDITION_WORDS[line.on]} to ${drawn.wordsOf(line.to)}`} className={PANEL}>
      {choices.length > 1 ? <Choices label="When" choices={choices} words={(one) => CONDITION_WORDS[one]} chosen={line.on} onChoose={(on) => onWrite(withLine(map, at, { ...line, on }))} /> : null}
      <div className="flex flex-wrap items-center gap-1">
        {earlier !== map ? (
          <Press kind="ghost" icon="up" onClick={() => onWrite(earlier)}>
            Try it earlier
          </Press>
        ) : null}
        {later !== map ? (
          <Press kind="ghost" icon="down" onClick={() => onWrite(later)}>
            Try it later
          </Press>
        ) : null}
        <Press kind="ghost" icon="trash" onClick={() => onWrite(removeLine(map, at))}>
          Remove this line
        </Press>
        <Press kind="ghost" icon="check" onClick={onDone}>
          Done
        </Press>
      </div>
    </div>
  )
}

function StartInstead({ map, leaving, drawn, onChoose, onCancel }: { readonly map: ShownItem; readonly leaving: CardId; readonly drawn: Drawn; readonly onChoose: (start: CardId) => void; readonly onCancel: () => void }) {
  return (
    <div role="group" aria-label="Which card starts instead" className="flex flex-wrap items-center gap-1 pt-1 text-meta text-muted">
      <span className="pr-1">Which card starts instead?</span>
      {idsInOrder(map)
        .filter((id) => id !== leaving)
        .map((id) => (
          <Press key={id} kind="quiet" icon="play" onClick={() => onChoose(id)}>
            {drawn.wordsOf(id)}
          </Press>
        ))}
      <Cancel onCancel={onCancel} />
    </div>
  )
}

const APPLIES_KINDS = [
  { value: "everything", label: "Everything" },
  { value: "roles", label: "Roles" },
  { value: "gardens", label: "Gardens" },
] as const

const appliesOfKind = (kind: MapApplies["kind"]): MapApplies => {
  if (kind === "roles") return { kind, roles: [] }
  if (kind === "gardens") return { kind, gardens: [] }
  return { kind }
}

const toggledIn = <T,>(list: readonly T[], one: T): readonly T[] => (list.includes(one) ? list.filter((other) => other !== one) : [...list, one])

const labelOf = <T,>(choices: readonly Choice<T>[], value: T & string): string => choices.find((one) => one.value === value)?.label ?? value

const namedIn = (applies: Exclude<MapApplies, { readonly kind: "everything" }>, offers: MapOffers): readonly string[] => {
  if (applies.kind === "roles") return applies.roles.map((role) => labelOf(offers.roles, role))
  return applies.gardens.map((garden) => labelOf(offers.gardens, garden))
}

const NONE_YET: Readonly<Record<"roles" | "gardens", string>> = { roles: "Applies to no role yet", gardens: "Applies to no garden yet" }

const appliedWords = (applies: MapApplies, offers: MapOffers): string => {
  if (applies.kind === "everything") return "Applies to everything"
  const named = namedIn(applies, offers)
  return named.length === 0 ? NONE_YET[applies.kind] : `Applies to ${named.join(", ")}`
}

function AppliesPicker({ label, applies, offers, onChange }: { readonly label: string; readonly applies: MapApplies; readonly offers: MapOffers; readonly onChange: (applies: MapApplies) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1 pt-1">
      <span className="w-28 flex-none text-meta text-muted">Applies to</span>
      <Segmented label={`What ${label.toLowerCase()}`} value={applies.kind} options={APPLIES_KINDS} onChange={(kind) => onChange(appliesOfKind(kind))} />
      {applies.kind === "roles"
        ? offers.roles.map((role) => <Toggle key={role.value} label={role.label} tag={null} on={applies.roles.includes(role.value)} disabled={false} onPress={() => onChange({ kind: "roles", roles: toggledIn(applies.roles, role.value) })} />)
        : null}
      {applies.kind === "gardens"
        ? offers.gardens.map((garden) => <Toggle key={garden.value} label={garden.label} tag={null} on={applies.gardens.includes(garden.value)} disabled={false} onPress={() => onChange({ kind: "gardens", gardens: toggledIn(applies.gardens, garden.value) })} />)
        : null}
    </div>
  )
}

const parsedName = (name: string): { readonly kind: "name"; readonly name: LadderName } | { readonly kind: "refused"; readonly notice: Notice } => {
  const parsed = LadderName.parse(name)
  if (parsed.kind === "id") return { kind: "name", name: parsed.id }
  return { kind: "refused", notice: { tone: "error", words: `${JSON.stringify(name)} cannot name a map: use ${parsed.refusal.grammar}` } }
}

function NameField({ value, onCommit, onRefused }: { readonly value: string; readonly onCommit: (name: LadderName) => void; readonly onRefused: (notice: Notice) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    const typed = draft === null ? "" : draft.trim()
    setDraft(null)
    if (typed === "" || typed === value) return
    const parsed = parsedName(typed)
    if (parsed.kind === "refused") return onRefused(parsed.notice)
    onCommit(parsed.name)
  }
  return (
    <input
      type="text"
      {...TYPED}
      aria-label="Fallback map name"
      className={cx(FIELD, "w-50 font-medium")}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
      }}
    />
  )
}

type MapRowData = { readonly map: ShownItem; readonly at: number | null; readonly keptAbove: string | null; readonly inexact: string | null; readonly clash: string | null }

type RowProps = { readonly row: MapRowData; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly seen: Seen; readonly save: (at: number, next: ShownItem | null) => Promise<Notice | null> }

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

const cardMenu = (move: (() => void) | null, own: readonly MenuEntry[], connect: () => void, start: (() => void) | null, remove: () => void): readonly MenuEntry[] => [
  ...own,
  { kind: "glyph", label: "Connect…", icon: "down", onSelect: connect },
  ...(move === null ? [] : [{ kind: "glyph", label: "Move…", icon: "grip", onSelect: move } as const]),
  ...(start === null ? [] : [{ kind: "glyph", label: "Make it the start", icon: "play", onSelect: start } as const]),
  { kind: "danger", label: "Remove", icon: "trash", onSelect: remove },
]

const onWords = (conditions: readonly Condition[]): string => (conditions.length === 1 ? `on ${CONDITION_WORDS[conditions[0]!]}` : "on every condition it can take")

const PANEL_OF: Readonly<Record<Kind, "account" | "model">> = { accounts: "account", models: "model" }

const ADD_CARD_WORDS: Readonly<Record<Kind, string>> = { accounts: "Add an account", models: "Add a model" }

function ServedFor({ map, id, seen, picker, onDone, onWrite }: { readonly map: ShownAccounts; readonly id: CardId; readonly seen: Seen; readonly picker: PickerHost; readonly onDone: () => void; readonly onWrite: (next: ShownAccounts) => void }) {
  const card = map.cards.find((one) => one.id === id)
  if (card === undefined) return null
  return <ServedPanel card={card} seen={seen} picker={picker} onDone={onDone} onServe={(serves) => onWrite(changeAccount(map, card.id, (one) => ({ ...one, serves })))} />
}

function MapRow({ row, offers, picker, measure, seen, save }: RowProps) {
  const { map, at } = row
  const [notice, setNotice] = useState<Notice | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [gutters, setGutters] = useState<ReadonlyMap<CardId, number> | null>(null)
  const editable = at !== null
  const asked = useRef(0)
  const told = (said: Notice | null): void => {
    asked.current += 1
    setNotice(said)
    if (said !== null && said.tone === "error") setPanel(null)
  }
  const saved = async (next: ShownItem | null): Promise<void> => {
    if (at === null) return
    asked.current += 1
    const mine = asked.current
    const said = await save(at, next)
    if (mine === asked.current) told(said)
  }
  const written = async (next: ShownItem | null): Promise<void> => {
    if (at === null) return
    setPanel(null)
    await saved(next)
  }
  const entries = seen.entries
  const cardWords = new Map<CardId, string>(map.kind === "accounts" ? map.cards.map((card) => [card.id, accountCardWords(card)]) : map.cards.map((card) => [card.id, modelCardWords(card, entries)]))
  const words = (id: CardId): string => cardWords.get(id) ?? id
  const offered = (from: CardId): readonly Condition[] => {
    if (map.kind === "models") return ["security-blocker"]
    const card = map.cards.find((one) => one.id === from)
    return card === undefined ? [] : accountConditions(kindIn(entries, card.program) ?? "")
  }
  const drawn: Drawn = { wordsOf: words, offered }
  const connect = (from: CardId, to: CardId | null): void => {
    const conditions = offered(from)
    const only = conditions.length === 1 ? conditions[0]! : null
    if (to === null) return setPanel({ kind: "connect", from, on: only, to })
    const left = conditions.filter((on) => offeredTargets(map, from, on).includes(to))
    if (left.length === 0) return setNotice({ tone: "error", words: `${words(from)} already goes to ${words(to)} ${onWords(conditions)}` })
    if (only !== null) return void written(addLine(map, { from, on: only, to }))
    setPanel({ kind: "connect", from, on: null, to })
  }
  const removing = (id: CardId) => (): void => {
    if (map.start === id && map.cards.length > 1) return setPanel({ kind: "start", leaving: id })
    void written(removeCard(map, id, null))
  }
  const starting = (id: CardId): (() => void) | null => (map.start === id ? null : () => void written({ ...map, start: id }))
  const ordered = idsInOrder(map)
  const accountCards = (accounts: ShownAccounts): readonly CanvasCard[] =>
    ordered.flatMap((id) => {
      const card = accounts.cards.find((one) => one.id === id)
      if (card === undefined) return []
      const menu = (move: (() => void) | null): readonly MenuEntry[] =>
        cardMenu(
          move,
          [
            { kind: "glyph", label: "Change account…", icon: "pencil", onSelect: () => setPanel({ kind: "account", card: id }) },
            { kind: "glyph", label: "Models served…", icon: "check", onSelect: () => setPanel({ kind: "served", card: id }) },
            { kind: "marked", label: "Restore here", mark: <Icon name="up" size={13} />, chosen: card.restore, onSelect: () => void written(changeAccount(accounts, id, (one) => ({ ...one, restore: !one.restore }))) },
          ],
          () => connect(id, null),
          starting(id),
          removing(id),
        )
      return [{ id, at: card.at, words: words(id), face: <AccountFace card={card} starts={accounts.start === id} seen={seen} />, menu: editable ? menu : null, restore: restoreOf(accounts, id) }]
    })
  const modelCards = (models: ShownModels): readonly CanvasCard[] =>
    ordered.flatMap((id) => {
      const card = models.cards.find((one) => one.id === id)
      if (card === undefined) return []
      const menu = (move: (() => void) | null): readonly MenuEntry[] => cardMenu(move, [{ kind: "glyph", label: "Change…", icon: "pencil", onSelect: () => setPanel({ kind: "model", card: id }) }], () => connect(id, null), starting(id), removing(id))
      return [{ id, at: card.at, words: words(id), face: <ModelFace card={card} starts={models.start === id} seen={seen} />, menu: editable ? menu : null, restore: [] }]
    })
  const lines: readonly CanvasLine[] = map.lines.map((line, index) => {
    const rank = rankOf(map, index)
    const said = rank === null ? CONDITION_WORDS[line.on] : `${CONDITION_WORDS[line.on]}, tried ${rank}`
    return {
      from: line.from,
      to: line.to,
      words: said,
      press: `${said}, from ${words(line.from)} to ${words(line.to)}`,
      sentence: `${said} goes to ${words(line.to)}`,
      open: editable ? () => setPanel({ kind: "line", at: index }) : null,
    }
  })
  const drawing: Drawing = { name: map.name, start: map.start, cards: map.kind === "accounts" ? accountCards(map) : modelCards(map), lines }
  const acts: DrawActs = editable ? { place: (id, place) => void written(placeCard(map, id, place)), connect: (from, to) => connect(from, to) } : null
  const modelPicked = (card: CardId | null, target: ModelTarget, effortOf: (had: ShownModel["effort"]) => ShownModel["effort"], write: (next: ShownItem) => Promise<void>): void => {
    if (map.kind !== "models") return
    const effort = effortOf(map.cards.find((one) => one.id === card)?.effort ?? null)
    const other = map.cards.find((one) => one.id !== card && sameTarget(one.target, target) && one.effort === effort)
    if (other !== undefined) return told({ tone: "error", words: `${modelCardWords(other, entries)} is already a card on ${map.name}` })
    void write(card === null ? addModel(map, target, effort) : changeModel(map, card, { target, effort }))
  }
  const modelAlone = (card: CardId, picked: Picked): void => {
    const target = targetOf(picked.model)
    const efforts = listedOf(entries.find((one) => one.name === picked.program)).find((one) => sameTarget(one.id, target))?.efforts ?? []
    modelPicked(card, target, (had) => (had !== null && efforts.includes(had) ? had : null), saved)
  }
  const accountPicked = (card: CardId | null, choice: AccountChoice): void => {
    if (map.kind !== "accounts") return
    void written(card === null ? addAccount(map, choice.program, choice.credential, everyModel(choice.program, entries), () => true) : changeAccount(map, card, (one) => ({ ...one, program: choice.program, credential: choice.credential, serves: one.program === choice.program ? one.serves : [{ kind: "default" }] })))
  }
  const pickedPanel = panel?.kind === "model" ? panel : null
  const changing = pickedPanel?.card ?? null
  const accountAsked = (card: CardId | null): string => (card === null ? `Which account ${map.name} adds` : `Which account ${words(card)} becomes`)
  const modelAsked = (card: CardId | null): string => (card === null ? `New model on ${map.name}` : `Change ${words(card)}`)
  const modelPicker =
    pickedPanel === null ? null : (
      <ModelPicker title={modelAsked(pickedPanel.card)} seen={seen} picker={picker} onModel={changing === null ? null : (picked) => modelAlone(changing, picked)} onPicked={(picked) => modelPicked(pickedPanel.card, targetOf(picked.model), () => picked.effort, written)} onClose={() => setPanel(null)} />
    )
  return (
    <li data-fallback-map={map.name} data-kind={map.kind} className="border-b border-line py-2 pl-3">
      <div className="flex min-h-7 items-center gap-3 text-ui text-ink">
        {editable ? <NameField value={map.name} onCommit={(name) => void written({ ...map, name })} onRefused={setNotice} /> : <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{map.name}</span>}
        <span className="flex-1" />
        {!editable || map.cards.length < 2 || gutters === null ? null : (
          <button type="button" aria-label={`Tidy ${map.name}`} className={pressClass("ghost")} onClick={() => void written(tidy(map, (id) => gutters.get(id) ?? 0))}>
            <Icon name="shapes" size={14} />
            Tidy
          </button>
        )}
        {editable ? <IconButton name="trash" label={`Remove ${map.name}`} size={14} box={24} className="" onClick={() => void written(null)} /> : null}
        {editable ? null : <SourceMarkOrNone from={row.keptAbove} back={null} />}
      </div>
      {editable ? <AppliesPicker label={`Where ${map.name} applies`} applies={map.applies} offers={offers} onChange={(applies) => void written({ ...map, applies })} /> : <p className="m-0 pt-1 text-meta text-muted">{appliedWords(map.applies, offers)}</p>}
      {map.start === null && map.cards.length > 0 ? <p className="m-0 pt-1 text-meta text-red">No card starts this map</p> : null}
      {row.clash === null ? null : <Note notice={{ tone: "error", words: row.clash }} />}
      {row.inexact === null ? null : <Note notice={{ tone: "info", words: `Read from the old fallback list ${map.name}: ${row.inexact}. Check it.` }} />}
      <MapDrawing drawing={drawing} acts={acts} measure={measure} onGutters={setGutters} />
      {panel?.kind === "connect" ? (
        <ConnectPanel
          map={map}
          panel={panel}
          drawn={drawn}
          onCancel={() => setPanel(null)}
          onStep={(next) => {
            if (next.on === null || next.to === null) return setPanel(next)
            void written(addLine(map, { from: next.from, on: next.on, to: next.to }))
          }}
        />
      ) : null}
      {panel?.kind === "line" && panel.at < map.lines.length ? <LinePanel map={map} at={panel.at} drawn={drawn} onDone={() => setPanel(null)} onWrite={(next) => void written(next)} /> : null}
      {panel?.kind === "start" ? <StartInstead map={map} leaving={panel.leaving} drawn={drawn} onCancel={() => setPanel(null)} onChoose={(start) => void written(removeCard(map, panel.leaving, start))} /> : null}
      {panel?.kind === "account" && map.kind === "accounts" ? <AccountPanel label={accountAsked(panel.card)} seen={seen} taken={map.cards} onCancel={() => setPanel(null)} onChoose={(choice) => accountPicked(panel.card, choice)} /> : null}
      {panel?.kind === "served" && map.kind === "accounts" ? <ServedFor map={map} id={panel.card} seen={seen} picker={picker} onDone={() => setPanel(null)} onWrite={(next) => void written(next)} /> : null}
      {editable ? (
        <div className="relative pt-1">
          <Press kind="ghost" icon="plus" onClick={() => setPanel({ kind: PANEL_OF[map.kind], card: null })}>
            {ADD_CARD_WORDS[map.kind]}
          </Press>
          {modelPicker}
        </div>
      ) : null}
      <Note notice={notice} />
    </li>
  )
}

function Unread({ why, onRemove }: { readonly why: string; readonly onRemove: (() => void) | null }) {
  return (
    <li data-fallback-unread="" className="flex min-h-7 items-center gap-3 border-b border-line py-2 pl-3 text-meta text-red">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">This fallback map does not read: {why}</span>
      {onRemove === null ? null : <IconButton name="trash" label="Remove the fallback map that does not read" size={14} box={24} className="" onClick={onRemove} />}
    </li>
  )
}

type Start = { readonly kind: "accounts"; readonly account: AccountChoice | null } | { readonly kind: "models"; readonly target: ModelTarget | null; readonly effort: ShownModel["effort"] }

const firstOf = (kind: Kind): Start => (kind === "accounts" ? { kind, account: null } : { kind, target: null, effort: null })

const newMap = (name: LadderName, applies: MapApplies, start: Start, entries: readonly PickEntry[]): ShownItem | null => {
  const empty = { name, applies, start: null, lines: [] }
  if (start.kind === "accounts") return start.account === null ? null : addAccount({ ...empty, kind: "accounts", cards: [] }, start.account.program, start.account.credential, everyModel(start.account.program, entries), () => true)
  return start.target === null ? null : addModel({ ...empty, kind: "models", cards: [] }, start.target, start.effort)
}

const STARTS_ON: Readonly<Record<Kind, string>> = { accounts: "the account it starts on", models: "the model it starts on" }

const saveWhy = (named: boolean, start: Start): string | null => {
  const started = start.kind === "accounts" ? start.account !== null : start.target !== null
  if (named && started) return null
  if (started) return "Give it a name."
  return named ? `Choose ${STARTS_ON[start.kind]}.` : `Give it a name and choose ${STARTS_ON[start.kind]}.`
}

function ModelStart({ said, onPick }: { readonly said: string | null; readonly onPick: () => void }) {
  if (said === null)
    return (
      <Press kind="quiet" icon="plus" onClick={onPick}>
        Choose the model it starts on
      </Press>
    )
  return (
    <Press kind="quiet" icon="pencil" onClick={onPick}>
      {said}
    </Press>
  )
}

function NewMap({ kind, offers, picker, seen, everythingTaken, onSave, onCancel }: { readonly kind: Kind; readonly offers: MapOffers; readonly picker: PickerHost; readonly seen: Seen; readonly everythingTaken: boolean; readonly onSave: (map: ShownItem) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [name, setName] = useState("")
  const [start, setStart] = useState<Start>(firstOf(kind))
  const [applies, setApplies] = useState<MapApplies>(everythingTaken ? { kind: "roles", roles: [] } : { kind: "everything" })
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const save = (): void => {
    const parsed = parsedName(name.trim())
    if (parsed.kind === "refused") return setNotice(parsed.notice)
    const made = newMap(parsed.name, applies, start, seen.entries)
    if (made !== null) void onSave(made).then(setNotice)
  }
  const why = saveWhy(name.trim() !== "", start)
  const said = start.kind === "models" && start.target !== null ? modelCardWords({ target: start.target, effort: start.effort }, seen.entries) : null
  return (
    <div role="group" aria-label={`New ${MAP_KIND_WORDS[kind]} map`} className="flex flex-col gap-2 border-b border-line py-2 pl-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-28">Name</span>
        <input type="text" {...TYPED} aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
      <div className="relative flex min-h-7 flex-wrap items-center gap-1 text-ui text-ink">
        <span className="w-28 flex-none text-meta text-muted">Starts on</span>
        {start.kind === "accounts" ? (
          <AccountButtons seen={seen} taken={[]} pick={{ kind: "chooses", chosen: start.account }} onChoose={(account) => setStart({ kind: "accounts", account })} />
        ) : (
          <ModelStart said={said} onPick={() => setPicking(true)} />
        )}
        {picking ? (
          <ModelPicker title={`Where the new ${MAP_KIND_WORDS[kind]} map starts`} seen={seen} picker={picker} onModel={null} onPicked={(picked) => setStart({ kind: "models", target: targetOf(picked.model), effort: picked.effort })} onClose={() => setPicking(false)} />
        ) : null}
      </div>
      <AppliesPicker label="Where the new map applies" applies={applies} offers={offers} onChange={setApplies} />
      <Note notice={notice} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={pressClass("primary")} disabled={why !== null} onClick={save}>
          <Icon name="check" size={14} />
          Save
        </button>
        <Cancel onCancel={onCancel} />
        {why === null ? null : (
          <span data-save-why="" className="min-w-0 text-meta text-muted [overflow-wrap:anywhere]">
            {why}
          </span>
        )}
      </div>
    </div>
  )
}

type Read = { readonly kind: "unread"; readonly value: Json; readonly why: string; readonly at: number | null } | { readonly kind: "maps"; readonly rows: readonly MapRowData[] }

const readRows = (maps: readonly KeptMap[]): { readonly read: readonly Read[]; readonly own: readonly Json[] } => {
  const own: Json[] = []
  const read = maps.map((kept): Read => {
    const decoded = readKept(kept.value)
    const mine = kept.keptAbove === null
    if (decoded.kind === "refused") {
      if (mine) own.push(kept.value)
      return { kind: "unread", value: kept.value, why: decoded.why, at: mine ? own.length - 1 : null }
    }
    return {
      kind: "maps",
      rows: decoded.value.maps.map((map) => {
        if (mine) own.push(map)
        return { map, at: mine ? own.length - 1 : null, keptAbove: kept.keptAbove, inexact: decoded.value.inexact, clash: null }
      }),
    }
  })
  return { read: withClashes(read), own }
}

const withClashes = (read: readonly Read[]): readonly Read[] => {
  const earlier: ShownItem[] = []
  return read.map((one) => {
    if (one.kind === "unread") return one
    const rows = one.rows.map((row) => {
      const clash = earlier.map((other) => appliesClash([other, row.map])).find((words) => words !== null) ?? null
      earlier.push(row.map)
      return { ...row, clash: clash === null ? null : capital(clash) }
    })
    return { ...one, rows }
  })
}

const changedRefusal = (next: readonly Json[], own: readonly Json[]): string | null => {
  const was = new Set(own.map((one) => JSON.stringify(one)))
  const refused = next.filter((one) => !was.has(JSON.stringify(one))).map(readKept).find((one) => one.kind === "refused")
  return refused === undefined || refused.kind !== "refused" ? null : refused.why.replace(/^value: /, "")
}

const refusalIn = (next: readonly Json[], own: readonly Json[]): string | null => {
  const changed = changedRefusal(next, own)
  if (changed !== null) return changed
  const maps = mapsIn(next)
  const twice = duplicateMap([], maps)
  if (twice !== null) return duplicateWords(twice, "another")
  return appliesClash(maps)
}

const mapsIn = (items: readonly Json[]): readonly ShownItem[] =>
  items.flatMap((item) => {
    const read = readKept(item)
    return read.kind === "decoded" ? read.value.maps : []
  })

const placeOf = (row: MapRowData): string => (row.at === null ? `above ${row.keptAbove}` : `here ${row.at}`)

const rowKey = (row: MapRowData): string => `${row.map.kind} ${placeOf(row)} ${row.map.name}`

function Group({ kind, rows, offers, picker, measure, seen, everythingTaken, save, add }: { readonly kind: Kind; readonly rows: readonly MapRowData[]; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly seen: Seen; readonly everythingTaken: boolean; readonly save: RowProps["save"]; readonly add: (map: ShownItem) => Promise<Notice | null> }) {
  const [adding, setAdding] = useState(false)
  const { root, backTo } = useFocusBack()
  const close = (): void => {
    backTo("add")
    setAdding(false)
  }
  return (
    <div ref={root} role="group" aria-label={MAP_KIND_WORDS[kind]} className="flex flex-col pt-2">
      <p className="m-0 pb-1 text-meta font-medium text-muted">{MAP_KIND_WORDS[kind]}</p>
      <ul className="m-0 list-none p-0">
        {rows.map((row) => (
          <MapRow key={rowKey(row)} row={row} offers={offers} picker={picker} measure={measure} seen={seen} save={save} />
        ))}
      </ul>
      {adding ? (
        <NewMap
          kind={kind}
          offers={offers}
          picker={picker}
          seen={seen}
          everythingTaken={everythingTaken}
          onCancel={close}
          onSave={async (map) => {
            const told = await add(map)
            if (told === null) close()
            return told
          }}
        />
      ) : (
        <Opener name="add">
          <div className="pt-1">
            <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
              {ADD_WORDS[kind]}
            </Press>
          </div>
        </Opener>
      )}
    </div>
  )
}

const withItem = (own: readonly Json[], at: number, next: ShownItem | null): readonly Json[] => {
  if (next === null) return own.filter((_, index) => index !== at)
  return own.map((one, index) => (index === at ? next : one))
}

export function FallbackMaps({ maps, offers, picker, measure, write }: FallbackMapsProps): ReactNode {
  const offered = allPicks(offers.picks)
  const entries = entriesOf(offered)
  const { read, own } = readRows(maps)
  const rows = read.flatMap((one) => (one.kind === "maps" ? one.rows : []))
  const accountMaps = rows.flatMap((row) => (row.map.kind === "accounts" ? [row.map] : []))
  const servedBy = (target: ModelTarget): readonly string[] => {
    const kinds = accountMaps.flatMap((map) => map.cards.filter((card) => card.serves.some((one) => sameTarget(one, target))).map((card) => kindIn(entries, card.program) ?? ""))
    return kinds.filter((kind, at) => kind !== "" && kinds.indexOf(kind) === at)
  }
  const seen: Seen = { entries, picks: offered, held: offers.picks, machines: offers.machines, servedBy }
  const written = async (next: readonly Json[]): Promise<Notice | null> => {
    const refused = refusalIn(next, own)
    if (refused !== null) return { tone: "error", words: capital(refused) }
    return write(next)
  }
  const save = (at: number, next: ShownItem | null): Promise<Notice | null> => written(withItem(own, at, next))
  const removing = (at: number | null): (() => void) | null => (at === null ? null : () => void written(withItem(own, at, null)))
  const add = (map: ShownItem): Promise<Notice | null> => written([...own, map])
  const everything = (kind: Kind): boolean => rows.some((row) => row.map.kind === kind && row.map.applies.kind === "everything")
  return (
    <div className="contents">
      <ul aria-label="Fallback maps that do not read" className="m-0 list-none p-0">
        {read.map((one, index) => (one.kind === "unread" ? <Unread key={index} why={one.why} onRemove={removing(one.at)} /> : null))}
      </ul>
      {(["accounts", "models"] as const).map((kind) => (
        <Group key={kind} kind={kind} rows={rows.filter((row) => row.map.kind === kind)} offers={offers} picker={picker} measure={measure} seen={seen} everythingTaken={everything(kind)} save={save} add={add} />
      ))}
    </div>
  )
}
