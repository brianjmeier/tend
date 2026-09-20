// draw.ts — the store as the daemon draws it: the rows with what only the draw adds (the refs the builder's session wears, the open ask to Brian, a wait on another party), the switches, the filter, the read's age, and the inbox of rows that need Brian. Imports asks, filters, presentation (types), view, lib/asks.

import { askOnTicket, waitOnTicket } from "./asks"
import { choicesOf, clauseDrawn, type Filters } from "./filters"
import { wordsOf, type Ask } from "./lib/asks"
import type { WornRef } from "./memory"
import type { BacklogDrawLike, DrawnRow } from "./presentation"
import type { Facets } from "./sources/contract"
import type { Store } from "./store"
import { needsYou, type Row } from "./view"

/** A ticket that needs Brian, as the daemon's Inbox lists it. */
export type InboxItem = { id: string; kind: "needs"; title: string; what: string; at: string; unresolved: true; target: { kind: "desk"; key: string } }

const rowAskOf = (asks: readonly Ask[], row: Row): DrawnRow["ask"] => {
  const standing = askOnTicket(asks, row.id)
  if (standing === null) return null
  return { id: standing.id, from: standing.from.kind === "session" ? standing.from.id : "you", question: standing.question, kind: standing.kind, options: standing.options }
}

const rowWaitOf = (asks: readonly Ask[], row: Row): string | null => {
  const standing = waitOnTicket(asks, row.id)
  return standing === null ? null : wordsOf(standing).text
}

const isSameRef = (one: WornRef) => (other: WornRef) => one.kind === other.kind && one.id === other.id
/** Each ref once: what the ticket keeps first, then what its builder's session wears now. */
const wornOnce = (refs: readonly WornRef[]): WornRef[] => refs.filter((ref, index) => refs.findIndex(isSameRef(ref)) === index)

/** What the draw reads beside the store: the filters file, the refs Workers' roster says a builder wears, the source's facets once read, the open asks, and the clock. */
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
  const rows = standing.rows()
  const selected = filters.selected()
  const saved = filters.saved()
  return {
    rows: rows.map((row) => ({ ...row, refs: wornOnce([...row.refs, ...world.refsOf(row.sessions.start?.id ?? null)]), ask: rowAskOf(world.asks, row), wait: rowWaitOf(world.asks, row) })),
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
    inbox: rows
      .filter(needsYou)
      .map((row): InboxItem => ({ id: `ticket:${row.id}`, kind: "needs", title: `${row.id} ${row.title}`, what: row.headline, at: new Date(now()).toISOString(), unresolved: true, target: { kind: "desk", key: row.id } })),
  }
}
