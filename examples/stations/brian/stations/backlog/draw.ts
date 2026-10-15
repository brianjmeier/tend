
import { askOnTicket, waitOnTicket } from "./asks"
import { choicesOf, clauseDrawn, type Filters } from "./filters"
import { wordsOf, type Ask } from "./lib/asks"
import { isSameRef } from "./lib/lanes/memory"
import type { WornRef } from "./memory"
import { projectFiled, projectIndexOfTickets, projectsNamed } from "./lib/projects"
import type { BacklogDrawLike, DrawnRow } from "./presentation"
import type { Facets } from "./sources/contract"
import type { Store } from "./store"
import type { Row } from "./view"

const rowAskOf = (asks: readonly Ask[], row: Row): DrawnRow["ask"] => {
  const standing = askOnTicket(asks, row.id)
  if (standing === null) return null
  return { id: standing.id, from: standing.from.kind === "session" ? standing.from.id : "you", question: standing.question, kind: standing.kind, options: standing.options }
}

const rowWaitOf = (asks: readonly Ask[], row: Row): string | null => {
  const standing = waitOnTicket(asks, row.id)
  return standing === null ? null : wordsOf(standing).text
}

const wornOnce = (refs: readonly WornRef[]): WornRef[] => refs.filter((ref, index) => refs.findIndex((other) => isSameRef(ref, other)) === index)

export type DrawWorld = {
  filters: Filters
  refsOf: (sessionId: string | null) => WornRef[]
  facets: Facets | null
  asks: readonly Ask[]
  now: () => number
}

export const backlogDrawOf = (standing: Store, world: DrawWorld): BacklogDrawLike => {
  const { filters, facets, now } = world
  const state = standing.read()
  const known = facets?.projects ?? []
  const read = standing.rows()
  const index = projectIndexOfTickets(known, read.flatMap((row) => (row.project === null ? [] : [[row.id, row.project] as const])))
  const rows = read.map((row) => {
    const refs = wornOnce([...row.refs, ...world.refsOf(row.sessions.start?.id ?? null)])
    return { ...row, refs, project: projectFiled(index, { refs, ticket: row.id }) }
  })
  const selected = filters.selected()
  const saved = filters.saved()
  return {
    rows: rows.map((row) => ({ ...row, ask: rowAskOf(world.asks, row), wait: rowWaitOf(world.asks, row) })),
    projects: projectsNamed(known, rows.map((row) => row.project)),
    switches: state.switches,
    sources: [standing.io.tickets.name],
    filter: {
      current: selected.clauses.map(clauseDrawn),
      saved: saved.clauses.map(clauseDrawn),
      isDefault: filters.isDefault(),
      ...(facets === null ? {} : { choices: choicesOf(facets) }),
      listed: rows.length,
      cost: null,
    },
    readAge: state.refreshedAt === 0 ? null : now() - state.refreshedAt,
    restingUntil: standing.restingUntil(),
    unreadable: null,
  }
}
