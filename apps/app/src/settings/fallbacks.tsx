import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react"

import { accountCardWords, accountNamed, appliesClash, bannedPick, repeatsNearer, CONDITION_WORDS, credentialWords, duplicateMap, duplicateWords, LadderName, LIMIT_KINDS, MAP_KIND_WORDS, modelOfTarget, modelRunBy, sameTarget, SettingId, sameCredential, securityMoveOf, targetOf, type CardId, type Effort, type Json, type MapApplies, type ModelTarget, type Picked, type PickedCredential, type PickEntry, type ProgramName, type RoleId, type RoleInfo, type TendyId, roleNameOf, sameJson, type AppliesNamer } from "../../../../packages/protocol/src/index"
import { machineHeadingOf } from "../../../../packages/view/src/machines"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import type { Measure } from "../kit/measure"
import { MenuButton, type MenuEntry } from "../kit/menu"
import { Press, pressClass, TYPED } from "../kit/primitives"
import { kindIn, listedShown, ProgramMark, READING_NAME } from "../kit/program-mark"
import type { Notice } from "../kit/refusal"
import { fromOpener, fromPress, type DropdownFrom } from "../kit/dropdown"
import { BANNED_FOR_TENDIES, entriesOf, NO_LADDER, NOT_STARTED, OPENS_ON_ROUTE, PickerPress, RoutePicker, type PickerHost, type Picks } from "../kit/route-picker"
import { Segmented } from "../kit/segmented"
import { SourceChip, type Mark } from "../kit/source-mark"
import {
  accountConditions,
  addAccount,
  addLine,
  addModel,
  chainOn,
  changeAccount,
  changeModel,
  idsInOrder,
  pairMoved,
  pairWords,
  pairsOf,
  placeCard,
  readKeptAs,
  type ReadKept,
  removeCard,
  removePair,
  restoreOf,
  startHere,
  targetsOf,
  ticksOf,
  tidy,
  wholeOf,
  withinMachines,
  withTicks,
  type Condition,
  type MachineOf,
  type Pair,
  type There,
  type ShownAccount,
  type ShownAccounts,
  type ShownItem,
  type ShownModel,
  type ShownModels,
} from "./fallback-map"
import { Opener, useFocusBack } from "./focus-back"
import { allPicks, type MachinePicks } from "./machine-picks"
import { isSequence, MapDrawing, type CanvasCard, type CanvasLine, type DrawActs, type Drawing, type MapView } from "./map-canvas"
import { Eyebrow } from "./group"
import { Note } from "./note"
import { GlyphPress } from "../kit/glyph-press"

export const FallbackView = createContext<"auto" | "order">("auto")

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

type Write = (own: readonly Json[]) => Promise<Notice | null>

type Choice<T> = { readonly value: T; readonly label: string }

type Machines = readonly Choice<string>[]

export type KeptMap = { readonly value: Json; readonly keptAbove: Mark | null }

export type MapOffers = { readonly picks: MachinePicks; readonly machines: Machines; readonly roles: readonly Choice<RoleId>[]; readonly gardens: readonly Choice<TendyId>[] }

export type FallbackMapsProps = { readonly maps: readonly KeptMap[]; readonly was: readonly KeptMap[] | null; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly write: Write }

type Kind = ShownItem["kind"]

const ADD_WORDS: Readonly<Record<Kind, string>> = { accounts: "Add an Accounts map", models: "Add a Models map" }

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

const machineIn =
  (held: MachinePicks): MachineOf =>
  (card) =>
    [...held.entries()].find(([, picks]) => picks.kind === "read" && picks.pickable.entries.some((one) => one.name === card.program))?.[0] ?? null

type Served = { readonly kind: string | null; readonly name: string }

type Reason = { readonly words: string; readonly proposed: boolean }

type Seen = {
  readonly entries: readonly PickEntry[]
  readonly named: (program: string) => string
  readonly picks: Picks
  readonly held: MachinePicks
  readonly machines: Machines
  readonly machineOf: MachineOf
  readonly servedBy: (target: ModelTarget) => readonly Served[]
  readonly modelsFor: (applies: MapApplies) => ShownModels | null
}

const listedOf = (entry: PickEntry | undefined): readonly { readonly id: ModelTarget; readonly name: string; readonly route: string | null; readonly efforts: readonly Effort[] }[] =>
  (entry?.models?.listed?.models ?? []).map((offer) => ({ id: { kind: "model", model: offer.id }, name: offer.name, route: offer.route, efforts: offer.efforts }))

const DEFAULT_WORDS = "The program's default"

const bannedOn = (target: ModelTarget, picks: Picks): boolean => picks.kind === "read" && bannedPick(picks.pickable.banned, [], modelOfTarget(target)) !== null

const modelName = (target: ModelTarget, entries: readonly PickEntry[]): string => {
  if (target.kind === "default") return DEFAULT_WORDS
  return entries.flatMap((entry) => entry.models?.listed?.models ?? []).find((offer) => offer.id === target.model)?.name ?? target.model
}

const modelCardWords = (card: Pick<ShownModel, "target" | "effort">, entries: readonly PickEntry[]): string => `${modelName(card.target, entries)} · ${card.effort ?? "default effort"}`

type Runs = { readonly kind: "runs"; readonly runs: string | null; readonly blocked: string | null } | { readonly kind: "unserved"; readonly words: string }

const runWords = (card: Pick<ShownModel, "target" | "effort">, entries: readonly PickEntry[]): string => {
  const model = card.target.kind === "default" ? "its default model" : modelName(card.target, entries)
  return card.effort === null ? model : `${model} · ${card.effort}`
}

const runsWords = (card: Pick<ShownModel, "target" | "effort">, entries: readonly PickEntry[]): string | null => {
  if (card.target.kind !== "default") return `runs ${runWords(card, entries)}`
  return card.effort === null ? null : `runs at ${card.effort} effort`
}

const runsOf = (card: ShownAccount, models: ShownModels | null, entries: readonly PickEntry[]): Runs => {
  if (models === null || models.cards.length === 0) {
    const first = card.serves[0]
    return first === undefined ? { kind: "unserved", words: "Serves no model: tick one under Models served" } : { kind: "runs", runs: runsWords({ target: first, effort: null }, entries), blocked: null }
  }
  const run = modelRunBy(models, card.serves, null, () => true)
  if (run === null) return { kind: "unserved", words: `Serves no model on the Models map ${models.name}: tick one under Models served` }
  const moved = securityMoveOf(models, card.serves, run.id, () => true)
  return { kind: "runs", runs: runsWords(run, entries), blocked: moved === null ? null : `on a security block, runs ${runWords(moved, entries)}` }
}

const everyModel = (program: ProgramName, entries: readonly PickEntry[]): readonly ModelTarget[] => [{ kind: "default" }, ...listedOf(entries.find((one) => one.name === program)).map((one) => one.id)]

const TITLE = "flex w-full min-w-0 items-center gap-1 text-meta font-semibold text-ink"

const FACT = "text-meta text-muted [overflow-wrap:anywhere]"

function Meta({ said, reasons, proposed }: { readonly said: readonly string[]; readonly reasons: readonly Reason[]; readonly proposed: boolean }) {
  const marked = proposed ? <span className="font-medium text-board-accent">{reasons.length === 0 && said.length === 0 ? "proposed" : " · proposed"}</span> : null
  return (
    <>
      {said.length === 0 ? null : (
        <span data-card-meta="" className={FACT}>
          {said.join(" · ")}
          {reasons.length === 0 ? marked : null}
        </span>
      )}
      {reasons.length === 0 && (said.length > 0 || !proposed) ? null : (
        <span data-card-reasons="" className={FACT}>
          {reasons.map((one, at) => (
            <span key={one.words} data-card-reason="" className={one.proposed ? "text-board-accent" : undefined}>
              {`${at === 0 ? "" : " · "}${one.words}`}
            </span>
          ))}
          {marked}
        </span>
      )}
    </>
  )
}

const accountTitle = (card: ShownAccount, seen: Seen): string => {
  const named = accountNamed(card.credential)
  return named === null ? seen.named(card.program) : `${seen.named(card.program)} · ${named}`
}

function AccountFace({ card, seen, models, reasons, proposed }: { readonly card: ShownAccount; readonly seen: Seen; readonly models: ShownModels | null; readonly reasons: readonly Reason[]; readonly proposed: boolean }) {
  const unlisted = seen.picks.kind === "read" && !seen.entries.some((one) => one.name === card.program) ? [`${seen.named(card.program)} is not listed under Programs for this garden`] : []
  const missing = missingAccounts(card.program, card.credential, seen.held, seen.machines)
  const runs = runsOf(card, models, seen.entries)
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span data-card-title="" className={TITLE}>
        <ProgramMark kind={kindIn(seen.entries, card.program)} size={12} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{accountTitle(card, seen)}</span>
      </span>
      {runs.kind === "runs" ? (
        <Meta said={runs.runs === null ? [] : [runs.runs]} reasons={reasons} proposed={proposed} />
      ) : (
        <span data-card-refused="" className="text-fact text-red [overflow-wrap:anywhere]">
          {runs.words}
        </span>
      )}
      {runs.kind === "runs" && runs.blocked !== null ? (
        <span data-card-blocked="" className={FACT}>
          {runs.blocked}
        </span>
      ) : null}
      {unlisted.map((words) => (
        <span key={words} data-card-refused="" className="text-fact text-red [overflow-wrap:anywhere]">
          {words}
        </span>
      ))}
      {missing.map((words) => (
        <span key={words} data-card-refused="" className={FACT}>
          {words}
        </span>
      ))}
    </span>
  )
}

function ModelFace({ card, seen, reasons, proposed }: { readonly card: ShownModel; readonly seen: Seen; readonly reasons: readonly Reason[]; readonly proposed: boolean }) {
  const servedBy = seen.servedBy(card.target)
  const marks = servedBy.flatMap((one) => (one.kind === null ? [] : [one.kind])).filter((kind, at, all) => all.indexOf(kind) === at)
  const banned = bannedOn(card.target, seen.picks)
  const said = [...(servedBy.length === 0 ? [] : [servedBy.map((one) => one.name).join(", ")]), ...(card.effort === null ? [] : [card.effort])]
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span data-card-title="" className={TITLE}>
        {marks.length === 0 ? null : (
          <span data-card-marks="" className="flex flex-none items-center gap-0.5">
            {marks.map((kind) => (
              <ProgramMark key={kind} kind={kind} size={12} />
            ))}
          </span>
        )}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{modelName(card.target, seen.entries)}</span>
      </span>
      <Meta said={said} reasons={reasons} proposed={proposed} />
      {banned ? (
        <span data-card-banned="" className="text-fact text-amber [overflow-wrap:anywhere]">
          {BANNED_FOR_TENDIES}
        </span>
      ) : null}
    </span>
  )
}

const pressedClass = (on: boolean): string => cx(pressClass(on ? "quiet" : "ghost"), on && "bg-selected")

function ModelPicker({ title, from, open, onOpenChange, seen, picker, onModel, onPicked }: { readonly title: string; readonly from: DropdownFrom; readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly seen: Seen; readonly picker: PickerHost; readonly onModel: ((picked: Picked) => void) | null; readonly onPicked: (picked: Picked) => void }) {
  return (
    <RoutePicker
      title={title}
      titleRow="drawn"
      from={from}
      open={open}
      onOpenChange={onOpenChange}
      picks={seen.picks}
      chosen={null}
      ladders="none"
      ladder={NO_LADDER}
      opens={OPENS_ON_ROUTE}
      host={picker}
      now={NOT_STARTED}
      onModel={onModel}
      onChoose={(choice) => {
        onOpenChange(false)
        if (choice.kind === "picked") onPicked(choice.picked)
      }}
      onSettings={() => onOpenChange(false)}
    />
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

function Asked({ label, className, onEscape, children }: { readonly label: string; readonly className: string; readonly onEscape: () => void; readonly children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = root.current
    if (element === null) return
    element.scrollIntoView?.({ block: "nearest" })
    if (!element.contains(document.activeElement)) element.querySelector<HTMLElement>("button:not(:disabled), input")?.focus()
  }, [])
  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      className={className}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onEscape()
      }}
    >
      {children}
    </div>
  )
}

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

function AccountButtons({ seen, taken, onChoose }: { readonly seen: Seen; readonly taken: readonly AccountChoice[]; readonly onChoose: (choice: AccountChoice) => void }) {
  return (
    <>
      {accountChoices(seen.entries).filter((choice) => !taken.some((one) => sameChoice(one, choice))).map((choice) => {
        return (
          <button key={accountCardWords(choice, choice.program)} type="button" aria-label={accountCardWords(choice, seen.named(choice.program))} className={pressedClass(false)} onClick={() => onChoose(choice)}>
            <ProgramMark kind={kindIn(seen.entries, choice.program)} size={12} />
            {seen.named(choice.program)}
            <span className="text-muted">{credentialWords(choice.credential)}</span>
          </button>
        )
      })}
    </>
  )
}

function AccountPanel({ label, seen, taken, onChoose, onCancel, onEscape }: { readonly label: string; readonly seen: Seen; readonly taken: readonly AccountChoice[]; readonly onChoose: (choice: AccountChoice) => void; readonly onCancel: () => void; readonly onEscape: () => void }) {
  return (
    <Asked label={label} className={cx(PANEL, "flex-row flex-wrap items-center")} onEscape={onEscape}>
      <AccountButtons seen={seen} taken={taken} onChoose={onChoose} />
      <Cancel onCancel={onCancel} />
    </Asked>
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

function ServedPanel({ card, seen, picker, onServe, onDone, onEscape }: { readonly card: ShownAccount; readonly seen: Seen; readonly picker: PickerHost; readonly onServe: (serves: readonly ModelTarget[]) => void; readonly onDone: () => void; readonly onEscape: () => void }) {
  const [picking, setPicking] = useState(false)
  const options = servedOptions(card, seen.entries)
  const serves = (target: ModelTarget): boolean => card.serves.some((one) => sameTarget(one, target))
  const toggled = (target: ModelTarget): readonly ModelTarget[] => options.map((one) => one.target).filter((one) => serves(one) !== sameTarget(one, target))
  const missing = missingWords(
    seen.entries.find((one) => one.name === card.program),
    card.program,
  )
  const words = accountCardWords(card, seen.named(card.program))
  const chooser = (
    <ModelPicker
      title={`A model ${words} serves`}
      from={fromPress(
        <PickerPress kind="quiet" icon="plus">
          Choose a model…
        </PickerPress>,
      )}
      open={picking}
      onOpenChange={setPicking}
      seen={seen}
      picker={picker}
      onModel={null}
      onPicked={(picked) => {
        if (picked.model !== null && !serves(targetOf(picked.model))) onServe([...card.serves, { kind: "model", model: picked.model }])
      }}
    />
  )
  return (
    <Asked label={`Models ${words} serves`} className={PANEL} onEscape={onEscape}>
      <div className="flex flex-wrap items-center gap-1">
        {options.map((one) => (
          <Toggle key={modelOfTarget(one.target) ?? "default"} label={one.name} tag={one.tag} on={serves(one.target)} disabled={serves(one.target) && card.serves.length === 1} onPress={() => onServe(toggled(one.target))} />
        ))}
      </div>
      {missing === null ? null : (
        <div className="relative flex flex-wrap items-center gap-2">
          <span className="text-meta text-muted">{missing}</span>
          {chooser}
        </div>
      )}
      <div>
        <Press kind="ghost" icon="check" onClick={onDone}>
          Done
        </Press>
      </div>
    </Asked>
  )
}

type Panel =
  | { readonly kind: "connect"; readonly from: CardId }
  | { readonly kind: "pair"; readonly from: CardId; readonly to: CardId }
  | { readonly kind: "served"; readonly card: CardId }
  | { readonly kind: "account"; readonly card: CardId | null; readonly chain: string }
  | { readonly kind: "model"; readonly card: CardId | null }
  | { readonly kind: "start"; readonly leaving: CardId }
  | { readonly kind: "rename" }
  | { readonly kind: "applies" }
  | { readonly kind: "remove" }

type Drawn = {
  readonly wordsOf: (id: CardId) => string
  readonly offered: (from: CardId) => readonly Condition[]
  readonly onEscape: () => void
}

function ConnectPanel({ chain, from, drawn, onJoin, onCancel }: { readonly chain: ShownItem; readonly from: CardId; readonly drawn: Drawn; readonly onJoin: (to: CardId) => void; readonly onCancel: () => void }) {
  const offered = idsInOrder(chain).filter((to) => to !== from && !targetsOf(chain, from).includes(to))
  return (
    <Asked label={`Connect ${drawn.wordsOf(from)}`} className={PANEL} onEscape={drawn.onEscape}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-28 flex-none text-meta text-muted">Goes to</span>
        <div role="group" aria-label="Which card it goes to" className="flex flex-wrap items-center gap-1">
          {offered.map((id) => (
            <Press key={id} kind="ghost" icon="down" onClick={() => onJoin(id)}>
              {drawn.wordsOf(id)}
            </Press>
          ))}
          {offered.length === 0 ? <span className="text-meta text-muted">It already goes to every other card here.</span> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Cancel onCancel={onCancel} />
      </div>
    </Asked>
  )
}

const isLimit = (on: Condition): boolean => (LIMIT_KINDS as readonly string[]).includes(on)

const TICK_GROUPS: readonly { readonly label: string; readonly takes: (on: Condition) => boolean }[] = [
  { label: "Limits", takes: isLimit },
  { label: "Errors", takes: (on) => on !== "warned" && !isLimit(on) },
  { label: "Nearly at a limit", takes: (on) => on === "warned" },
]

function PairPanel({ map, pair, drawn, onTicks, onWrite, onDone }: { readonly map: ShownItem; readonly pair: Pair; readonly drawn: Drawn; readonly onTicks: (next: ShownItem) => void; readonly onWrite: (next: ShownItem) => void; readonly onDone: () => void }) {
  const { from, to } = pair
  const earlier = pairMoved(map, from, to, -1)
  const later = pairMoved(map, from, to, 1)
  const offered = map.kind === "accounts" ? drawn.offered(from) : []
  const ticks = ticksOf(map, from, to, offered)
  const toggled = (on: Condition): readonly Condition[] => (ticks.includes(on) ? ticks.filter((one) => one !== on) : [...ticks, on])
  return (
    <Asked label={`The line from ${drawn.wordsOf(from)} to ${drawn.wordsOf(to)}`} className={PANEL} onEscape={drawn.onEscape}>
      {TICK_GROUPS.filter((group) => offered.some(group.takes)).map((group, at) => {
        const choices = offered.filter(group.takes)
        return (
          <div key={group.label} className="flex flex-wrap items-center gap-1">
            <span className="w-28 flex-none text-meta text-muted">{at === 0 ? "When" : ""}</span>
            <div role="group" aria-label={group.label} className="flex flex-wrap items-center gap-1">
              {choices.map((on) => (
                <Toggle key={on} label={CONDITION_WORDS[on]} tag={null} on={ticks.includes(on)} disabled={false} onPress={() => onTicks(withTicks(map, from, to, toggled(on), offered))} />
              ))}
            </div>
          </div>
        )
      })}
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
        <Press kind="ghost" icon="trash" onClick={() => onWrite(removePair(map, from, to))}>
          Remove this line
        </Press>
        <Press kind="ghost" icon="check" onClick={onDone}>
          Done
        </Press>
      </div>
    </Asked>
  )
}

function StartInstead({ chain, leaving, drawn, onChoose, onCancel }: { readonly chain: ShownItem; readonly leaving: CardId; readonly drawn: Drawn; readonly onChoose: (start: CardId) => void; readonly onCancel: () => void }) {
  return (
    <Asked label="Which card starts instead" className="flex flex-wrap items-center gap-1 pt-1 text-meta text-muted" onEscape={drawn.onEscape}>
      <span className="pr-1">Which card starts instead?</span>
      {idsInOrder(chain)
        .filter((id) => id !== leaving)
        .map((id) => (
          <Press key={id} kind="quiet" icon="play" onClick={() => onChoose(id)}>
            {drawn.wordsOf(id)}
          </Press>
        ))}
      <Cancel onCancel={onCancel} />
    </Asked>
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

export const mapRolesOf = (roles: readonly RoleInfo[]): readonly Choice<RoleId>[] => roles.map((role) => ({ value: role.id, label: role.name }))

const GONE_GARDEN = "a garden no longer here"

const namerOf = (offers: MapOffers): AppliesNamer => ({
  role: (role) => offers.roles.find((one) => one.value === role)?.label ?? roleNameOf(role),
  garden: (garden) => offers.gardens.find((one) => one.value === garden)?.label ?? GONE_GARDEN,
})

const namedIn = (applies: Exclude<MapApplies, { readonly kind: "everything" }>, offers: MapOffers): readonly string[] => {
  const named = namerOf(offers)
  return applies.kind === "roles" ? applies.roles.map(named.role) : applies.gardens.map(named.garden)
}

const NONE_YET: Readonly<Record<"roles" | "gardens", string>> = { roles: "Applies to no role yet", gardens: "Applies to no garden yet" }

const appliedWords = (applies: MapApplies, offers: MapOffers): string => {
  if (applies.kind === "everything") return "Applies to everything"
  const named = namedIn(applies, offers)
  return named.length === 0 ? NONE_YET[applies.kind] : `Applies to ${named.join(", ")}`
}

function AppliesPicker({ label, applies, offers, onChange }: { readonly label: string; readonly applies: MapApplies; readonly offers: MapOffers; readonly onChange: (applies: MapApplies) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-start gap-1 pt-1">
      <span className="flex min-h-7 w-28 flex-none items-center text-meta text-muted">Applies to</span>
      <span className="flex min-w-[min(100%,16rem)] flex-1 flex-wrap items-center gap-1">
      <Segmented label={`What ${label.toLowerCase()}`} value={applies.kind} options={APPLIES_KINDS} onChange={(kind) => onChange(appliesOfKind(kind))} />
      {applies.kind === "roles"
        ? offers.roles.map((role) => <Toggle key={role.value} label={role.label} tag={null} on={applies.roles.includes(role.value)} disabled={false} onPress={() => onChange({ kind: "roles", roles: toggledIn(applies.roles, role.value) })} />)
        : null}
      {applies.kind === "gardens"
        ? offers.gardens.map((garden) => <Toggle key={garden.value} label={garden.label} tag={null} on={applies.gardens.includes(garden.value)} disabled={false} onPress={() => onChange({ kind: "gardens", gardens: toggledIn(applies.gardens, garden.value) })} />)
        : null}
      </span>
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

export type Before = { readonly kind: "live" } | { readonly kind: "held"; readonly map: ShownItem | null }

type MapRowData = { readonly map: ShownItem; readonly at: number | null; readonly keptAbove: Mark | null; readonly inexact: string | null; readonly apart: number; readonly clash: string | null; readonly before: Before }

type RowProps = { readonly row: MapRowData; readonly shared: boolean; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly seen: Seen; readonly save: (at: number, next: ShownItem | null) => Promise<Notice | null> }

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

const cardMenu = (move: (() => void) | null, own: readonly MenuEntry[], lines: readonly MenuEntry[], connect: () => void, start: (() => void) | null, remove: () => void): readonly MenuEntry[] => [
  ...own,
  ...lines,
  { kind: "glyph", label: "Connect…", icon: "right", onSelect: connect },
  ...(move === null ? [] : [{ kind: "glyph", label: "Move…", icon: "grip", onSelect: move } as const]),
  ...(start === null ? [] : [{ kind: "glyph", label: "Start here", icon: "play", onSelect: start } as const]),
  { kind: "danger", label: "Remove", icon: "trash", onSelect: remove },
]

const ADD_CARD_WORDS: Readonly<Record<Kind, string>> = { accounts: "Add an account", models: "Add a model" }

function ServedFor({ map, id, seen, picker, onDone, onWrite, onEscape }: { readonly map: ShownAccounts; readonly id: CardId; readonly seen: Seen; readonly picker: PickerHost; readonly onDone: () => void; readonly onWrite: (next: ShownAccounts) => void; readonly onEscape: () => void }) {
  const card = map.cards.find((one) => one.id === id)
  if (card === undefined) return null
  return <ServedPanel card={card} seen={seen} picker={picker} onDone={onDone} onEscape={onEscape} onServe={(serves) => onWrite(changeAccount(map, card.id, (one) => ({ ...one, serves })))} />
}

type Chain = { readonly key: string; readonly label: string | null; readonly entries: readonly PickEntry[]; readonly there: There }

const EVERY_CARD: There = () => true

const chainsOf = (map: ShownItem, seen: Seen): readonly Chain[] => {
  if (map.kind === "models") return [{ key: "", label: null, entries: seen.entries, there: EVERY_CARD }]
  const machines = seen.machines.flatMap((machine) => {
    const picks = seen.held.get(machine.value)
    const entries = picks?.kind === "read" ? picks.pickable.entries : []
    const there: There = (card) => seen.machineOf(card) === machine.value
    return map.cards.some(there) || entries.some((entry) => entry.on) ? [{ key: machine.value, label: machine.label, entries, there }] : []
  })
  const nowhere: There = (card) => seen.machineOf(card) === null
  return map.cards.some(nowhere) ? [...machines, { key: "", label: null, entries: [], there: nowhere }] : machines
}

const chainOf = (map: ShownItem, chain: Chain): ShownItem => (map.kind === "accounts" ? chainOn(map, chain.there) : map)

const atMap = (panel: Panel): boolean => panel.kind === "rename" || panel.kind === "applies" || panel.kind === "remove" || (panel.kind === "account" && panel.card === null)

const cardOfPanel = (panel: Panel): CardId | null => {
  if (panel.kind === "connect" || panel.kind === "pair") return panel.from
  if (panel.kind === "start") return panel.leaving
  if (panel.kind === "rename" || panel.kind === "applies" || panel.kind === "remove") return null
  return panel.card
}

const KIND_NAMES: Readonly<Record<Kind, string>> = { accounts: "accounts", models: "models" }

export const headingOf = (map: ShownItem, offers: MapOffers): string => {
  const kind = KIND_NAMES[map.kind]
  if (map.applies.kind === "everything") return `${capital(kind)} for everything`
  const named = namedIn(map.applies, offers)
  if (named.length === 0) return `${capital(kind)} for no ${map.applies.kind === "roles" ? "role" : "garden"} yet`
  return named.length === 1 ? `${named[0]}'s ${kind}` : `${capital(kind)} for ${named.join(", ")}`
}

const faceOf = (map: ShownItem, id: CardId): string | null => {
  if (map.kind === "accounts") {
    const card = map.cards.find((one) => one.id === id)
    return card === undefined ? null : `${card.program} ${credentialWords(card.credential)}`
  }
  const card = map.cards.find((one) => one.id === id)
  return card === undefined ? null : `${modelOfTarget(card.target) ?? ""} ${card.effort ?? ""}`
}

const hasFace = (map: ShownItem, face: string | null): boolean => map.cards.some((one) => faceOf(map, one.id) === face)

const proposedCard = (before: Before, map: ShownItem, id: CardId): boolean => before.kind === "held" && (before.map === null || !hasFace(before.map, faceOf(map, id)))

const proposedLine = (before: Before, map: ShownItem, from: CardId, to: CardId, words: (map: ShownItem, from: CardId, to: CardId) => string): boolean => {
  if (before.kind === "live") return false
  const was = before.map
  if (was === null) return true
  const face = [faceOf(map, from), faceOf(map, to), words(map, from, to)]
  return !pairsOf(was).some((pair) => sameJson([faceOf(was, pair.from), faceOf(was, pair.to), words(was, pair.from, pair.to)], face))
}

const FREE_EVERY = "Each account comes back when it is free again"

const freeWords = (restoring: readonly string[], chained: number): string | null => {
  if (restoring.length === 0) return null
  if (restoring.length === chained) return FREE_EVERY
  return restoring.length === 1 ? `${restoring[0]} comes back when it is free again` : `${restoring.join(", ")} come back when they are free again`
}

function RemoveAsked({ name, onRemove, onKeep, onEscape }: { readonly name: LadderName; readonly onRemove: () => void; readonly onKeep: () => void; readonly onEscape: () => void }) {
  return (
    <Asked label={`Remove ${name}?`} className="flex flex-wrap items-center gap-1" onEscape={onEscape}>
      <Press kind="danger" icon="trash" onClick={onRemove}>
        Remove this map
      </Press>
      <Press kind="ghost" icon="x" onClick={onKeep}>
        Keep it
      </Press>
    </Asked>
  )
}

const lowered = (words: string): string => `${words.charAt(0).toLowerCase()}${words.slice(1)}`

function MapRow({ row, shared, offers, picker, measure, seen, save }: RowProps) {
  const { map, at, before } = row
  const view = useContext(FallbackView)
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const root = useRef<HTMLLIElement>(null)
  const heading = useId()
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
  const models = seen.modelsFor(map.applies)
  const cardWords = new Map<CardId, string>(map.kind === "accounts" ? map.cards.map((card) => [card.id, accountCardWords(card, seen.named(card.program))]) : map.cards.map((card) => [card.id, modelCardWords(card, entries)]))
  const words = (id: CardId): string => cardWords.get(id) ?? id
  const offered = (from: CardId): readonly Condition[] => {
    if (map.kind === "models") return ["security-blocker"]
    const card = map.cards.find((one) => one.id === from)
    return card === undefined ? [] : accountConditions(kindIn(entries, card.program))
  }
  const chains = chainsOf(map, seen)
  const drawnChains = chains.filter((chain) => chainOf(map, chain).cards.length > 0)
  const chainOfCard = (id: CardId): Chain | null => {
    if (map.kind === "models") return chains[0] ?? null
    const card = map.cards.find((one) => one.id === id)
    return card === undefined ? null : (chains.find((chain) => chain.there(card)) ?? null)
  }
  const panelOn = (one: Panel): string => {
    if (one.kind === "account") return one.chain
    const card = cardOfPanel(one)
    return card === null ? "" : (chainOfCard(card)?.key ?? "")
  }
  const back = (one: Panel): void => {
    const card = cardOfPanel(one)
    const selector = card !== null ? `[data-card-at="${CSS.escape(card)}"] [aria-describedby], [data-card-row="${CSS.escape(card)}"] [aria-describedby]` : one.kind === "account" ? "[data-map-add] button" : "[data-map-menu] button"
    setPanel(null)
    root.current?.querySelector<HTMLElement>(selector)?.focus()
  }
  const drawn: Drawn = { wordsOf: words, offered, onEscape: () => (panel === null ? undefined : back(panel)) }
  const join = (from: CardId, to: CardId): void => {
    if (targetsOf(map, from).includes(to)) return setPanel({ kind: "pair", from, to })
    if (map.kind === "models") return void written(addLine(map, { from, on: "security-blocker", to }))
    const conditions = offered(from)
    void written(withTicks(map, from, to, wholeOf(conditions), conditions))
  }
  const connect = (from: CardId, to: CardId | null): void => (to === null ? setPanel({ kind: "connect", from }) : join(from, to))
  const removing = (id: CardId) => (): void => {
    const chain = chainOfCard(id)
    const sub = chain === null ? map : chainOf(map, chain)
    if (sub.start === id && sub.cards.length > 1) return setPanel({ kind: "start", leaving: id })
    void written(removeCard(map, id, map.cards.find((one) => one.id !== id)?.id ?? null))
  }
  const starting = (id: CardId): (() => void) | null => {
    const chain = chainOfCard(id)
    if (chain === null || chainOf(map, chain).start === id) return null
    return () => void written(map.kind === "accounts" ? startHere(map, id, chain.there) : { ...map, start: id })
  }
  const lineWords = (one: ShownItem, from: CardId, to: CardId): string => pairWords(one, from, to, offered(from))
  const reasonsOf = (chain: ShownItem, id: CardId): readonly Reason[] => {
    const said = pairsOf(chain)
      .filter((pair) => pair.to === id)
      .map((pair) => ({ words: lowered(lineWords(map, pair.from, id)), proposed: proposedLine(before, map, pair.from, id, lineWords) }))
    return said.flatMap((one, at) => (said.findIndex((other) => other.words === one.words) === at ? [{ words: one.words, proposed: said.every((other) => other.words !== one.words || other.proposed) }] : []))
  }
  const linesFrom = (chain: ShownItem, id: CardId): readonly MenuEntry[] => targetsOf(chain, id).map((to) => ({ kind: "glyph", label: `Line to ${words(to)}…`, icon: "pencil", onSelect: () => setPanel({ kind: "pair", from: id, to }) }))
  const accountCards = (accounts: ShownAccounts, chain: ShownAccounts, lift: number): readonly CanvasCard[] =>
    idsInOrder(chain).flatMap((id) => {
      const card = chain.cards.find((one) => one.id === id)
      if (card === undefined) return []
      const menu = (move: (() => void) | null): readonly MenuEntry[] =>
        cardMenu(
          move,
          [
            { kind: "glyph", label: "Change account…", icon: "pencil", onSelect: () => setPanel({ kind: "account", card: id, chain: chainOfCard(id)?.key ?? "" }) },
            { kind: "glyph", label: "Models served…", icon: "check", onSelect: () => setPanel({ kind: "served", card: id }) },
            { kind: "marked", label: "Restore here", mark: <Icon name="up" size={13} />, chosen: card.restore, onSelect: () => void written(changeAccount(accounts, id, (one) => ({ ...one, restore: !one.restore }))) },
          ],
          linesFrom(chain, id),
          () => connect(id, null),
          starting(id),
          removing(id),
        )
      const proposed = proposedCard(before, map, id)
      return [{ id, at: { x: card.at.x, y: card.at.y - lift }, words: words(id), face: <AccountFace card={card} seen={seen} models={models} reasons={reasonsOf(chain, id)} proposed={proposed} />, menu: editable ? menu : null, restore: restoreOf(chain, id), proposed }]
    })
  const modelCards = (chain: ShownModels): readonly CanvasCard[] =>
    idsInOrder(chain).flatMap((id) => {
      const card = chain.cards.find((one) => one.id === id)
      if (card === undefined) return []
      const menu = (move: (() => void) | null): readonly MenuEntry[] => cardMenu(move, [{ kind: "glyph", label: "Change…", icon: "pencil", onSelect: () => setPanel({ kind: "model", card: id }) }], linesFrom(chain, id), () => connect(id, null), starting(id), removing(id))
      const proposed = proposedCard(before, map, id)
      return [{ id, at: card.at, words: words(id), face: <ModelFace card={card} seen={seen} reasons={reasonsOf(chain, id)} proposed={proposed} />, menu: editable ? menu : null, restore: [], proposed }]
    })
  const linesOf = (chain: ShownItem): readonly CanvasLine[] =>
    pairsOf(chain).map(({ from, to }) => {
      const said = lineWords(map, from, to)
      return { from, to, press: `${said}, from ${words(from)} to ${words(to)}`, sentence: `${said} goes to ${words(to)}`, open: editable ? () => setPanel({ kind: "pair", from, to }) : null, proposed: proposedLine(before, map, from, to, lineWords) }
    })
  const liftOf = (chain: ShownItem): number => (map.kind === "accounts" && chain.cards.length > 0 ? Math.min(...chain.cards.map((one) => one.at.y)) : 0)
  const drawingOf = (chain: ShownItem, lift: number): Drawing => ({ name: map.name, start: chain.start, cards: map.kind === "accounts" && chain.kind === "accounts" ? accountCards(map, chain, lift) : modelCards(chain as ShownModels), lines: linesOf(chain) })
  const tidied = (): ShownItem =>
    chains.reduce<ShownItem>((next, chain) => {
      const laid = tidy(chainOf(next, chain))
      return laid.cards.reduce<ShownItem>((placed, card) => placeCard(placed, card.id, card.at), next)
    }, map)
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
  const accountPicked = (card: CardId | null, choice: AccountChoice, there: There): void => {
    if (map.kind !== "accounts") return
    void written(card === null ? addAccount(map, choice.program, choice.credential, everyModel(choice.program, entries), there) : changeAccount(map, card, (one) => ({ ...one, program: choice.program, credential: choice.credential, serves: one.program === choice.program ? one.serves : [{ kind: "default" }] })))
  }
  const pickedPanel = panel?.kind === "model" ? panel : null
  const changing = pickedPanel?.card ?? null
  const modelAsked = (card: CardId | null): string => (card === null ? `New model on ${map.name}` : `Change ${words(card)}`)
  const adding = pickedPanel !== null && pickedPanel.card === null
  const changer =
    changing === null ? null : (
      <ModelPicker title={modelAsked(changing)} from={fromOpener} open onOpenChange={(open) => (open ? undefined : setPanel(null))} seen={seen} picker={picker} onModel={(picked) => modelAlone(changing, picked)} onPicked={(picked) => modelPicked(changing, targetOf(picked.model), () => picked.effort, written)} />
    )
  const adder = !adding ? null : <ModelPicker title={modelAsked(null)} from={fromOpener} open onOpenChange={(open) => (open ? undefined : setPanel(null))} seen={seen} picker={picker} onModel={null} onPicked={(picked) => modelPicked(null, targetOf(picked.model), () => picked.effort, written)} />
  const panelIn = (chain: Chain): ReactNode => {
    if (panel === null || atMap(panel) || panelOn(panel) !== chain.key) return null
    const sub = chainOf(map, chain)
    if (panel.kind === "connect") return <ConnectPanel chain={sub} from={panel.from} drawn={drawn} onJoin={(to) => join(panel.from, to)} onCancel={() => setPanel(null)} />
    if (panel.kind === "pair") {
      if (!targetsOf(map, panel.from).includes(panel.to)) return null
      return <PairPanel map={map} pair={panel} drawn={drawn} onDone={() => setPanel(null)} onWrite={(next) => void written(next)} onTicks={(next) => void (targetsOf(next, panel.from).includes(panel.to) ? saved(next) : written(next))} />
    }
    if (panel.kind === "start")
      return <StartInstead chain={sub} leaving={panel.leaving} drawn={drawn} onCancel={() => setPanel(null)} onChoose={(start) => void written(removeCard(map.kind === "accounts" ? startHere(map, start, chain.there) : map, panel.leaving, start))} />
    if (panel.kind === "account" && panel.card !== null && map.kind === "accounts") {
      const card = panel.card
      return <AccountPanel label={`Which account ${words(card)} becomes`} seen={{ ...seen, entries: chain.entries }} taken={map.cards} onEscape={drawn.onEscape} onCancel={() => setPanel(null)} onChoose={(choice) => accountPicked(card, choice, chain.there)} />
    }
    if (panel.kind === "served" && map.kind === "accounts") return <ServedFor map={map} id={panel.card} seen={seen} picker={picker} onDone={() => setPanel(null)} onEscape={drawn.onEscape} onWrite={(next) => void written(next)} />
    return null
  }
  const mapPanel = (): ReactNode => {
    if (panel === null || !atMap(panel)) return null
    if (panel.kind === "rename")
      return (
        <Asked label={`Rename ${map.name}`} className={cx(PANEL, "flex-row flex-wrap items-center")} onEscape={drawn.onEscape}>
          <NameField value={map.name} onCommit={(name) => void written({ ...map, name })} onRefused={setNotice} />
          <Cancel onCancel={() => setPanel(null)} />
        </Asked>
      )
    if (panel.kind === "applies")
      return (
        <Asked label={`Change where ${map.name} applies`} className={PANEL} onEscape={drawn.onEscape}>
          <AppliesPicker label={`Where ${map.name} applies`} applies={map.applies} offers={offers} onChange={(applies) => void saved({ ...map, applies })} />
          <div>
            <Press kind="ghost" icon="check" onClick={() => setPanel(null)}>
              Done
            </Press>
          </div>
        </Asked>
      )
    if (panel.kind === "remove") return <RemoveAsked name={map.name} onRemove={() => void written(null)} onKeep={() => back(panel)} onEscape={drawn.onEscape} />
    if (map.kind !== "accounts") return null
    const offering = chains.filter((chain) => chain.label !== null && chain.entries.some((entry) => entry.on))
    return (
      <Asked label={`Which account ${map.name} adds`} className={PANEL} onEscape={drawn.onEscape}>
        {offering.map((chain) => (
          <div key={chain.key} role="group" aria-label={`On ${chain.label}`} className="flex flex-wrap items-center gap-1">
            {offering.length > 1 ? <span className="w-28 flex-none text-meta text-muted">{chain.label}</span> : null}
            <AccountButtons seen={{ ...seen, entries: chain.entries }} taken={map.cards} onChoose={(choice) => accountPicked(null, choice, chain.there)} />
          </div>
        ))}
        <div>
          <Cancel onCancel={() => setPanel(null)} />
        </div>
      </Asked>
    )
  }
  const addPress = (): ReactNode => {
    if (!editable) return null
    if (map.kind === "accounts" && !chains.some((chain) => chain.label !== null && chain.entries.some((entry) => entry.on))) return null
    return (
      <span data-map-add="" className="flex">
        <GlyphPress glyph="plus" words={ADD_CARD_WORDS[map.kind]} keys={null} look="action" current={false} disabled={false} onPress={() => setPanel(map.kind === "models" ? { kind: "model", card: null } : { kind: "account", card: null, chain: "" })} />
      </span>
    )
  }
  const tidyMap = (): void => {
    setExpanded(true)
    void written(tidied())
  }
  const mapMenu: readonly MenuEntry[] = [
    { kind: "glyph", label: "Rename…", icon: "pencil", onSelect: () => setPanel({ kind: "rename" }) },
    { kind: "glyph", label: "Applies to…", icon: "users", onSelect: () => setPanel({ kind: "applies" }) },
    ...(map.cards.length < 2 ? [] : [{ kind: "glyph", label: "Tidy", icon: "shapes", onSelect: tidyMap } as const]),
    { kind: "danger", label: "Remove…", icon: "trash", onSelect: () => (map.cards.length === 0 ? void written(null) : setPanel({ kind: "remove" })) },
  ]
  const viewOf = (drawing: Drawing): MapView => {
    if (view !== "order" || before.kind === "held" || !isSequence(drawing)) return "auto"
    return expanded ? "map" : "order"
  }
  const drawings = drawnChains.map((chain) => {
    const sub = chainOf(map, chain)
    const lift = liftOf(sub)
    const drawing = drawingOf(sub, lift)
    return { chain, lift, drawing, mode: viewOf(drawing) }
  })
  const canOrder = drawings.some(({ mode }) => mode !== "auto")
  const chained = drawings.flatMap(({ drawing }) => drawing.cards.length > 1 ? drawing.cards.map((card) => ({ card: card.id, restores: card.restore.length > 0 })) : [])
  const free = map.kind === "accounts" ? freeWords(chained.filter((one) => one.restores).map((one) => words(one.card)), chained.length) : null
  return (
    <li ref={root} data-fallback-map={map.name} data-kind={map.kind} aria-labelledby={heading} className="flex min-w-0 flex-col gap-3 border-b border-line py-4 row-inset">
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 flex-[1_1_9rem]">
          <Eyebrow level="h4" id={heading} name={shared ? `${headingOf(map, offers)} · ${map.name}` : headingOf(map, offers)} note={null} press={null} />
        </div>
        <SourceChip mark={row.keptAbove} />
        <div className="ml-auto flex items-center gap-1">
          {canOrder && editable ? (
            <button type="button" className={pressClass("quiet")} aria-label={`Show ${expanded ? "order" : "map"} for ${map.name}`} onClick={() => setExpanded(!expanded)}>
              <Icon name={expanded ? "list" : "shapes"} size={14} />
              {expanded ? "Order" : "Map"}
            </button>
          ) : null}
          {addPress()}
          {editable ? (
            <span data-map-menu="" className="flex">
              <MenuButton items={mapMenu} label={`Change ${map.name}`} width={220} disabled={false} />
            </span>
          ) : null}
        </div>
      </div>
      {changer}
      {adder}
      {mapPanel()}
      {map.start === null && map.cards.length > 0 ? <p className="m-0 text-meta text-red">No card starts this map</p> : null}
      {row.clash === null ? null : <Note notice={{ tone: "error", words: row.clash }} />}
      {row.inexact === null ? null : <Note notice={{ tone: "info", words: `Read from the old fallback list ${map.name}: ${row.inexact}. Check it.` }} />}
      {row.apart === 0 ? null : <Note notice={{ tone: "info", words: apartWords(map.name, row.apart) }} />}
      {drawings.map(({ chain, drawing, lift, mode }) => {
        const acts: DrawActs = editable ? { place: (id, place) => void written(placeCard(map, id, { x: place.x, y: place.y + lift })), connect: (from, to) => connect(from, to) } : null
        return (
          <section key={chain.key} data-chain={chain.key} aria-label={chain.label ?? map.name} className="flex min-w-0 flex-col gap-1.5">
            {chain.label === null || drawnChains.length < 2 ? null : <p className="m-0 text-meta font-medium text-muted">{machineHeadingOf(chain.label)}</p>}
            <MapDrawing drawing={drawing} view={mode} acts={acts} measure={measure} />
            {panelIn(chain)}
          </section>
        )
      })}
      {free === null ? null : (
        <p data-free-again="" className="m-0 flex items-center gap-1 text-meta text-muted">
          <Icon name="undo" size={12} />
          {free}
        </p>
      )}
      <Note notice={notice} />
    </li>
  )
}

const apartWords = (name: LadderName, count: number): string =>
  count === 1
    ? `One line of ${name} joins cards on two machines. Routing never follows a line between machines, so it is left out the next time fallbacks are saved.`
    : `${count} lines of ${name} join cards on two machines. Routing never follows a line between machines, so they are left out the next time fallbacks are saved.`

function Unread({ why, onRemove }: { readonly why: string; readonly onRemove: (() => void) | null }) {
  return (
    <li data-fallback-unread="" className="flex min-h-7 items-center gap-3 border-b border-line py-2 row-inset-3 text-meta text-red">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">This fallback map does not read: {why}</span>
      {onRemove === null ? null : <GlyphPress glyph="trash" words="Remove the fallback map that does not read" keys={null} look="row" current={false} disabled={false} onPress={onRemove} />}
    </li>
  )
}

type Start = { readonly kind: "accounts" } | { readonly kind: "models"; readonly target: ModelTarget | null; readonly effort: ShownModel["effort"] }

const firstOf = (kind: Kind): Start => (kind === "accounts" ? { kind } : { kind, target: null, effort: null })

const newMap = (name: LadderName, applies: MapApplies, start: Start): ShownItem | null => {
  const empty = { name, applies, start: null, lines: [] }
  if (start.kind === "accounts") return { ...empty, kind: "accounts", cards: [] }
  return start.target === null ? null : addModel({ ...empty, kind: "models", cards: [] }, start.target, start.effort)
}

const saveWhy = (named: boolean, start: Start): string | null => {
  const started = start.kind === "accounts" || start.target !== null
  if (named && started) return null
  if (started) return "Give it a name."
  return named ? "Choose the model it starts on." : "Give it a name and choose the model it starts on."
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
    const made = newMap(parsed.name, applies, start)
    if (made !== null) void onSave(made).then(setNotice)
  }
  const why = saveWhy(name.trim() !== "", start)
  const said = start.kind === "models" && start.target !== null ? modelCardWords({ target: start.target, effort: start.effort }, seen.entries) : null
  return (
    <div role="group" aria-label={`New ${MAP_KIND_WORDS[kind]} map`} className="flex flex-col gap-2 border-b border-line py-2 row-inset-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-28">Name</span>
        <input type="text" {...TYPED} aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
      {start.kind === "models" ? (
        <div className="relative flex min-h-7 flex-wrap items-center gap-1 text-ui text-ink">
          <span className="w-28 flex-none text-meta text-muted">Starts on</span>
          <ModelPicker
            title={`Where the new ${MAP_KIND_WORDS[kind]} map starts`}
            from={fromPress(
              <PickerPress kind="quiet" icon={said === null ? "plus" : "pencil"}>
                {said ?? "Choose the model it starts on"}
              </PickerPress>,
            )}
            open={picking}
            onOpenChange={setPicking}
            seen={seen}
            picker={picker}
            onModel={null}
            onPicked={(picked) => setStart({ kind: "models", target: targetOf(picked.model), effort: picked.effort })}
          />
        </div>
      ) : null}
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

const beforeOf = (was: readonly ShownItem[] | null, map: ShownItem): Before => (was === null ? { kind: "live" } : { kind: "held", map: was.find((one) => one.kind === map.kind && one.name === map.name) ?? null })

const readRows = (maps: readonly KeptMap[], machineOf: MachineOf, readKept: ReadKept, named: AppliesNamer, was: readonly ShownItem[] | null): { readonly read: readonly Read[]; readonly own: readonly Json[] } => {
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
      rows: decoded.value.maps.map((read) => {
        const map = withinMachines(read, machineOf)
        if (mine) own.push(map)
        return { map, at: mine ? own.length - 1 : null, keptAbove: kept.keptAbove, inexact: decoded.value.inexact, apart: read.lines.length - map.lines.length, clash: null, before: beforeOf(was, map) }
      }),
    }
  })
  return { read: settled(read, named), own }
}

const sourceOf = (row: MapRowData): string | null => row.keptAbove?.words ?? null

const settled = (read: readonly Read[], named: AppliesNamer): readonly Read[] => {
  const earlier: MapRowData[] = []
  return read.map((one) => {
    if (one.kind === "unread") return one
    const rows = one.rows.flatMap((row) => {
      const nearer = earlier.filter((other) => sourceOf(other) !== sourceOf(row)).map((other) => other.map)
      if (row.at === null && repeatsNearer(row.map, nearer)) return []
      const clash = earlier.filter((other) => sourceOf(other) === sourceOf(row)).map((other) => appliesClash([other.map, row.map], named)).find((words) => words !== null) ?? null
      earlier.push(row)
      return [{ ...row, clash: clash === null ? null : capital(clash) }]
    })
    return { ...one, rows }
  })
}

const changedRefusal = (next: readonly Json[], own: readonly Json[], readKept: ReadKept): string | null => {
  const was = new Set(own.map((one) => JSON.stringify(one)))
  const refused = next.filter((one) => !was.has(JSON.stringify(one))).map(readKept).find((one) => one.kind === "refused")
  return refused === undefined || refused.kind !== "refused" ? null : refused.why.replace(/^value: /, "")
}

const refusalIn = (next: readonly Json[], own: readonly Json[], readKept: ReadKept, named: AppliesNamer): string | null => {
  const changed = changedRefusal(next, own, readKept)
  if (changed !== null) return changed
  const maps = mapsIn(next, readKept)
  const twice = duplicateMap([], maps)
  if (twice !== null) return duplicateWords(twice, "another")
  return appliesClash(maps, named)
}

const mapsIn = (items: readonly Json[], readKept: ReadKept): readonly ShownItem[] =>
  items.flatMap((item) => {
    const read = readKept(item)
    return read.kind === "decoded" ? read.value.maps : []
  })

const placeOf = (row: MapRowData): string => (row.at === null ? `above ${sourceOf(row)}` : `here ${row.at}`)

const rowKey = (row: MapRowData): string => `${row.map.kind} ${placeOf(row)} ${row.map.name}`

function Group({ kind, rows, offers, picker, measure, seen, save }: { readonly kind: Kind; readonly rows: readonly MapRowData[]; readonly offers: MapOffers; readonly picker: PickerHost; readonly measure: Measure; readonly seen: Seen; readonly save: RowProps["save"] }) {
  const headings = rows.map((row) => headingOf(row.map, offers))
  return (
    <ul aria-label={MAP_KIND_WORDS[kind]} className="m-0 flex list-none flex-col p-0">
      {rows.map((row, at) => (
        <MapRow key={rowKey(row)} row={row} shared={headings.filter((one) => one === headings[at]).length > 1} offers={offers} picker={picker} measure={measure} seen={seen} save={save} />
      ))}
    </ul>
  )
}

function AddMaps({ offers, picker, seen, everythingTaken, add }: { readonly offers: MapOffers; readonly picker: PickerHost; readonly seen: Seen; readonly everythingTaken: (kind: Kind) => boolean; readonly add: (map: ShownItem) => Promise<Notice | null> }) {
  const [adding, setAdding] = useState<Kind | null>(null)
  const { root, backTo } = useFocusBack()
  const close = (kind: Kind): void => {
    backTo(kind)
    setAdding(null)
  }
  return (
    <div ref={root} data-map-adds="">
      {adding === null ? (
        <div className="flex flex-wrap items-center gap-2 py-4 row-inset">
          {(["accounts", "models"] as const).map((kind) => (
            <Opener key={kind} name={kind}>
              <Press kind="quiet" icon="plus" onClick={() => setAdding(kind)}>
                {ADD_WORDS[kind]}
              </Press>
            </Opener>
          ))}
        </div>
      ) : (
        <NewMap
          kind={adding}
          offers={offers}
          picker={picker}
          seen={seen}
          everythingTaken={everythingTaken(adding)}
          onCancel={() => close(adding)}
          onSave={async (map) => {
            const told = await add(map)
            if (told === null) close(adding)
            return told
          }}
        />
      )}
    </div>
  )
}

const changedRows = (rows: readonly MapRowData[]): readonly MapRowData[] => {
  const changed = rows.filter((row) => row.before.kind === "held" && (row.before.map === null || !sameJson(row.before.map, row.map)))
  return changed.length === 0 ? rows : changed
}

const withItem = (own: readonly Json[], at: number, next: ShownItem | null): readonly Json[] => {
  if (next === null) return own.filter((_, index) => index !== at)
  return own.map((one, index) => (index === at ? next : one))
}

const overlaps = (a: MapApplies, b: MapApplies): boolean => {
  if (a.kind === "roles" && b.kind === "roles") return a.roles.some((role) => b.roles.includes(role))
  if (a.kind === "gardens" && b.kind === "gardens") return a.gardens.some((garden) => b.gardens.includes(garden))
  return a.kind === "everything" && b.kind === "everything"
}

const mapsOf = (read: readonly Read[]): readonly MapRowData[] => read.flatMap((one) => (one.kind === "maps" ? one.rows : []))

export function FallbackMaps({ maps, was, offers, picker, measure, write }: FallbackMapsProps): ReactNode {
  const offered = allPicks(offers.picks)
  const entries = entriesOf(offered)
  const machineOf = machineIn(offers.picks)
  const named = (program: string): string => listedShown(offered, program) ?? (offered.kind === "read" ? program : READING_NAME)
  const readKept = readKeptAs(named)
  const appliesNamer = namerOf(offers)
  const before = was === null ? null : mapsOf(readRows(was, machineOf, readKept, appliesNamer, null).read).map((row) => row.map)
  const { read, own } = readRows(maps, machineOf, readKept, appliesNamer, before)
  const rows = mapsOf(read)
  const accountMaps = rows.flatMap((row) => (row.map.kind === "accounts" ? [row.map] : []))
  const servedBy = (target: ModelTarget): readonly Served[] => {
    const programs = accountMaps.flatMap((map) => map.cards.filter((card) => card.serves.some((one) => sameTarget(one, target))).map((card) => card.program))
    return programs.filter((program, at) => programs.indexOf(program) === at).map((program) => ({ kind: kindIn(entries, program), name: named(program) }))
  }
  const modelMaps = rows.flatMap((row) => (row.map.kind === "models" ? [row.map] : []))
  const modelsFor = (applies: MapApplies): ShownModels | null => modelMaps.find((one) => overlaps(one.applies, applies)) ?? modelMaps.find((one) => one.applies.kind === "everything") ?? null
  const seen: Seen = { entries, named, picks: offered, held: offers.picks, machines: offers.machines, machineOf, servedBy, modelsFor }
  const written = async (next: readonly Json[]): Promise<Notice | null> => {
    const refused = refusalIn(next, own, readKept, appliesNamer)
    if (refused !== null) return { tone: "error", words: capital(refused) }
    return write(next)
  }
  const save = (at: number, next: ShownItem | null): Promise<Notice | null> => written(withItem(own, at, next))
  const removing = (at: number | null): (() => void) | null => (at === null ? null : () => void written(withItem(own, at, null)))
  const add = (map: ShownItem): Promise<Notice | null> => written([...own, map])
  const everything = (kind: Kind): boolean => rows.some((row) => row.map.kind === kind && row.map.applies.kind === "everything")
  const shown = was === null ? rows : changedRows(rows)
  return (
    <div className="contents">
      <ul aria-label="Fallback maps that do not read" className="m-0 list-none p-0">
        {read.map((one, index) => (one.kind === "unread" ? <Unread key={index} why={one.why} onRemove={removing(one.at)} /> : null))}
      </ul>
      {(["accounts", "models"] as const).map((kind) => {
        const ofKind = shown.filter((row) => row.map.kind === kind)
        return ofKind.length === 0 ? null : <Group key={kind} kind={kind} rows={ofKind} offers={offers} picker={picker} measure={measure} seen={seen} save={save} />
      })}
      {was === null ? <AddMaps offers={offers} picker={picker} seen={seen} everythingTaken={everything} add={add} /> : null}
    </div>
  )
}
