
import type { ContextMenuAction, StationPresenter, StationSearchRow, StationSearchSection, StationSearchVerb, IconName } from "tend/kit"

import { clockOf, DAYS_FROM_HOURS } from "./lib/text"
import type { Mode, SwitchName, WornRef } from "./memory"
import { navigationOf, type NavigationRow, type NavigationRowSeed } from "./lib/inbox"
import { PR_REF_KIND, projectDeskOf, type Project } from "./lib/projects"
import { attentionOf, countOf, flatten, inboxOfPage, nodesOf, pageOf, type Node } from "./page"
import { OPEN_STATUSES, type Priority, type Status } from "./sources/contract"
import type { DeskFacts, Plate, Press, Row } from "./view"
import { PLATE_LABEL, PLATES, PRESS_LABEL } from "./view-presentation"



export type Ref = WornRef

export type RowAsk = { readonly id: string; readonly from: string; readonly question: string; readonly kind: "text" | "select" | "confirm"; readonly options: readonly string[] }

export type DrawnRow = Row & DeskFacts & { readonly ask?: RowAsk | null; readonly wait?: string | null }

export type Facet = "assignee" | "cycle" | "status" | "project"
export const FACETS: readonly Facet[] = ["assignee", "cycle", "status", "project"]

export type FilterClause = { readonly assignee?: string; readonly cycle?: string; readonly status?: readonly Status[]; readonly project?: string }

export type Relative = "current" | "next" | "previous"
export type CycleChoice = { readonly number: number; readonly starts?: string; readonly ends?: string; readonly relative?: Relative }
export type FilterChoices = { readonly assignees?: readonly { readonly id: string; readonly name: string }[]; readonly cycles?: readonly CycleChoice[]; readonly projects?: readonly { readonly id: string; readonly name: string }[] }

export type FilterState = {
  readonly current: readonly FilterClause[]
  readonly saved?: readonly FilterClause[]
  readonly isDefault: boolean
  readonly choices?: FilterChoices
  readonly listed?: number
  readonly cost?: "fast" | "slow" | null
}

export type BacklogDrawLike = {
  readonly rows: readonly DrawnRow[]
  readonly projects: readonly Project[]
  readonly switches: { readonly speccing: Mode; readonly starting: Mode }
  readonly sources: readonly string[]
  readonly filter: FilterState
  readonly readAge: number | null
  readonly restingUntil?: number | null
  readonly unreadable: string | null
}

const isRow = (value: unknown): value is DrawnRow => typeof value === "object" && value !== null && typeof (value as Row).id === "string" && typeof (value as Row).plate === "string"

export const backlogDrawOf = (draw: unknown): BacklogDrawLike | null => {
  const drawn = draw as BacklogDrawLike
  return typeof draw === "object" && draw !== null && Array.isArray(drawn.rows) && drawn.rows.every(isRow) && typeof drawn.switches === "object" ? drawn : null
}


export const STATUS_WORD: Readonly<Record<Status, string>> = { triage: "Triage", backlog: "Backlog", prioritized: "Prioritized", inProgress: "In progress", inReview: "In review", done: "Done" }
export const PRIORITY_WORD: Readonly<Record<Priority, string>> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "None" }
export const MODES: readonly { readonly value: Mode; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]
export const RAIL: Readonly<Record<SwitchName, { readonly label: string; readonly word: string; readonly icon: IconName }>> = {
  speccing: { label: "Spec lane", word: "Spec", icon: "pencil" },
  starting: { label: "Start lane", word: "Start", icon: "bolt" },
}

export const STATUS_OF_PLATE: Readonly<Record<Exclude<Plate, "notNow">, Status>> = { now: "inProgress", next: "prioritized", later: "backlog" }

export const NOT_DONE: readonly Status[] = OPEN_STATUSES

export const ticketName = (row: Pick<Row, "id" | "title">): string => `${row.id} ${row.title}`

const FACT_BREAK = " · "

const headlineFactsOf = (row: Pick<Row, "headline">): [string, ...string[]] => row.headline.split(FACT_BREAK) as [string, ...string[]]

export const stateFactOf = (row: Pick<Row, "headline">): string => headlineFactsOf(row)[0]

export const detailOf = (row: Pick<Row, "headline">): string => headlineFactsOf(row).slice(1).join(FACT_BREAK)

export const ageOf = (hours: number | null | undefined): string | undefined => {
  if (hours === null || hours === undefined || !(hours > 0)) return undefined
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < DAYS_FROM_HOURS) return `${Math.round(hours)}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

export const prRefOf = (row: Pick<Row, "refs">): Ref | null => row.refs.find((ref) => ref.kind === PR_REF_KIND) ?? null

export const leadWordOf = (row: Pick<Row, "press" | "status" | "refs">): string | null => {
  if (row.press !== null) return PRESS_LABEL[row.press]
  return row.status === "inReview" && prRefOf(row) !== null ? "Open PR" : null
}

export const pressInputOf = (row: Pick<Row, "id" | "press">): object => row.press === "retry" ? {} : { id: row.id }

export const verbOf = (row: Pick<Row, "id" | "press">): StationSearchVerb | null => {
  if (row.press === null || row.press === "answer") return null
  return { id: row.press, label: PRESS_LABEL[row.press], action: row.press, input: pressInputOf(row) }
}

const rowsInOrder = <R extends Row>(rows: readonly R[], projects?: readonly Project[]): R[] => {
  const page = pageOf([...rows], projects)
  return PLATES.flatMap((plate) => flatten(nodesOf(page[plate])) as R[])
}


export type FilterChip = { readonly facet: Facet; readonly text: string; readonly faint?: string }
export type FilterReadout = {
  readonly groups: readonly (readonly FilterChip[])[]
  readonly hidden: number
  readonly standing: "✓ default" | "edited"
  readonly listed: string | null
}

const CHIPS_AT_MOST = 4

export const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)
const ASSIGNEE_WORD: Readonly<Record<string, string>> = { me: "Me", anyone: "Anyone", unassigned: "Unassigned" }
export const assigneeWord = (assignee: string, choices?: FilterChoices): string =>
  ASSIGNEE_WORD[assignee] ?? choices?.assignees?.find((member) => member.id === assignee)?.name ?? capitalized(assignee)

export const projectWord = (project: string, choices?: FilterChoices): string =>
  choices?.projects?.find((known) => known.id === project)?.name ?? project

const isRelative = (cycle: string): cycle is Relative => cycle === "current" || cycle === "next" || cycle === "previous"
const cycleNumberOf = (relative: Relative, choices: FilterChoices | undefined): string | undefined => {
  const found = choices?.cycles?.find((cycle) => cycle.relative === relative)
  return found === undefined ? undefined : String(found.number)
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((value) => b.includes(value))
export const statusWordsOf = (statuses: readonly Status[]): string => (sameSet(statuses, NOT_DONE) ? "Not done" : statuses.map((status) => STATUS_WORD[status]).join(", "))

const cycleChipOf = (cycle: string, choices: FilterChoices | undefined): FilterChip => {
  if (!isRelative(cycle)) return { facet: "cycle", text: "Cycle ·", faint: cycle }
  const number = cycleNumberOf(cycle, choices)
  return { facet: "cycle", text: `Cycle · ${capitalized(cycle)}`, ...(number === undefined ? {} : { faint: number }) }
}

const chipsOfClause = (clause: FilterClause, choices: FilterChoices | undefined): FilterChip[] => [
  ...(clause.assignee === undefined ? [] : [{ facet: "assignee" as const, text: assigneeWord(clause.assignee, choices) }]),
  ...(clause.cycle === undefined ? [] : [cycleChipOf(clause.cycle, choices)]),
  ...(clause.status === undefined || clause.status.length === 0 ? [] : [{ facet: "status" as const, text: `Status · ${statusWordsOf(clause.status)}` }]),
  ...(clause.project === undefined ? [] : [{ facet: "project" as const, text: `Project · ${projectWord(clause.project, choices)}` }]),
]

const costWord = (filter: FilterState): string | null => {
  if (filter.listed === undefined) return null
  return filter.cost === "slow" ? `${filter.listed} listed · slow` : `${filter.listed} listed`
}

export const filterChipsOf = (filter: FilterState): FilterReadout => {
  const groups = filter.current.map((clause) => chipsOfClause(clause, filter.choices)).filter((group) => group.length > 0)
  const total = groups.reduce((sum, group) => sum + group.length, 0)
  const kept = groups.reduce<{ groups: FilterChip[][]; left: number }>((held, group) => {
    const taken = group.slice(0, held.left)
    return { groups: taken.length === 0 ? held.groups : [...held.groups, taken], left: held.left - taken.length }
  }, { groups: [], left: CHIPS_AT_MOST })
  return { groups: kept.groups, hidden: total - (CHIPS_AT_MOST - kept.left), standing: filter.isDefault ? "✓ default" : "edited", listed: costWord(filter) }
}


export const backlogSearchRecords = (rows: readonly DrawnRow[], projects?: readonly Project[]): StationSearchRow[] =>
  rowsInOrder(rows, projects).map((row) => {
    const verb = verbOf(row)
    const age = ageOf(row.ageHours)
    return {
      id: `ticket:${row.id}`,
      title: ticketName(row),
      subtitle: row.project?.name ?? STATUS_WORD[row.status],
      word: stateFactOf(row),
      state: row.state,
      ...(age === undefined ? {} : { age }),
      ...(verb === null ? {} : { verbs: [verb] }),
      keywords: [row.id, PLATE_LABEL[row.plate], STATUS_WORD[row.status], ...(row.project === null ? [] : [row.project.name]), ...row.refs.map((ref) => ref.id)],
      target: { desk: row.id },
      preview: { fields: [
        { label: "Status", value: `${STATUS_WORD[row.status]} · ${PLATE_LABEL[row.plate]}` },
        { label: "Priority", value: PRIORITY_WORD[row.priority] },
        ...(row.project === null ? [] : [{ label: "Project", value: row.project.name }]),
        { label: "Next", value: row.headline },
        ...(row.url === null ? [] : [{ label: "URL", value: row.url }]),
      ] },
    }
  })

export const backlogSearchCatalog = (records: readonly StationSearchRow[]): readonly StationSearchSection[] => [
  { label: "Tickets", rows: records },
  { label: "Backlog filters", rows: [
    { id: "filters", title: "Filter tickets…", keywords: ["assignee", "cycle", "status", "project", "filter"], target: { desk: "filters" } },
  ] },
]


export const readAgeWord = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 1 ? "just now" : `${minutes}m ago`
}

const readWord = (drawn: Pick<BacklogDrawLike, "readAge" | "restingUntil">, now: number): string[] => {
  const resting = drawn.restingUntil ?? null
  const age = drawn.readAge === null ? [] : [`read ${readAgeWord(drawn.readAge)}`]
  return resting === null || resting <= now ? age : [...age, `resting · next read ${clockOf(resting)}`]
}

const isUnspecced = (row: Row) => !row.isSpecced && row.plate !== "notNow"

/** The filters desk opened on the project facet, the project asked for. */
export const projectFilterKey = (project: Pick<Project, "id">): string => `filters?${new URLSearchParams({ project: project.id })}`
export const projectOfFilterKey = (key: string): string | null => (key.startsWith("filters?") ? new URLSearchParams(key.slice("filters?".length)).get("project") : null)

const seedOf = (row: Row): NavigationRowSeed => ({ id: row.id, title: ticketName(row), target: { desk: row.id } })

/** A tree's members that need Brian or run, each under its nearest shown parent. */
const childRowsOf = (node: Node, parent: string): NavigationRow[] =>
  node.children.flatMap((child) => {
    if (attentionOf(child.row) === "idle") return childRowsOf(child, parent)
    const seed = seedOf(child.row)
    return [{ ...seed, state: child.row.state, parent }, ...childRowsOf(child, seed.id)]
  })

/** The sidebar: what needs Brian or runs, under its project when two share
 *  one; the rest waits on the page and in ⌘K. */
export const backlogNavigationOf = (drawn: Pick<BacklogDrawLike, "rows" | "projects">): NavigationRow[] => {
  const inbox = inboxOfPage([...drawn.rows], drawn.projects)
  const trees = new Map(inbox.flat.map(({ item }) => [item.row.id, item]))
  return navigationOf(
    inbox,
    ({ item, attention }) => ({ ...seedOf(item.row), ...(attentionOf(item.row) === attention ? { state: item.row.state } : {}) }),
    (project) => ({ desk: projectDeskOf(project) }),
  ).flatMap((row) => {
    const tree = trees.get(row.id)
    return tree === undefined ? [row] : [row, ...childRowsOf(tree, row.id)]
  })
}

const modeInput = (name: "speccing" | "starting") => (mode: boolean | string) => ({ name, mode })

export const backlogMenu = (drawn: BacklogDrawLike): ContextMenuAction[] => [
  { id: "speccing", label: "Spec lane", action: "setSwitch", control: { value: drawn.switches.speccing, options: MODES, input: modeInput("speccing") } },
  { id: "starting", label: "Start lane", action: "setSwitch", control: { value: drawn.switches.starting, options: MODES, input: modeInput("starting") } },
  { id: "refresh", label: "Refresh", action: "refresh", input: {} },
]

export const subtitleOf = (drawn: BacklogDrawLike, now: number): string => {
  const page = pageOf([...drawn.rows], drawn.projects)
  const listed = drawn.filter.listed ?? drawn.rows.length
  const noSpec = PLATES.reduce((sum, plate) => sum + countOf(nodesOf(page[plate]), isUnspecced), 0)
  return [...drawn.sources, `${listed} listed`, `${noSpec} no spec`, `spec ${drawn.switches.speccing}`, `start ${drawn.switches.starting}`, ...readWord(drawn, now)].join(" · ")
}

export const presentBacklog: StationPresenter = ({ draw, now }) => {
  const drawn = backlogDrawOf(draw)
  if (drawn === null) return {}
  return {
    search: backlogSearchCatalog(backlogSearchRecords(drawn.rows, drawn.projects)),
    navigation: { label: "Backlog", rows: backlogNavigationOf(drawn) },
    subtitle: subtitleOf(drawn, now),
    menu: backlogMenu(drawn),
  }
}
