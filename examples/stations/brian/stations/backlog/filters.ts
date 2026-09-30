// filters.ts — the saved ⌘K selection: what the source lists, kept in its own file beside the memories. Two filters stand: the one selected now and the one saved as the default (the contract's `DEFAULT_FILTER` until Brian saves one). Imports sources/contract, presentation (the page's clause shape), lib/durable-file. Node only: never import it from a view.

import { isRecord, isStringArray } from "./lib/decode"
import { loadDurableFileSync, saveDurableFileSync } from "./lib/durable-file"
import type { FilterClause, FilterChoices } from "./presentation"
import { DEFAULT_FILTER, STATUSES, type AssigneeChoice, type Clause, type CycleChoice, type Facets, type Filter, type Status } from "./sources/contract"

const VERSION = 1

type File = { version: number; selected: Filter; saved: Filter | null }

const RELATIVE_CYCLES = ["current", "next", "previous", "any"] as const
const NAMED_ASSIGNEES = ["me", "anyone", "unassigned"] as const

const invalid = (path: string): never => { throw new Error(`The filters at ${path} do not read as a saved filter.`) }

const isStatus = (value: unknown): value is Status => typeof value === "string" && (STATUSES as readonly string[]).includes(value)
const isNamedAssignee = (value: unknown): value is (typeof NAMED_ASSIGNEES)[number] => typeof value === "string" && (NAMED_ASSIGNEES as readonly string[]).includes(value)
const isRelativeCycle = (value: unknown): value is (typeof RELATIVE_CYCLES)[number] => typeof value === "string" && (RELATIVE_CYCLES as readonly string[]).includes(value)

const assigneeOf = (value: unknown, path: string): AssigneeChoice => {
  if (isNamedAssignee(value)) return value
  if (isRecord(value) && typeof value.id === "string") return { id: value.id }
  return invalid(path)
}

const cycleOf = (value: unknown, path: string): CycleChoice => {
  if (isRelativeCycle(value)) return value
  if (isRecord(value) && typeof value.number === "number" && Number.isSafeInteger(value.number)) return { number: value.number }
  return invalid(path)
}

const clauseOf = (value: unknown, path: string): Clause => {
  if (!isRecord(value) || !Array.isArray(value.status) || !value.status.every(isStatus) || !isStringArray(value.project)) return invalid(path)
  return { assignee: assigneeOf(value.assignee, path), cycle: cycleOf(value.cycle, path), status: value.status, project: value.project }
}

const filterOf = (value: unknown, path: string): Filter => {
  if (!isRecord(value) || !Array.isArray(value.clauses)) return invalid(path)
  return { clauses: value.clauses.map((clause) => clauseOf(clause, path)) }
}

const decode = (path: string) => (raw: unknown): File => {
  if (!isRecord(raw) || raw.version !== VERSION) return invalid(path)
  return { version: VERSION, selected: filterOf(raw.selected, path), saved: raw.saved === null ? null : filterOf(raw.saved, path) }
}

const isSameFilter = (a: Filter, b: Filter) => JSON.stringify(a) === JSON.stringify(b)

export type Filters = ReturnType<typeof filtersFile>

/** The filters as they stand on disk; every read is the file, every write the whole of it. */
export const filtersFile = (path: string) => {
  const read = (): File => {
    const loaded = loadDurableFileSync<File>(path, { decode: decode(path), missing: () => ({ version: VERSION, selected: DEFAULT_FILTER, saved: null }) })
    if (!loaded.ok) throw loaded.cause
    return loaded.value
  }
  const write = (file: File) => { saveDurableFileSync(path, file) }
  return {
    path,
    /** What the source lists now. */
    selected: (): Filter => read().selected,
    /** The default: the one Brian saved, else the contract's. */
    saved: (): Filter => read().saved ?? DEFAULT_FILTER,
    isDefault: (): boolean => { const file = read(); return isSameFilter(file.selected, file.saved ?? DEFAULT_FILTER) },
    select: (filter: Filter): void => { write({ ...read(), selected: filter }) },
    /** The selection becomes the default. */
    save: (): void => { const file = read(); write({ ...file, saved: file.selected }) },
    /** Back to the default. */
    reset: (): void => { const file = read(); write({ ...file, selected: file.saved ?? DEFAULT_FILTER }) },
  }
}

/* ——— the page's clause shape (presentation.ts) ↔ the contract's ——— */

const assigneeWord = (choice: AssigneeChoice): string => (typeof choice === "string" ? choice : choice.id)
const cycleWord = (choice: CycleChoice): string => (typeof choice === "string" ? choice : String(choice.number))

/** A clause as ⌘K's chips draw it: a facet that narrows nothing — anyone, any — is left out, the shape `clauseChosen` reads back. */
export const clauseDrawn = (clause: Clause): FilterClause => ({
  ...(clause.assignee === "anyone" ? {} : { assignee: assigneeWord(clause.assignee) }),
  ...(clause.cycle === "any" ? {} : { cycle: cycleWord(clause.cycle) }),
  status: clause.status,
  ...(clause.project.length === 0 ? {} : { project: clause.project[0] }),
})

/** The assignee as the page names it: a named choice, else a member's id. */
const assigneeChoiceOf = (word: string): AssigneeChoice => (isNamedAssignee(word) ? word : { id: word })

/** The cycle as the page names it: a relative word, else a cycle's number. */
const cycleChoiceOf = (word: string): CycleChoice => {
  if (isRelativeCycle(word)) return word
  const number = Number(word)
  return { number: Number.isSafeInteger(number) ? number : invalid("the cycle") }
}

/** A clause as the page dispatches it: a facet left out narrows nothing. */
const clauseChosen = (clause: FilterClause): Clause => ({
  assignee: assigneeChoiceOf(clause.assignee ?? "anyone"),
  cycle: cycleChoiceOf(clause.cycle ?? "any"),
  status: clause.status ?? [],
  project: clause.project === undefined ? [] : [clause.project],
})

export const filterChosen = (clauses: readonly FilterClause[]): Filter => ({ clauses: clauses.map(clauseChosen) })

const RELATIVE_OF = [
  { holds: (cycle: Facets["cycles"][number]) => cycle.isCurrent, relative: "current" as const },
  { holds: (cycle: Facets["cycles"][number]) => cycle.isNext, relative: "next" as const },
  { holds: (cycle: Facets["cycles"][number]) => cycle.isPrevious, relative: "previous" as const },
]

/** The source's facets as ⌘K's values. */
export const choicesOf = (facets: Facets): FilterChoices => ({
  assignees: facets.members.filter((member) => !member.isMe).map((member) => ({ id: member.id, name: member.name })),
  cycles: facets.cycles.map((cycle) => {
    const relative = RELATIVE_OF.find((entry) => entry.holds(cycle))?.relative
    return { number: cycle.number, starts: cycle.startsAt, ends: cycle.endsAt, ...(relative === undefined ? {} : { relative }) }
  }),
  projects: facets.projects.map((project) => project.name),
})
