import { useState } from "react"
import {
  Chip,
  EmptyState,
  SessionList,
  type RegionProps,
} from "tend/ui"

import type { LinearTicket, PlannerRegion } from "./types"

const groupStyle = {
  display: "grid",
  gap: 12,
} as const

const groupTitleStyle = {
  margin: 0,
  color: "var(--muted)",
  fontFamily: "var(--sans)",
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: "0.13em",
  textTransform: "uppercase",
} as const

function PlanButton({
  ticket,
  dispatch,
}: {
  ticket: LinearTicket
  dispatch: RegionProps["dispatch"]
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <span style={{ display: "grid", gap: 4 }}>
      <button
        className="artifact-action"
        type="button"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          setPending(true)
          setError(undefined)
          void dispatch("plan", { identifier: ticket.identifier }).then(
            () => setPending(false),
            (failure) => {
              setPending(false)
              setError(
                failure instanceof Error ? failure.message : String(failure),
              )
            },
          )
        }}
      >
        Plan
      </button>
      {error === undefined ? null : <span role="alert">{error}</span>}
    </span>
  )
}

export default function PlannerView({
  draw,
  sessions,
  dispatch,
}: RegionProps<PlannerRegion>) {
  const tickets = draw?.tickets ?? []
  const groups = new Map<string | null, LinearTicket[]>()
  for (const ticket of tickets) {
    const project = ticket.project
    groups.set(project, [...(groups.get(project) ?? []), ticket])
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {tickets.length === 0 ? (
        <EmptyState>No assigned tickets.</EmptyState>
      ) : (
        [...groups].map(([project, members]) => (
          <section key={project === null ? "no-project" : `project:${project}`} style={groupStyle}>
            <p style={groupTitleStyle}>{project ?? "No project"}</p>
            {members.map((ticket) => (
              <article
                className="session-card"
                key={ticket.identifier}
                style={{ cursor: "default" }}
              >
                <span className="session-card__body">
                  <span className="session-card__title">{ticket.title}</span>
                  <Chip>{ticket.identifier}</Chip>
                </span>
                <PlanButton ticket={ticket} dispatch={dispatch} />
                <a
                  className="artifact-action"
                  href={ticket.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Linear ↗
                </a>
              </article>
            ))}
          </section>
        ))
      )}
      {sessions.length === 0 ? null : <SessionList />}
    </div>
  )
}
