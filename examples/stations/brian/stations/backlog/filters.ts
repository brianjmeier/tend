
import { isRecord } from "./lib/decode"
import { loadDurableFileSync, saveDurableFileSync } from "./lib/durable-file"
import { engineFor } from "./lib/rules-engine/table"
import type { FilterClause, FilterChoices } from "./presentation"
import { DEFAULT_FILTER, STATUSES, type AssigneeChoice, type Clause, type CycleChoice, type Facets, type Filter, type ProjectChoice, type Status } from "./sources/contract"

const VERSION = 2

type File = { version: typeof VERSION; scope: Filter }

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

const isProjectChoice = (value: unknown): value is ProjectChoice => typeof value === "string" || (isRecord(value) && typeof value.id === "string")

const clauseOf = (value: unknown, path: string): Clause => {
  if (!isRecord(value) || !Array.isArray(value.status) || !value.status.every(isStatus) || !Array.isArray(value.project) || !value.project.every(isProjectChoice)) return invalid(path)
  return { assignee: assigneeOf(value.assignee, path), cycle: cycleOf(value.cycle, path), status: value.status, project: value.project }
}

const filterOf = (value: unknown, path: string): Filter => {
  if (!isRecord(value) || !Array.isArray(value.clauses)) return invalid(path)
  return { clauses: value.clauses.map((clause) => clauseOf(clause, path)) }
}

const decode = (path: string) => (raw: unknown): File => {
  if (isRecord(raw) && raw.version === VERSION) return { version: VERSION, scope: filterOf(raw.scope, path) }
  if (isRecord(raw) && raw.version === 1) return { version: VERSION, scope: filterOf(raw.selected, path) }
  return invalid(path)
}

export type TicketScope = ReturnType<typeof ticketScopeFile>

export const ticketScopeFile = (path: string) => {
  const write = (scope: Filter) => { saveDurableFileSync(path, { version: VERSION, scope }) }
  const read = (): Filter => {
    const loaded = loadDurableFileSync<File & { reshaped: boolean }>(path, {
      decode: (raw) => ({ ...decode(path)(raw), reshaped: !isRecord(raw) || raw.version !== VERSION }),
      missing: () => ({ version: VERSION, scope: DEFAULT_FILTER, reshaped: false }),
    })
    if (!loaded.ok) throw loaded.cause
    if (loaded.value.reshaped) write(loaded.value.scope)
    return loaded.value.scope
  }
  return { path, scope: read, choose: write }
}


const assigneeWord = (choice: AssigneeChoice): string => (typeof choice === "string" ? choice : choice.id)
const cycleWord = (choice: CycleChoice): string => (typeof choice === "string" ? choice : String(choice.number))
const projectWord = (choice: ProjectChoice): string => (typeof choice === "string" ? choice : choice.id)

export const clauseDrawn = (clause: Clause): FilterClause => ({
  ...(clause.assignee === "anyone" ? {} : { assignee: assigneeWord(clause.assignee) }),
  ...(clause.cycle === "any" ? {} : { cycle: cycleWord(clause.cycle) }),
  status: clause.status,
  ...(clause.project.length === 0 ? {} : { project: projectWord(clause.project[0]!) }),
})

const assigneeChoiceOf = (word: string): AssigneeChoice => (isNamedAssignee(word) ? word : { id: word })

const cycleChoiceOf = (word: string): CycleChoice => {
  if (isRelativeCycle(word)) return word
  const number = Number(word)
  return { number: Number.isSafeInteger(number) ? number : invalid("the cycle") }
}

const projectChoiceOf = (word: string, known: readonly { id: string }[]): ProjectChoice => (known.some((project) => project.id === word) ? { id: word } : word)

const clauseChosen = (known: readonly { id: string }[]) => (clause: FilterClause): Clause => ({
  assignee: assigneeChoiceOf(clause.assignee ?? "anyone"),
  cycle: cycleChoiceOf(clause.cycle ?? "any"),
  status: clause.status ?? [],
  project: clause.project === undefined ? [] : [projectChoiceOf(clause.project, known)],
})

export const filterChosen = (clauses: readonly FilterClause[], known: readonly { id: string }[]): Filter => ({ clauses: clauses.map(clauseChosen(known)) })

const cycles = engineFor<Facets["cycles"][number]>()
const RELATIVE = cycles.table<"current" | "next" | "previous" | null>([
  cycles.branch("current", [cycles.check("isCurrent", "not the current cycle", (cycle) => cycle.isCurrent)], () => "current"),
  cycles.branch("next", [cycles.check("isNext", "not the next cycle", (cycle) => cycle.isNext)], () => "next"),
  cycles.branch("previous", [cycles.check("isPrevious", "not the previous cycle", (cycle) => cycle.isPrevious)], () => "previous"),
], cycles.otherwise("other", () => null))

export const choicesOf = (facets: Facets): FilterChoices => ({
  assignees: facets.members.filter((member) => !member.isMe).map((member) => ({ id: member.id, name: member.name })),
  cycles: facets.cycles.map((cycle) => {
    const relative = cycles.show(RELATIVE, cycle).value
    return { number: cycle.number, starts: cycle.startsAt, ends: cycle.endsAt, ...(relative === null ? {} : { relative }) }
  }),
  projects: facets.projects.map((project) => ({ id: project.id, name: project.name })),
})
