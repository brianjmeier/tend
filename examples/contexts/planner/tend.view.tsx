/**
 * The Planner region, wearing Linear's own grouping.
 *
 * Everything Tend hands this file is generic — sessions, cards, chips, a
 * list. The projects, their names and their order arrive on `data` from
 * `planner.ts`, which got them from the (simulated) tracker: the outside
 * world decides how this region reads, and Tend carries the decision as
 * opaque JSON.
 */

import {
  Board,
  Chip,
  EmptyState,
  PresentationStrip,
  RegionTitle,
  SessionCard,
  SessionList,
  StatusNote,
  useContextView,
} from "tend/ui"

import type { PlannerViewData } from "./planner-view-data"

const groupTitleStyle = {
  margin: "6px 0 -6px",
  color: "var(--muted)",
  fontFamily: "var(--sans)",
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: "0.13em",
  textTransform: "uppercase",
} as const

export default function PlannerView() {
  const { sessions, data } = useContextView()
  const planner = data as PlannerViewData | undefined
  const tickets = planner?.tickets ?? []
  const bySession = new Map(tickets.map((ticket) => [ticket.sessionId, ticket]))

  // The published order first; any project the tickets name beyond it is
  // appended rather than dropped — data and sessions can disagree mid-poll,
  // and the view's job is to show everything it was given once.
  const projectNames = [
    ...(planner?.projects ?? []).map(({ name }) => name),
    ...tickets
      .map(({ project }) => project)
      .filter(
        (project) =>
          !(planner?.projects ?? []).some(({ name }) => name === project),
      ),
  ].filter((name, index, all) => all.indexOf(name) === index)

  const groups = projectNames
    .map((name) => ({
      name,
      members: sessions.filter(
        (session) => bySession.get(session.id)?.project === name,
      ),
    }))
    .filter((group) => group.members.length > 0)

  // A session the planner has not spoken about yet leads, rather than hiding
  // under a grouping it is not in.
  const unplaced = sessions.filter((session) => !bySession.has(session.id))

  return (
    <>
      <header className="context-region__header">
        <RegionTitle>
          <Board />
        </RegionTitle>
        <StatusNote />
      </header>
      <PresentationStrip />
      <SessionList>
        {sessions.length === 0 ? <EmptyState /> : null}
        {unplaced.map((session) => (
          <SessionCard key={session.id} session={session} />
        ))}
        {groups.map((group) => (
          // The list's gap reaches only its direct children, so a group owns
          // the spacing of the cards it wraps — the same 16px the default
          // list uses between rows.
          <div key={group.name} style={{ display: "grid", gap: 16 }}>
            <p style={groupTitleStyle}>
              {group.name} · {group.members.length}
            </p>
            {group.members.map((session) => {
              const ticket = bySession.get(session.id)
              return (
                <SessionCard
                  key={session.id}
                  session={session}
                  trailing={
                    ticket === undefined ? undefined : (
                      <Chip>{ticket.ticket}</Chip>
                    )
                  }
                />
              )
            })}
          </div>
        ))}
      </SessionList>
    </>
  )
}
