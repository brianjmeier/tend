import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { CREDENTIAL_WORDS, credentialWords, OWN_SIGN_IN, OWN_SIGN_IN_WORDS, PROGRAMS_OWN_CHOICE, sameCredential, type Effort, type KeptModels, type LadderName, type ModelId, type ModelOffer, type Pickable, type PickAccount, type Picked, type PickedCredential, type PickEntry, type ProgramName, type RecentModel } from "../../../../packages/protocol/src/index"
import { instantWords, type ViewerClock } from "../transcript/turn-time"
import { cx, Icon } from "./icons"
import { ProgramMark, shownIn } from "./program-mark"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "./use-overlay-focus"
import { UNDERLINE_FOCUS_RING, Press } from "./primitives"
import { useRecentModels } from "./use-recent-models"

export type RouteChoice = { readonly kind: "picked"; readonly picked: Picked } | { readonly kind: "ladder"; readonly ladder: LadderName } | { readonly kind: "garden" }

export type LaddersOffered = "none" | "garden" | "each"

export type Picks = { readonly kind: "reading" } | { readonly kind: "read"; readonly pickable: Pickable } | { readonly kind: "refused"; readonly why: string }

export type PickerOpens = { readonly kind: "route" } | { readonly kind: "effort"; readonly program: ProgramName; readonly model: ModelId; readonly effort: Effort | null }

export const OPENS_ON_ROUTE: PickerOpens = { kind: "route" }

export type Recents = { readonly read: () => Promise<readonly RecentModel[]>; readonly note: (model: RecentModel) => void }

export type PickerHost = { readonly now: number; readonly viewer: ViewerClock; readonly recents: Recents }

export type RoutePickerProps = {
  readonly title: string
  readonly picks: Picks
  readonly chosen: RouteChoice | null
  readonly ladders: LaddersOffered
  readonly opens: PickerOpens
  readonly host: PickerHost
  readonly working: boolean
  readonly onModel: ((picked: Picked) => void) | null
  readonly onChoose: (choice: RouteChoice) => void
  readonly onSettings: () => void
  readonly onClose: () => void
}

export const MODELS_OWN = "the model's own"

const FOLLOW_GARDEN = "Follow the garden's fallbacks"

const GARDENS_LADDER = "The garden's fallbacks"

type Draft = { readonly program: ProgramName | null; readonly credential: PickedCredential; readonly model: ModelId | null }

type RowPress = { readonly kind: "program"; readonly program: ProgramName } | { readonly kind: "account"; readonly credential: PickedCredential } | { readonly kind: "model"; readonly model: ModelOffer | null } | { readonly kind: "effort"; readonly effort: Effort | null } | { readonly kind: "choose"; readonly choice: RouteChoice }

type Row = { readonly key: string; readonly mark: Marked; readonly label: string; readonly sub: string | null; readonly facts: readonly string[]; readonly hover: string | null; readonly chosen: boolean; readonly press: RowPress; readonly under: Group | null }

type Marked = { readonly kind: string } | null

type Group = { readonly label: string; readonly mark: Marked; readonly notes: readonly Note[]; readonly rows: readonly Row[] }

type Note = { readonly words: string; readonly tone: "plain" | "failed" }

export const MODEL_PREVIEW_UNAVAILABLE = "Model preview unavailable"

const effortPreview = (offer: ModelOffer | null): string => {
  if (offer !== null && offer.defaultEffort !== null) return offer.defaultEffort
  return offer !== null && offer.efforts.length === 0 ? "no effort setting" : "effort preview unavailable"
}

const modelWords = (picked: Picked, entries: readonly PickEntry[]): string => {
  const offers = entries.find((entry) => entry.name === picked.program)?.models?.listed?.models ?? []
  const offer = offers.find((one) => (picked.model === null ? one.preferred : one.id === picked.model)) ?? null
  if (picked.model === null && offer === null) return MODEL_PREVIEW_UNAVAILABLE
  return [offer?.name ?? picked.model, picked.effort ?? effortPreview(offer)].join(" · ")
}

export const pickedWords = (picked: Picked, entries: readonly PickEntry[]): string => [shownIn(entries, picked.program), ...(picked.credential.kind === "own" ? [] : [credentialWords(picked.credential)]), modelWords(picked, entries)].join(" · ")

export const routeChoiceWords = (choice: RouteChoice, picks: Picks): string => {
  if (choice.kind === "picked") return pickedWords(choice.picked, picks.kind === "read" ? picks.pickable.entries : [])
  return choice.kind === "garden" ? GARDENS_LADDER : choice.ladder
}

export function ChosenRoute({ kind, words }: { readonly kind: string | null; readonly words: string }) {
  return (
    <>
      <ProgramMark kind={kind} size={14} />
      <span className="min-w-0 whitespace-normal break-words text-left">{words}</span>
    </>
  )
}

export const failedLast = (models: KeptModels): boolean => models.failed !== null && (models.listed === null || models.failed.at >= models.listed.at)

const modelsOf = (entry: PickEntry): readonly ModelOffer[] => entry.models?.listed?.models ?? []

const countWords = (count: number): string => (count === 1 ? "1 model" : `${count} models`)

const programSub = (entry: PickEntry): string => {
  if (entry.models === null) return "not asked yet"
  if (failedLast(entry.models)) return "last ask failed"
  return countWords(modelsOf(entry).length)
}

const programNotes = (entry: PickEntry): readonly Note[] => {
  if (entry.models === null) return [{ words: `${entry.shown} has not been asked for its models yet.`, tone: "plain" }]
  const failed = entry.models.failed
  return failed !== null && failedLast(entry.models) ? [{ words: `${entry.shown}'s last ask for its models failed: ${failed.why}`, tone: "failed" }] : []
}

export const NO_MATCH = "No matching models"

const money = (amount: number): string => (Number.isInteger(amount) ? `$${String(amount)}` : `$${amount.toFixed(2)}`)

const tokens = (count: number): string => count.toLocaleString("en-US")

export const offerFacts = (offer: ModelOffer): readonly string[] => [
  ...(offer.route === null ? [] : [offer.route]),
  ...(offer.price === null ? [] : [`${money(offer.price.input)} in · ${money(offer.price.output)} out / 1M`]),
]

export const offerHover = (offer: ModelOffer): string | null => {
  const said = [
    offer.context === null ? null : `Context ${tokens(offer.context)} tokens`,
    offer.output === null ? null : `Output up to ${tokens(offer.output)} tokens`,
    offer.reasoning === true ? "Reasoning" : null,
    offer.images === true ? "Images" : null,
  ].filter((one) => one !== null)
  return said.length === 0 ? null : said.join(" · ")
}

export const NEXT_TURN = "Model changes apply to the next turn."

const STALE_AFTER_MS = 60 * 60_000

export const listedWords = (models: KeptModels, now: number, viewer: ViewerClock): string | null => {
  if (models.listed === null) return null
  const at = Date.parse(models.listed.at)
  const stale = failedLast(models) || now - at >= STALE_AFTER_MS
  return `Models listed ${instantWords(at, now, viewer)}${stale ? " · may be stale" : ""}`
}

export const recentFirst = (offers: readonly ModelOffer[], program: ProgramName, recent: readonly RecentModel[]): readonly ModelOffer[] => {
  const leading = recent.filter((one) => one.program === program).flatMap((one) => offers.filter((offer) => offer.id === one.model))
  return [...leading, ...offers.filter((offer) => !leading.includes(offer))]
}

type Seen = { readonly now: number; readonly viewer: ViewerClock; readonly working: boolean; readonly recent: readonly RecentModel[] }

const ageNotes = (entry: PickEntry, seen: Seen): readonly Note[] => {
  const words = [entry.models === null ? null : listedWords(entry.models, seen.now, seen.viewer), seen.working ? NEXT_TURN : null].filter((one) => one !== null)
  return words.length === 0 ? [] : [{ words: words.join(" · "), tone: "plain" }]
}

export const modelMatches = (offer: ModelOffer, program: ProgramName, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter((term) => term !== "")
  const haystack = `${offer.name} ${offer.id} ${program}/${offer.id}`.toLocaleLowerCase()
  return terms.every((term) => haystack.includes(term))
}

const pickedOf = (chosen: RouteChoice | null): Picked | null => (chosen !== null && chosen.kind === "picked" ? chosen.picked : null)

const credentialOn = (chosen: RouteChoice | null, program: ProgramName): PickedCredential => {
  const was = pickedOf(chosen)
  return was !== null && was.program === program ? was.credential : OWN_SIGN_IN
}

const startDraft = (picks: Picks, chosen: RouteChoice | null, opens: PickerOpens): Draft => {
  if (opens.kind === "effort") return { program: opens.program, credential: credentialOn(chosen, opens.program), model: opens.model }
  const on = picks.kind === "read" ? picks.pickable.entries.filter((entry) => entry.on) : []
  const was = pickedOf(chosen)
  if (was !== null && on.some((entry) => entry.name === was.program)) return { program: was.program, credential: was.credential, model: was.model }
  return { program: on[0]?.name ?? null, credential: OWN_SIGN_IN, model: null }
}

const accountRow = (credential: PickedCredential, draft: Draft): Row => ({
  key: credential.kind === "own" ? "account-own" : `account-${credential.kind}-${credential.name}`,
  mark: null,
  label: credential.kind === "own" ? OWN_SIGN_IN_WORDS : `${credential.name} · ${CREDENTIAL_WORDS[credential.kind]}`,
  sub: null,
  facts: [],
  hover: null,
  chosen: sameCredential(credential, draft.credential),
  press: { kind: "account", credential },
  under: null,
})

const sameChoice = (one: RouteChoice | null, other: RouteChoice): boolean => JSON.stringify(one) === JSON.stringify(other)

const groupsOf = (pickable: Pickable, draft: Draft, chosen: RouteChoice | null, ladders: LaddersOffered, query: string, seen: Seen): readonly Group[] => {
  const on = pickable.entries.filter((entry) => entry.on)
  const was = pickedOf(chosen)
  const entry = on.find((one) => one.name === draft.program) ?? null
  const model = entry === null ? null : (modelsOf(entry).find((offer) => offer.id === draft.model) ?? null)
  const programs: Group = {
    label: "Programs",
    mark: null,
    notes: on.length === 0 ? [{ words: "No program is on for this machine.", tone: "plain" }] : [],
    rows: on.map((one) => ({ key: `program-${one.name}`, mark: { kind: one.kind }, label: one.shown, sub: programSub(one), facts: [], hover: null, chosen: was !== null && was.program === one.name, press: { kind: "program", program: one.name }, under: null })),
  }
  const matching = (shown: PickEntry): readonly ModelOffer[] => recentFirst(modelsOf(shown), shown.name, seen.recent).filter((offer) => modelMatches(offer, shown.name, query))
  const efforts: Group | null =
    model === null || model.efforts.length === 0
      ? null
      : {
          label: `Effort of ${model.name}`,
          mark: null,
          notes: [],
          rows: [null, ...model.efforts].map((effort): Row => ({
            key: `effort-${effort ?? "own"}`,
            mark: null,
            label: effort ?? MODELS_OWN,
            sub: null,
            facts: [],
            hover: null,
            chosen: was !== null && was.program === draft.program && was.model === model.id && was.effort === effort,
            press: { kind: "effort", effort },
            under: null,
          })),
        }
  const modelRows = (shown: PickEntry): readonly Row[] => [
    { key: "model-own", mark: null, label: PROGRAMS_OWN_CHOICE, sub: null, facts: [], hover: null, chosen: was !== null && was.program === shown.name && was.model === null, press: { kind: "model", model: null }, under: null },
    ...matching(shown).map((offer): Row => ({ key: `model-${offer.id}`, mark: null, label: offer.name, sub: null, facts: offerFacts(offer), hover: offerHover(offer), chosen: was !== null && was.program === shown.name && was.model === offer.id, press: { kind: "model", model: offer }, under: offer === model ? efforts : null })),
  ]
  const unmatched = (shown: PickEntry): readonly Note[] => (query.trim() !== "" && matching(shown).length === 0 ? [{ words: NO_MATCH, tone: "plain" }] : [])
  const accounts: readonly Group[] = entry === null || entry.accounts.length === 0 ? [] : [{ label: `Accounts of ${entry.shown}`, mark: { kind: entry.kind }, notes: [], rows: [OWN_SIGN_IN, ...entry.accounts].map((credential) => accountRow(credential, draft)) }]
  const models: readonly Group[] = entry === null ? [] : [{ label: `Models of ${entry.shown}`, mark: { kind: entry.kind }, notes: [...ageNotes(entry, seen), ...programNotes(entry), ...unmatched(entry)], rows: modelRows(entry) }]
  const choose = (key: string, label: string, choice: RouteChoice): Row => ({ key, mark: null, label, sub: null, facts: [], hover: null, chosen: sameChoice(chosen, choice), press: { kind: "choose", choice }, under: null })
  const ladderRows: readonly Row[] =
    ladders === "each"
      ? [choose("garden", FOLLOW_GARDEN, { kind: "garden" }), ...pickable.ladders.map((ladder) => choose(`ladder-${ladder}`, ladder, { kind: "ladder", ladder }))]
      : ladders === "garden" && pickable.ladders.length > 0
        ? [choose("garden", GARDENS_LADDER, { kind: "garden" })]
        : []
  const laddersGroup: readonly Group[] = ladderRows.length === 0 ? [] : [{ label: "Fallbacks", mark: null, notes: [], rows: ladderRows }]
  return [...laddersGroup, programs, ...accounts, ...models]
}

const rowsIn = (rows: readonly Row[]): readonly Row[] => rows.flatMap((row) => [row, ...(row.under === null ? [] : rowsIn(row.under.rows))])

const described = (row: Row): Readonly<Record<string, string>> => {
  const told = [...row.facts, ...(row.hover === null ? [] : [row.hover])]
  if (told.length === 0) return {}
  return { "aria-label": row.label, "aria-description": told.join(" · "), ...(row.hover === null ? {} : { title: row.hover }) }
}

function MarkOf({ marked, size }: { readonly marked: Marked; readonly size: number }) {
  return marked === null ? null : <ProgramMark kind={marked.kind} size={size} />
}

function NoteLine({ note }: { readonly note: Note }) {
  return <p className={cx("m-0 px-3 py-1 text-meta", note.tone === "failed" ? "text-red" : "text-muted")}>{note.words}</p>
}

const opensMore = (row: Row): boolean => row.press.kind === "program" || (row.press.kind === "model" && row.press.model !== null && row.press.model.efforts.length > 0)

function GroupRows({ group, under, optionId, onPress }: { readonly group: Group; readonly under: Row | null; readonly optionId: (row: Row) => string; readonly onPress: (row: Row) => void }) {
  return (
    <div role="group" aria-label={group.label}>
      <div aria-hidden="true" className="flex items-start gap-[6px] px-3 pb-1 pt-[6px] text-eyebrow uppercase text-faint">
        {group.mark === null ? null : (
          <span className="flex h-[1lh] flex-none items-center">
            <MarkOf marked={group.mark} size={11} />
          </span>
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]">{group.label}</span>
      </div>
      {group.notes.map((note) => (
        <NoteLine key={note.words} note={note} />
      ))}
      {group.rows.map((row) => (
        <Fragment key={row.key}>
          <div
            role="option"
            id={optionId(row)}
            aria-selected={row === under}
            data-chosen={row.chosen ? "" : undefined}
            {...described(row)}
            className={cx("flex min-h-8 cursor-pointer items-center gap-2 rounded-tab px-3 py-1 text-ink", row === under ? "bg-selected" : "bg-transparent hover:bg-hover")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPress(row)}
          >
            <MarkOf marked={row.mark} size={14} />
            <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">
              {row.label}
              {row.sub === null ? null : <span className="text-meta text-faint">{` · ${row.sub}`}</span>}
              {row.facts.length === 0 ? null : (
                <span data-row-facts="" className="block text-meta text-faint">
                  {row.facts.join(" · ")}
                </span>
              )}
            </span>
            {row.chosen ? (
              <span className="text-ink">
                <Icon name="check" size={13} />
              </span>
            ) : null}
            {opensMore(row) ? (
              <span className="text-faint">
                <Icon name={row.under === null ? "chevron_r" : "chevron_d"} size={12} />
              </span>
            ) : null}
          </div>
          {row.under === null ? null : (
            <div className="pl-4">
              <GroupRows group={row.under} under={under} optionId={optionId} onPress={onPress} />
            </div>
          )}
        </Fragment>
      ))}
    </div>
  )
}

export function RoutePicker(props: RoutePickerProps) {
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <Picker {...props} />
    </div>
  )
}

const startCursor = (opens: PickerOpens): string | null => (opens.kind === "effort" ? `effort-${opens.effort ?? "own"}` : null)

const recorded = (choice: RouteChoice): RecentModel | null => (choice.kind === "picked" && choice.picked.model !== null ? { program: choice.picked.program, model: choice.picked.model } : null)

function Picker({ title, picks, chosen, ladders, opens, host, working, onModel, onChoose, onSettings, onClose }: RoutePickerProps) {
  const [draft, setDraft] = useState<Draft>(() => startDraft(picks, chosen, opens))
  const [cursor, setCursor] = useState<string | null>(() => startCursor(opens))
  const [query, setQuery] = useState("")
  const recent = useRecentModels(host.recents)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, '[role="listbox"]', ALWAYS_RETURNS_FOCUS)
  const ids = useId()
  const program = picks.kind === "read" && draft.program === null ? startDraft(picks, chosen, opens) : draft
  const groups = picks.kind === "read" ? groupsOf(picks.pickable, program, chosen, ladders, query, { now: host.now, viewer: host.viewer, working, recent }) : []
  const rows = groups.flatMap((group) => rowsIn(group.rows))
  const found = rows.findIndex((row) => row.key === cursor)
  const firstMatch = query.trim() === "" ? -1 : rows.findIndex((row) => row.press.kind === "model" && row.press.model !== null)
  const at = Math.max(0, found >= 0 ? found : firstMatch)
  const under = rows[at] ?? null
  const optionId = (row: Row): string => `${ids}-${row.key}`
  const underId = under === null ? null : optionId(under)
  const underLevel = under !== null && under.press.kind === "effort"
  useEffect(() => {
    const row = underId === null ? null : document.getElementById(underId)
    const shown = underLevel ? (row?.closest('[role="group"]') ?? row) : row
    shown?.scrollIntoView?.({ block: "nearest" })
  }, [underId, underLevel])
  const choose = (choice: RouteChoice): void => {
    const model = recorded(choice)
    if (model !== null) host.recents.note(model)
    onChoose(choice)
  }
  const press = (row: Row): void => {
    setCursor(row.key)
    const act = row.press
    if (act.kind === "choose") return choose(act.choice)
    if (act.kind === "program") {
      setQuery("")
      return setDraft({ program: act.program, credential: credentialOn(chosen, act.program), model: null })
    }
    if (program.program === null) return
    if (act.kind === "account") return setDraft({ ...program, credential: act.credential })
    if (act.kind === "effort") return choose({ kind: "picked", picked: { program: program.program, credential: program.credential, model: program.model, effort: act.effort } })
    if (act.model === null || act.model.efforts.length === 0) return choose({ kind: "picked", picked: { program: program.program, credential: program.credential, model: act.model?.id ?? null, effort: null } })
    setDraft({ ...program, model: act.model.id })
    setCursor("effort-own")
    if (onModel !== null) onModel({ program: program.program, credential: program.credential, model: act.model.id, effort: null })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      return onClose()
    }
    if (event.key === "Tab") {
      event.stopPropagation()
      return trap(event)
    }
    const moves: Readonly<Record<string, number>> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }
    const to = moves[event.key]
    if (to !== undefined && rows.length > 0) {
      event.preventDefault()
      event.stopPropagation()
      return setCursor(rows[(to + rows.length) % rows.length]!.key)
    }
    const typing = event.target instanceof HTMLInputElement
    if ((event.key === "Enter" || (event.key === " " && !typing)) && under !== null) {
      event.preventDefault()
      event.stopPropagation()
      press(under)
    }
  }
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[min(520px,calc(100dvh-140px))] w-[340px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop" onKeyDown={onKeyDown} data-route-picker="">
      <div className="flex h-9 flex-none items-center gap-2 border-b border-line pl-3 pr-1 text-meta font-semibold text-muted">
        <span className="flex-1 truncate">{title}</span>
        <button type="button" aria-label="Close" title="Close" className="inline-flex size-7 cursor-pointer items-center justify-center rounded-press border-0 bg-transparent text-muted hover:bg-hover" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {picks.kind === "read" && program.program !== null ? (
        <div className={cx("flex h-10 flex-none items-center gap-2 border-b border-line px-3 text-muted", UNDERLINE_FOCUS_RING)}>
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label="Search models"
            placeholder="Search models"
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setCursor(null)
            }}
          />
        </div>
      ) : null}
      <div role="listbox" tabIndex={0} aria-label={title} aria-activedescendant={under === null ? undefined : optionId(under)} className="min-h-0 flex-1 overflow-y-auto p-[6px] outline-none">
        {picks.kind === "reading" ? <p className="m-0 px-3 py-2 text-meta text-muted">Reading what may be picked…</p> : null}
        {picks.kind === "refused" ? (
          <p role="alert" className="m-0 px-3 py-2 text-meta text-red">
            {picks.why}
          </p>
        ) : null}
        {groups.map((group) => (
          <GroupRows key={group.label} group={group} under={under} optionId={optionId} onPress={press} />
        ))}
        {picks.kind === "read" && picks.pickable.entries.every((entry) => !entry.on) ? (
          <div className="px-3 py-2">
            <Press kind="quiet" icon="settings" onClick={onSettings}>
              Open the garden's settings
            </Press>
          </div>
        ) : null}
      </div>
    </div>
  )
}
