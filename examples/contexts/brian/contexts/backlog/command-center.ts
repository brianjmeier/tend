// command-center.ts — the Backlog's own ⌘K (opened by the Filters press, `/` and the catalog's `Filter…` row): Needs you · Filters · This ticket · Page · Jump to, typing narrowing every section, a filter word opening its values inline, every filter choice a `filters` dispatch the daemon saves. Imports presentation, priority, sources/contract, lib/search-fields. Safe in a view bundle.

import type { CommandCenterItem, CommandCenterMode, CommandCenterSection, IconName } from "tend/kit"

import { searchTerms, searchText } from "./lib/search-fields"
import { assigneeWord, FACETS, NOT_DONE, PLATE_LABEL, PRESS_LABEL, PRIORITY_WORD, prRefOf, stateOf, statusWordsOf, STATUS_OF_PLATE, STATUS_WORD, ticketName, type BacklogDrawLike, type DrawnRow, type Facet, type FilterClause, type FilterState } from "./presentation"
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

/** Every clause takes the choice — the filter stays an OR of the same AND groups, each narrowed the same way; an empty filter grows its first clause. */
export const chosen = (clauses: readonly FilterClause[], facet: Facet, value: string): FilterClause[] =>
  (clauses.length === 0 ? [{}] : clauses).map((clause) => withFacet(clause, facet, value))

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

const FACET_WORD: Readonly<Record<Facet, (value: string | readonly Status[]) => string>> = {
  assignee: (value) => assigneeWord(String(value)),
  cycle: (value) => capitalized(String(value)),
  status: (value) => statusWordsOf(value as readonly Status[]),
  project: (value) => String(value),
}

/** What the facet stands at, as its row's subtitle: the first clause's value in the chip's words. */
const facetValue = (filter: FilterState, facet: Facet): string | undefined => {
  const first = filter.current.map((clause) => clause[facet]).find((value) => value !== undefined)
  return first === undefined ? undefined : FACET_WORD[facet](first)
}

const isChosen = (filter: FilterState, facet: Facet, value: string): boolean =>
  filter.current.some((clause) => {
    const held = clause[facet]
    return Array.isArray(held) ? (held as readonly string[]).includes(value) : held === value
  })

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

  const choose = (facet: Facet, value: string): CommandCenterMode => {
    dispatch("filters", { clauses: chosen(filter.current, facet, value) })
    return backlogCommandCenter({ ...options, query: "" })
  }

  const valueRows = (facet: Facet, terms: readonly string[]): CommandCenterItem[] =>
    CHOICES[facet](filter)
      .filter((choice) => terms.length === 0 || matches(`${choice.title} ${choice.subtitle ?? ""}`, terms))
      .map((choice) => ({
        id: `${facet}:${choice.value}`, title: choice.title, ...(choice.subtitle === undefined ? {} : { subtitle: choice.subtitle }), icon: FACET_ICON[facet],
        checked: isChosen(filter, facet, choice.value),
        onSelect: () => choose(facet, choice.value),
      }))

  const facetMode = (facet: Facet): CommandCenterMode => ({
    title: `Filter by ${facet}`,
    placeholder: `${FACET_LABEL[facet]}…`,
    search: (text) => [{ label: FACET_LABEL[facet], rows: valueRows(facet, searchTerms(text)) }],
  })

  const facetRows = (terms: readonly string[]): CommandCenterItem[] =>
    FACETS.filter((facet) => terms.length === 0 || matches(FACET_LABEL[facet], terms)).map((facet) => ({
      id: `filter:${facet}`, title: FACET_LABEL[facet], subtitle: facetValue(filter, facet) ?? "Any", icon: FACET_ICON[facet],
      onSelect: () => facetMode(facet),
    }))

  const filterRows = (terms: readonly string[]): CommandCenterItem[] => {
    const [word, ...rest] = terms
    const facet = FACETS.find((candidate) => candidate === word)
    return facet === undefined ? facetRows(terms) : valueRows(facet, rest)
  }

  const needsRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => stateOf(row) === "needs" && (terms.length === 0 || matches(`${ticketName(row)} ${row.headline}`, terms))).map((row) => ({
      id: `needs:${row.id}`, title: ticketName(row), subtitle: row.headline, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const jumpRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => terms.length === 0 || matches(`${ticketName(row)} ${row.project ?? ""} ${PLATE_LABEL[row.plate]}`, terms)).map((row) => ({
      id: `jump:${row.id}`, title: ticketName(row), subtitle: `${PLATE_LABEL[row.plate]} · ${row.headline}`, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const pageRows = (terms: readonly string[]): CommandCenterItem[] => {
    const rows: CommandCenterItem[] = [
      ...(["speccing", "starting"] as const).flatMap((name) => (["off", "ask", "auto"] as const).map((mode) => ({
        id: `${name}:${mode}`, title: `${name === "speccing" ? "Spec" : "Start"} lane · ${mode}`, icon: (name === "speccing" ? "pencil" : "bolt") as IconName,
        checked: draw.switches[name] === mode,
        onSelect: () => { dispatch("setSwitch", { name, mode }) },
      }))),
      { id: "refresh", title: "Refresh", icon: "refresh", onSelect: () => { dispatch("refresh", {}) } },
      { id: "fold:later", title: folds.later ? "Unfold Later" : "Fold Later", icon: "chevron_d", onSelect: () => { fold("later") } },
      { id: "fold:notNow", title: folds.notNow ? "Unfold Not now" : "Fold Not now", icon: "chevron_d", onSelect: () => { fold("notNow") } },
      { id: "filters:save", title: "Save as default", subtitle: filter.isDefault ? "This is the default" : "Make this filter the one the Backlog opens on", icon: "check", disabled: filter.isDefault, onSelect: () => { dispatch("filters", { saveAsDefault: true }) } },
      { id: "filters:reset", title: "Reset filters", subtitle: "Back to the saved default", icon: "x", disabled: filter.isDefault, onSelect: () => { dispatch("filters", { reset: true }) } },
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
        { label: "Filters", rows: filterRows(terms) },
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

const PRESS_ICON: Readonly<Record<NonNullable<DrawnRow["press"]>, IconName>> = { spec: "pencil", start: "bolt", go: "play", answer: "send", post: "send", stop: "square", unmute: "bell_off" }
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
