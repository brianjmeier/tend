// command-center.ts — the Backlog's own ⌘K (opened by the Filters press, `/` and the catalog's `Filter…` row): Needs you · Filters, one section per clause with `or` between them · This ticket · Page · Jump to, typing narrowing every section, a filter word opening its values inline, every filter choice a `filters` dispatch the daemon saves with the other clauses as they stood. Imports presentation, priority, sources/contract, lib/search-fields. Safe in a view bundle.

import type { CommandCenterItem, CommandCenterMode, CommandCenterSection, IconName } from "tend/kit"

import { searchTerms, searchText } from "./lib/search-fields"
import { assigneeWord, FACETS, NOT_DONE, PLATE_LABEL, PRESS_LABEL, PRIORITY_WORD, prRefOf, statusWordsOf, STATUS_OF_PLATE, STATUS_WORD, ticketName, type BacklogDrawLike, type DrawnRow, type Facet, type FilterChoices, type FilterClause, type FilterState } from "./presentation"
import { stepOf } from "./priority"
import { PRIORITIES, STATUSES, type Priority, type Status } from "./sources/contract"
import type { Plate } from "./view"

export type Folds = { readonly later: boolean; readonly notNow: boolean }

export type CommandCenterOptions = {
  readonly draw: BacklogDrawLike
  /** The row under the pointer or the focus — This ticket's subject. */
  readonly highlighted: DrawnRow | null
  readonly folds: Folds
  readonly dispatch: (action: string, input: object) => void
  readonly open: (id: string, how?: "beside") => void
  readonly openPr: (row: DrawnRow) => void
  readonly openOutside: (url: string) => void
  readonly copy: (text: string) => void
  readonly fold: (plate: Plate) => void
  readonly query?: string
}

/* ——— the filter, edited one facet at a time ——— */

const RELATIVES = ["current", "next", "previous"] as const
const ANY = "any"

const withoutFacet = (clause: FilterClause, facet: Facet): FilterClause => {
  const { [facet]: _, ...rest } = clause
  return rest
}

const toggled = (values: readonly Status[], value: Status): Status[] => (values.includes(value) ? values.filter((held) => held !== value) : [...values, value])

/** The clause with one facet chosen: `any` and `anyone` clear it, a status toggles inside the list (the not-done set where none was named). */
const withFacet = (clause: FilterClause, facet: Facet, value: string): FilterClause => {
  if (facet === "status") return { ...clause, status: toggled(clause.status ?? NOT_DONE, value as Status) }
  if (value === ANY || value === "anyone") return withoutFacet(clause, facet)
  return { ...clause, [facet]: value }
}

/** The clauses as the page edits them: an empty filter is one clause with nothing chosen. */
const grown = (clauses: readonly FilterClause[]): readonly FilterClause[] => (clauses.length === 0 ? [{}] : clauses)

/** The one clause takes the choice; the others stand as they were, so the OR keeps each AND group its own. */
export const chosen = (clauses: readonly FilterClause[], at: number, facet: Facet, value: string): FilterClause[] =>
  grown(clauses).map((clause, index) => (index === at ? withFacet(clause, facet, value) : clause))

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

const FACET_WORD: Readonly<Record<Facet, (value: string | readonly Status[], choices: FilterChoices | undefined) => string>> = {
  assignee: (value, choices) => assigneeWord(String(value), choices),
  cycle: (value) => capitalized(String(value)),
  status: (value) => statusWordsOf(value as readonly Status[]),
  project: (value) => String(value),
}

/** A facet left out narrows nothing: what its row says, and the value that reads as chosen. */
const UNCHOSEN: Readonly<Record<Facet, { readonly word: string; readonly value: string }>> = {
  assignee: { word: "Anyone", value: "anyone" },
  cycle: { word: "Any", value: ANY },
  status: { word: "Any", value: "" },
  project: { word: "Any", value: ANY },
}

/** What the clause's facet stands at, as its row's subtitle, in the chip's words. */
const facetValue = (clause: FilterClause, facet: Facet, choices: FilterChoices | undefined): string => {
  const held = clause[facet]
  return held === undefined ? UNCHOSEN[facet].word : FACET_WORD[facet](held, choices)
}

const isChosen = (clause: FilterClause, facet: Facet, value: string): boolean => {
  const held = clause[facet]
  if (Array.isArray(held)) return (held as readonly string[]).includes(value)
  return (held ?? UNCHOSEN[facet].value) === value
}

type Choice = { readonly value: string; readonly title: string; readonly subtitle?: string }

const cycleChoices = (filter: FilterState): Choice[] => {
  const cycles = filter.choices?.cycles ?? []
  const numberOf = (relative: string) => cycles.find((cycle) => cycle.relative === relative)?.number
  return [
    ...RELATIVES.map((relative) => ({ value: relative, title: capitalized(relative), ...(numberOf(relative) === undefined ? {} : { subtitle: `Cycle ${numberOf(relative)}` }) })),
    { value: ANY, title: "Any" },
    /* A literal number is a stale-able choice: it stands after the relative words, its dates beside it. */
    ...cycles.map((cycle) => ({ value: String(cycle.number), title: String(cycle.number), subtitle: [cycle.starts, cycle.ends].filter((date) => date !== undefined).join(" → ") || "a cycle by number" })),
  ]
}

const CHOICES: Readonly<Record<Facet, (filter: FilterState) => Choice[]>> = {
  assignee: (filter) => [
    { value: "me", title: "Me" },
    ...(filter.choices?.assignees ?? []).map((assignee) => ({ value: assignee.id, title: assigneeWord(assignee.name) })),
    { value: "anyone", title: "Anyone" },
    { value: "unassigned", title: "Unassigned" },
  ],
  cycle: cycleChoices,
  status: () => STATUSES.map((status) => ({ value: status, title: STATUS_WORD[status] })),
  project: (filter) => [...(filter.choices?.projects ?? []).map((project) => ({ value: project, title: project })), { value: ANY, title: "Any" }],
}

const FACET_ICON: Readonly<Record<Facet, IconName>> = { assignee: "users", cycle: "clock", status: "list", project: "package" }
const FACET_LABEL: Readonly<Record<Facet, string>> = { assignee: "Assignee", cycle: "Cycle", status: "Status", project: "Project" }

const matches = (text: string, terms: readonly string[]): boolean => {
  const folded = searchText(text)
  return terms.every((term) => folded.includes(term))
}

/* ——— the mode ——— */

/** The ruled sections, in order; typing narrows all of them, and a facet word (`cycle`) lists that facet's values in Filters. */
export function backlogCommandCenter(options: CommandCenterOptions): CommandCenterMode {
  const { draw, highlighted, folds, dispatch, open, openPr, openOutside, copy, fold } = options
  const filter = draw.filter

  const clauses = grown(filter.current)
  const clauseLabel = (at: number): string => (at === 0 ? "Filters" : "or")

  /** The choice dispatched, the center stays open on that selection so the next choice composes on it, not on the draw it opened over. */
  const choose = (at: number, facet: Facet, value: string): CommandCenterMode => {
    const next = chosen(clauses, at, facet, value)
    dispatch("filters", { clauses: next })
    return backlogCommandCenter({ ...options, draw: { ...draw, filter: { ...filter, current: next, isDefault: false } }, query: "" })
  }

  const valueRows = (at: number, facet: Facet, terms: readonly string[]): CommandCenterItem[] =>
    CHOICES[facet](filter)
      .filter((choice) => terms.length === 0 || matches(`${choice.title} ${choice.subtitle ?? ""}`, terms))
      .map((choice) => ({
        id: `${at}:${facet}:${choice.value}`, title: choice.title, ...(choice.subtitle === undefined ? {} : { subtitle: choice.subtitle }), icon: FACET_ICON[facet],
        checked: isChosen(clauses[at] as FilterClause, facet, choice.value),
        onSelect: () => choose(at, facet, choice.value),
      }))

  const facetMode = (at: number, facet: Facet): CommandCenterMode => ({
    title: clauses.length === 1 ? `Filter by ${facet}` : `Filter by ${facet} · clause ${at + 1}`,
    placeholder: `${FACET_LABEL[facet]}…`,
    search: (text) => [{ label: FACET_LABEL[facet], rows: valueRows(at, facet, searchTerms(text)) }],
  })

  const facetRows = (at: number, terms: readonly string[]): CommandCenterItem[] =>
    FACETS.filter((facet) => terms.length === 0 || matches(FACET_LABEL[facet], terms)).map((facet) => ({
      id: `${at}:filter:${facet}`, title: FACET_LABEL[facet], subtitle: facetValue(clauses[at] as FilterClause, facet, filter.choices), icon: FACET_ICON[facet],
      onSelect: () => facetMode(at, facet),
    }))

  const filterSections = (terms: readonly string[]): CommandCenterSection[] => {
    const [word, ...rest] = terms
    const facet = FACETS.find((candidate) => candidate === word)
    return clauses.map((_, at) => ({ label: clauseLabel(at), rows: facet === undefined ? facetRows(at, terms) : valueRows(at, facet, rest) }))
  }

  const needsRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => row.state === "needs" && (terms.length === 0 || matches(`${ticketName(row)} ${row.headline}`, terms))).map((row) => ({
      id: `needs:${row.id}`, title: ticketName(row), subtitle: row.headline, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const jumpRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => terms.length === 0 || matches(`${ticketName(row)} ${row.project ?? ""} ${PLATE_LABEL[row.plate]}`, terms)).map((row) => ({
      id: `jump:${row.id}`, title: ticketName(row), subtitle: `${PLATE_LABEL[row.plate]} · ${row.headline}`, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const pageRows = (terms: readonly string[]): CommandCenterItem[] => {
    const rows: CommandCenterItem[] = [
      ...(["speccing", "starting"] as const).flatMap((name) => (["off", "on"] as const).map((mode) => ({
        id: `${name}:${mode}`, title: `${name === "speccing" ? "Spec" : "Start"} lane · ${mode}`, icon: (name === "speccing" ? "pencil" : "bolt") as IconName,
        checked: draw.switches[name] === mode,
        onSelect: () => { dispatch("setSwitch", { name, mode }) },
      }))),
      { id: "refresh", title: "Refresh", icon: "refresh", onSelect: () => { dispatch("refresh", {}) } },
      { id: "fold:later", title: folds.later ? "Unfold Later" : "Fold Later", icon: "chevron_d", onSelect: () => { fold("later") } },
      { id: "fold:notNow", title: folds.notNow ? "Unfold Not now" : "Fold Not now", icon: "chevron_d", onSelect: () => { fold("notNow") } },
      { id: "filters:save", title: "Save as default", subtitle: filter.isDefault ? "This is the default" : "Make this filter the one the Backlog opens on", icon: "check", disabled: filter.isDefault, onSelect: () => { dispatch("saveFilters", {}) } },
      { id: "filters:reset", title: "Reset filters", subtitle: "Back to the saved default", icon: "x", disabled: filter.isDefault, onSelect: () => { dispatch("resetFilters", {}) } },
    ]
    return rows.filter((row) => terms.length === 0 || matches(row.title, terms))
  }

  return {
    title: "Backlog",
    placeholder: "Filter · a ticket · a verb…",
    ...(options.query === undefined ? {} : { query: options.query }),
    search: (text) => {
      const terms = searchTerms(text)
      const needs = needsRows(terms)
      const sections: CommandCenterSection[] = [
        ...(needs.length === 0 ? [] : [{ label: "Needs you", rows: needs }]),
        ...filterSections(terms),
        ...(highlighted === null ? [] : [{ label: "This ticket", rows: ticketRows(highlighted, terms, { dispatch, open, openPr, openOutside, copy }) }]),
        { label: "Page", rows: pageRows(terms) },
        { label: "Jump to", rows: jumpRows(terms) },
      ]
      return sections
    },
  }
}

/* ——— This ticket ——— */

type TicketHands = Pick<CommandCenterOptions, "dispatch" | "open" | "openPr" | "openOutside" | "copy">

const PRESS_ICON: Readonly<Record<NonNullable<DrawnRow["press"]>, IconName>> = { spec: "pencil", start: "bolt", open: "git", answer: "send", post: "send", stop: "square", unmute: "bell_off" }
const MOVE_PLATES: readonly (keyof typeof STATUS_OF_PLATE)[] = ["now", "next", "later"]

/** The highlighted row's verbs, as its ⋯ menu and its keys offer them. */
export const ticketRows = (row: DrawnRow, terms: readonly string[], hands: TicketHands): CommandCenterItem[] => {
  const { dispatch, open, openPr, openOutside, copy } = hands
  const pr = prRefOf(row)
  const step = (direction: "up" | "down"): Priority | null => stepOf(row.priority, direction)
  const rows: CommandCenterItem[] = [
    ...(row.press === null || row.press === "answer" ? [] : [{ id: `verb:${row.press}`, title: PRESS_LABEL[row.press], icon: PRESS_ICON[row.press], onSelect: () => { dispatch(row.press as string, { id: row.id }) } }]),
    ...(row.press === "answer" ? [{ id: "verb:answer", title: "Answer", subtitle: "On the desk", icon: "send" as const, onSelect: () => open(row.id) }] : []),
    ...(row.press !== "spec" && row.plate !== "notNow" ? [{ id: "verb:spec", title: row.isSpecced ? "Spec again" : "Spec", icon: "pencil" as const, onSelect: () => { dispatch("spec", { id: row.id }) } }] : []),
    ...(row.press !== "start" && row.whyNot.start.length === 0 && row.plate !== "notNow" ? [{ id: "verb:start", title: "Start", icon: "bolt" as const, onSelect: () => { dispatch("start", { id: row.id }) } }] : []),
    ...(row.draft === null ? [] : [{ id: "verb:discard", title: "Discard the draft", icon: "x" as const, onSelect: () => { dispatch("discard", { id: row.id }) } }]),
    ...(row.session?.running === true && row.press !== "stop" ? [{ id: "verb:stop", title: "Stop", icon: "square" as const, onSelect: () => { dispatch("stop", { id: row.id }) } }] : []),
    ...MOVE_PLATES.filter((plate) => plate !== row.plate).map((plate) => ({ id: `move:${plate}`, title: `Move to ${PLATE_LABEL[plate]}`, subtitle: STATUS_WORD[STATUS_OF_PLATE[plate]], icon: "list" as const, onSelect: () => { dispatch("update", { id: row.id, patch: { status: STATUS_OF_PLATE[plate] } }) } })),
    ...(["up", "down"] as const).flatMap((direction) => {
      const next = step(direction)
      return next === null ? [] : [{ id: `priority:${direction}`, title: `Priority ${direction} · ${PRIORITY_WORD[next]}`, subtitle: `${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[next]}`, icon: (direction === "up" ? "chevron_r" : "chevron_d") as IconName, onSelect: () => { dispatch("update", { id: row.id, patch: { priority: next } }) } }]
    }),
    ...PRIORITIES.filter((priority) => priority !== row.priority).map((priority) => ({ id: `priority:${priority}`, title: `Priority · ${PRIORITY_WORD[priority]}`, icon: "list" as const, onSelect: () => { dispatch("update", { id: row.id, patch: { priority } }) } })),
    row.plate === "notNow"
      ? { id: "verb:unmute", title: "Unmute", icon: "bell_off" as const, onSelect: () => { dispatch("unmute", { id: row.id }) } }
      : { id: "verb:notNow", title: "Not now", subtitle: "Off the page until you unmute it", icon: "bell_off" as const, onSelect: () => { dispatch("notNow", { id: row.id }) } },
    { id: "open:beside", title: "Open beside", icon: "split", onSelect: () => open(row.id, "beside") },
    ...(row.url === null ? [] : [{ id: "open:linear", title: "Open in Linear", icon: "external" as const, onSelect: () => openOutside(row.url as string) }]),
    ...(pr === null ? [] : [{ id: "open:pr", title: `Open ${pr.id}`, icon: "git" as const, onSelect: () => openPr(row) }]),
    { id: "copy:id", title: "Copy id", subtitle: row.id, icon: "type", onSelect: () => copy(row.id) },
  ]
  return rows.filter((entry) => terms.length === 0 || matches(`${entry.title} ${entry.subtitle ?? ""}`, terms))
}
