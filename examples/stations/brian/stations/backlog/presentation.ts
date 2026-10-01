// presentation.ts — the rows as the shell reads them: the sidebar, ⌘K, the subtitle, the menu — and the one drawn shape the page and the desk read (`BacklogDrawLike`). Imports page, sources/contract, lib/text; types from view and memory. Safe in a view bundle.

import type { ContextMenuAction, StationPresenter, StationSearchRow, StationSearchSection, StationSearchVerb, IconName } from "tend/kit"

import type { Refinement } from "./lib/refinement-items"
import { DAYS_FROM_HOURS } from "./lib/text"
import type { Mode, SwitchName, WornRef } from "./memory"
import { countOf, flatten, pageOf, PLATES } from "./page"
import { OPEN_STATUSES, type Priority, type Status } from "./sources/contract"
import type { DeskFacts, Plate, Press, Row } from "./view"


/* ——— what the daemon draws ——— */

/** What the ticket keeps of its workers: the builder's `#212` with its url, remembered when the builder said it was done. */
export type Ref = WornRef

/** The open ask to Brian about the ticket, in the shape `lib/ask-answer` answers: the record's id, the asking session, the question and its choices. */
export type RowAsk = { readonly id: string; readonly from: string; readonly question: string; readonly kind: "text" | "select" | "confirm"; readonly options: readonly string[] }

/** The situation's row with the desk's facts (view.ts's `drawnRowOf`: the ticket's body, its cycle, the posted spec) plus what only the daemon's draw adds: the open ask to Brian, and a wait on another party (`Waiting on builder` · `Asked on THE-1`) — a fact, never attention. */
export type DrawnRow = Row & DeskFacts & { readonly ask?: RowAsk | null; readonly wait?: string | null }

export type Facet = "assignee" | "cycle" | "status" | "project"
export const FACETS: readonly Facet[] = ["assignee", "cycle", "status", "project"]

/** One AND of facets; the filter is an OR of them. `assignee` is `me`, `anyone`, `unassigned` or a name; `cycle` is `current`, `next`, `previous`, `any` or a number. */
export type FilterClause = { readonly assignee?: string; readonly cycle?: string; readonly status?: readonly Status[]; readonly project?: string }

export type Relative = "current" | "next" | "previous"
export type CycleChoice = { readonly number: number; readonly starts?: string; readonly ends?: string; readonly relative?: Relative }
/** What the source can list for ⌘K; absent lists degrade to typed values. */
export type FilterChoices = { readonly assignees?: readonly { readonly id: string; readonly name: string }[]; readonly cycles?: readonly CycleChoice[]; readonly projects?: readonly string[] }

export type FilterState = {
  readonly current: readonly FilterClause[]
  readonly saved?: readonly FilterClause[]
  readonly isDefault: boolean
  readonly choices?: FilterChoices
  /** How many the source lists under the filter, and whether the read is paged. */
  readonly listed?: number
  readonly cost?: "fast" | "slow" | null
}

export type BacklogDrawLike = {
  readonly rows: readonly DrawnRow[]
  readonly switches: { readonly speccing: Mode; readonly starting: Mode }
  /** The sources' names: `Linear · THE`. */
  readonly sources: readonly string[]
  readonly filter: FilterState
  readonly readAge: number | null
  readonly restingUntil?: number | null
  /** The refinement prep as Backlog published it (DAY-03): the refinement desk reads it; absent before any. */
  readonly refinement?: Refinement
}

const isRow = (value: unknown): value is DrawnRow => typeof value === "object" && value !== null && typeof (value as Row).id === "string" && typeof (value as Row).plate === "string"

/** Whether a station's draw is the Backlog's. */
export const backlogDrawOf = (draw: unknown): BacklogDrawLike | null => {
  const drawn = draw as BacklogDrawLike
  return typeof draw === "object" && draw !== null && Array.isArray(drawn.rows) && drawn.rows.every(isRow) && typeof drawn.switches === "object" ? drawn : null
}

/* ——— words ——— */

export const PLATE_LABEL: Readonly<Record<Plate, string>> = { now: "Now", next: "Next", later: "Later", notNow: "Not now" }
/** The status as a state word, capitalized where it stands as one. */
export const STATUS_WORD: Readonly<Record<Status, string>> = { triage: "Triage", backlog: "Backlog", prioritized: "Prioritized", inProgress: "In progress", inReview: "In review", done: "Done" }
export const PRIORITY_WORD: Readonly<Record<Priority, string>> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "None" }
export const PRESS_LABEL: Readonly<Record<NonNullable<Press>, string>> = { spec: "Spec", start: "Start", open: "Open", answer: "Answer", post: "Post", stop: "Stop", unmute: "Unmute" }
export const MODES: readonly { readonly value: Mode; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]
/** Each lane's rail: its label, the word in the eyebrow voice, its glyph. */
export const RAIL: Readonly<Record<SwitchName, { readonly label: string; readonly word: string; readonly icon: IconName }>> = {
  speccing: { label: "Spec lane", word: "Spec", icon: "pencil" },
  starting: { label: "Start lane", word: "Start", icon: "bolt" },
}

/** The plate a status files under, as the page's own table has it, and the status a plate writes: a drop into Now is In progress, never In review. */
export const STATUS_OF_PLATE: Readonly<Record<Exclude<Plate, "notNow">, Status>> = { now: "inProgress", next: "prioritized", later: "backlog" }

export const NOT_DONE: readonly Status[] = OPEN_STATUSES

/** '`THE-4335` title'. */
export const ticketName = (row: Pick<Row, "id" | "title">): string => `${row.id} ${row.title}`

const FACT_BREAK = " · "

/** The headline's facts: the state word first, the detail after it. */
const headlineFactsOf = (row: Pick<Row, "headline">): [string, ...string[]] => row.headline.split(FACT_BREAK) as [string, ...string[]]

/** The headline's first fact, the state as one word (`Asks you` · `No spec`); what follows the break is the detail. The row's life is `row.state`, never read off these words. */
export const stateFactOf = (row: Pick<Row, "headline">): string => headlineFactsOf(row)[0]

/** What follows the state fact, as one line: the worker's reason for holding or landing (`held: touches auth`), a builder's question, what a pending press waits on; empty where the headline is the state alone. */
export const detailOf = (row: Pick<Row, "headline">): string => headlineFactsOf(row).slice(1).join(FACT_BREAK)

/** Since the ticket last changed, as rows print ages: minutes under an hour, hours to a day, days past it. */
export const ageOf = (hours: number | null | undefined): string | undefined => {
  if (hours === null || hours === undefined || !(hours > 0)) return undefined
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < DAYS_FROM_HOURS) return `${Math.round(hours)}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

/** The pull request the ticket's builder opened, as the ticket keeps it. */
export const prRefOf = (row: Pick<Row, "refs">): Ref | null => row.refs.find((ref) => ref.kind === "pr") ?? null

/** The lead's word: the press's, or `Open PR` on an In review row whose builder opened one — an opening, never a dispatch. */
export const leadWordOf = (row: Pick<Row, "press" | "status" | "refs">): string | null => {
  if (row.press !== null) return PRESS_LABEL[row.press]
  return row.status === "inReview" && prRefOf(row) !== null ? "Open PR" : null
}

/** The press as ⌘K's verb, with the action and input it dispatches. Answer is no verb here — the answer is typed on the row or the desk. */
export const verbOf = (row: Pick<Row, "id" | "press">): StationSearchVerb | null => {
  if (row.press === null || row.press === "answer") return null
  return { id: row.press, label: PRESS_LABEL[row.press], action: row.press, input: { id: row.id } }
}

/** Every row on the page, in the page's order. */
const rowsInOrder = <R extends Row>(rows: readonly R[]): R[] => {
  const page = pageOf([...rows])
  return PLATES.flatMap((plate) => flatten(page[plate]) as R[])
}

/* ——— the filter as chips ——— */

export type FilterChip = { readonly facet: Facet; readonly text: string; readonly faint?: string }
export type FilterReadout = {
  /** The clauses, each a group of chips; the page prints `or` between groups. */
  readonly groups: readonly (readonly FilterChip[])[]
  /** Past four chips the rest fold to `+N`. */
  readonly hidden: number
  readonly standing: "✓ default" | "edited"
  /** `947 listed · slow`. */
  readonly listed: string | null
}

const CHIPS_AT_MOST = 4

export const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)
const ASSIGNEE_WORD: Readonly<Record<string, string>> = { me: "Me", anyone: "Anyone", unassigned: "Unassigned" }
/** The assignee as a word: Me · Anyone · Unassigned, else the member's name where the choices know the id, else the value itself. */
export const assigneeWord = (assignee: string, choices?: FilterChoices): string =>
  ASSIGNEE_WORD[assignee] ?? choices?.assignees?.find((member) => member.id === assignee)?.name ?? capitalized(assignee)

const isRelative = (cycle: string): cycle is Relative => cycle === "current" || cycle === "next" || cycle === "previous"
const cycleNumberOf = (relative: Relative, choices: FilterChoices | undefined): string | undefined => {
  const found = choices?.cycles?.find((cycle) => cycle.relative === relative)
  return found === undefined ? undefined : String(found.number)
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((value) => b.includes(value))
export const statusWordsOf = (statuses: readonly Status[]): string => (sameSet(statuses, NOT_DONE) ? "Not done" : statuses.map((status) => STATUS_WORD[status]).join(", "))

/** The cycle chip: a relative word with the cycle's number faint beside it; a literal number faint alone — a stale-able choice. */
const cycleChipOf = (cycle: string, choices: FilterChoices | undefined): FilterChip => {
  if (!isRelative(cycle)) return { facet: "cycle", text: "Cycle ·", faint: cycle }
  const number = cycleNumberOf(cycle, choices)
  return { facet: "cycle", text: `Cycle · ${capitalized(cycle)}`, ...(number === undefined ? {} : { faint: number }) }
}

const chipsOfClause = (clause: FilterClause, choices: FilterChoices | undefined): FilterChip[] => [
  ...(clause.assignee === undefined ? [] : [{ facet: "assignee" as const, text: assigneeWord(clause.assignee, choices) }]),
  ...(clause.cycle === undefined ? [] : [cycleChipOf(clause.cycle, choices)]),
  ...(clause.status === undefined || clause.status.length === 0 ? [] : [{ facet: "status" as const, text: `Status · ${statusWordsOf(clause.status)}` }]),
  ...(clause.project === undefined ? [] : [{ facet: "project" as const, text: `Project · ${clause.project}` }]),
]

const costWord = (filter: FilterState): string | null => {
  if (filter.listed === undefined) return null
  return filter.cost === "slow" ? `${filter.listed} listed · slow` : `${filter.listed} listed`
}

/** The filter as the header's readout: chips by clause, folded past four, the standing and the cost. */
export const filterChipsOf = (filter: FilterState): FilterReadout => {
  const groups = filter.current.map((clause) => chipsOfClause(clause, filter.choices)).filter((group) => group.length > 0)
  const total = groups.reduce((sum, group) => sum + group.length, 0)
  const kept = groups.reduce<{ groups: FilterChip[][]; left: number }>((held, group) => {
    const taken = group.slice(0, held.left)
    return { groups: taken.length === 0 ? held.groups : [...held.groups, taken], left: held.left - taken.length }
  }, { groups: [], left: CHIPS_AT_MOST })
  return { groups: kept.groups, hidden: total - (CHIPS_AT_MOST - kept.left), standing: filter.isDefault ? "✓ default" : "edited", listed: costWord(filter) }
}

/* ——— ⌘K ——— */

/** ⌘K's records: the ticket, its state word and dot, its age, the press as a verb, the project and the plate as keywords, and the fact card. */
export const backlogSearchRecords = (rows: readonly DrawnRow[]): StationSearchRow[] =>
  rowsInOrder(rows).map((row) => {
    const verb = verbOf(row)
    const age = ageOf(row.ageHours)
    return {
      id: `ticket:${row.id}`,
      title: ticketName(row),
      subtitle: row.project ?? STATUS_WORD[row.status],
      word: stateFactOf(row),
      state: row.state,
      ...(age === undefined ? {} : { age }),
      ...(verb === null ? {} : { verbs: [verb] }),
      keywords: [row.id, PLATE_LABEL[row.plate], STATUS_WORD[row.status], ...(row.project === null ? [] : [row.project]), ...row.refs.map((ref) => ref.id)],
      target: { desk: row.id },
      preview: { fields: [
        { label: "Status", value: `${STATUS_WORD[row.status]} · ${PLATE_LABEL[row.plate]}` },
        { label: "Priority", value: PRIORITY_WORD[row.priority] },
        ...(row.project === null ? [] : [{ label: "Project", value: row.project }]),
        { label: "Next", value: row.headline },
        ...(row.url === null ? [] : [{ label: "URL", value: row.url }]),
      ] },
    }
  })

/** The desk that reads the backlog by project: the refinement prep when one stands (DAY-03). Day's hop names it too. */
export const REFINEMENT_DESK = "refinement"

/** The catalog: every ticket once, the one `Filter…` row that opens the authored mode, and the backlog by project. */
export const backlogSearchCatalog = (records: readonly StationSearchRow[]): readonly StationSearchSection[] => [
  { label: "Tickets", rows: records },
  { label: "Backlog filters", rows: [
    { id: "filters", title: "Filter tickets…", keywords: ["assignee", "cycle", "status", "project", "filter"], target: { desk: "filters" } },
    { id: REFINEMENT_DESK, title: "Backlog by project", keywords: ["refinement", "grooming", "project", "prep"], target: { desk: REFINEMENT_DESK } },
  ] },
]

/* ——— the subtitle and the menu ——— */

export const readAgeWord = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 1 ? "just now" : `${minutes}m ago`
}

const clockWord = (moment: number): string => {
  const when = new Date(moment)
  return `${String(when.getUTCHours()).padStart(2, "0")}:${String(when.getUTCMinutes()).padStart(2, "0")} UTC`
}

/** The read's standing, as the subtitle's last clause. */
const readWord = (drawn: Pick<BacklogDrawLike, "readAge" | "restingUntil">, now: number): string[] => {
  const resting = drawn.restingUntil ?? null
  const age = drawn.readAge === null ? [] : [`read ${readAgeWord(drawn.readAge)}`]
  return resting === null || resting <= now ? age : [...age, `resting · next read ${clockWord(resting)}`]
}

const isUnspecced = (row: Row) => !row.isSpecced && row.plate !== "notNow"
const isNavigated = (row: Row) => row.plate === "now" || row.plate === "next" || row.state !== "resting"

/** The sidebar's rows: Now and Next in the page's order, and any row elsewhere that needs Brian or is worked — the shell ranks them needs you, then live, then resting; `needs` only where the ruling puts it. */
export const backlogRowsOf = (rows: readonly DrawnRow[]) =>
  rowsInOrder(rows).filter(isNavigated).map((row) => ({ id: row.id, title: ticketName(row), state: row.state, target: { desk: row.id } }))

const modeInput = (name: "speccing" | "starting") => (mode: boolean | string) => ({ name, mode })

export const backlogMenu = (drawn: BacklogDrawLike): ContextMenuAction[] => [
  { id: "speccing", label: "Spec lane", action: "setSwitch", control: { value: drawn.switches.speccing, options: MODES, input: modeInput("speccing") } },
  { id: "starting", label: "Start lane", action: "setSwitch", control: { value: drawn.switches.starting, options: MODES, input: modeInput("starting") } },
  { id: "refresh", label: "Refresh", action: "refresh", input: {} },
]

/** `Linear · THE · 48 listed · 19 no spec · spec on · start off · read 12m ago`. */
export const subtitleOf = (drawn: BacklogDrawLike, now: number): string => {
  const page = pageOf([...drawn.rows])
  const listed = drawn.filter.listed ?? drawn.rows.length
  const noSpec = PLATES.reduce((sum, plate) => sum + countOf(page[plate], isUnspecced), 0)
  return [...drawn.sources, `${listed} listed`, `${noSpec} no spec`, `spec ${drawn.switches.speccing}`, `start ${drawn.switches.starting}`, ...readWord(drawn, now)].join(" · ")
}

export const presentBacklog: StationPresenter = ({ draw }) => {
  const drawn = backlogDrawOf(draw)
  if (drawn === null) return {}
  return {
    search: backlogSearchCatalog(backlogSearchRecords(drawn.rows)),
    navigation: { label: "Backlog", rows: backlogRowsOf(drawn.rows) },
    subtitle: subtitleOf(drawn, Date.now()),
    menu: backlogMenu(drawn),
  }
}
