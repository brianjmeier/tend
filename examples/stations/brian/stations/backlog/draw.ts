
import { waitOnTicket } from "./asks"
import { choicesOf, clauseDrawn, type TicketScope } from "./filters"
import { wordsOf, type Ask } from "./lib/asks"
import { isSameRef } from "./lib/same-ref"
import type { WornRef } from "./memory"
import { projectFiled, projectIndexOfTickets, projectsNamed } from "./lib/projects"
import type { BacklogDrawLike, DrawnRow } from "./presentation"
import type { Facets } from "./sources/contract"
import type { QueueDraw } from "./follow-up-queue"
import type { Store } from "./store"
import type { Row } from "./view"

const rowWaitOf = (asks: readonly Ask[], row: Row): string | null => {
  const standing = waitOnTicket(asks, row.id)
  return standing === null ? null : wordsOf(standing).text
}

const wornOnce = (refs: readonly WornRef[]): WornRef[] => refs.filter((ref, index) => refs.findIndex((other) => isSameRef(ref, other)) === index)

export type DrawWorld = {
  filters: TicketScope
  refsOf: (sessionId: string | null) => WornRef[]
  facets: Facets | null
  asks: readonly Ask[]
  leads: ReadonlyMap<string, string>
  followUps: QueueDraw | null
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
    return { ...row, refs, project: row.project ?? projectFiled(index, { refs, ticket: null }) }
  })
  const scope = filters.scope()
  return {
    rows: rows.map((row) => ({ ...row, wait: rowWaitOf(world.asks, row) })),
    projects: projectsNamed(known, rows),
    switches: state.switches,
    sources: [standing.io.tickets.name],
    filter: {
      current: scope.clauses.map(clauseDrawn),
      ...(facets === null ? {} : { choices: choicesOf(facets) }),
      listed: rows.length,
      cost: null,
    },
    readAge: state.refreshedAt === 0 ? null : now() - state.refreshedAt,
    restingUntil: standing.restingUntil(),
    leads: Object.fromEntries(world.leads),
    unreadable: null,
    ...(world.followUps === null ? {} : { followUps: world.followUps }),
  }
}
