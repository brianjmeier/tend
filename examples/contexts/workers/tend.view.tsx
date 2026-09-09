export { presentWorkers as present } from "@ui/delegated-presentation"
import { EmptyState, Plate, useContextView, type RegionProps } from "tend/kit"
import { nestLive, SessionRows } from "@ui/session-rows"

import type { WorkerCard } from "./types"

/**
 * Workers file under their project's plate — the project is a place the
 * worker sits, not a chip it wears; when no worker names a project, the
 * plain list stands (a lone "No project" plate would just be noise).
 *
 * A live child rides under its supervisor as 'N inside' (ledger 119 a /
 * 280) — it is no row of its own here, and no plate counts it; a returned
 * one has left the tree and files under its own project.
 */
export default function WorkersView({ sessions, stage }: RegionProps<unknown, WorkerCard>) {
  const { top, inside } = nestLive(sessions, useContextView().presentation?.relatedSessions)
  if (sessions.length === 0) return <EmptyState icon="users">No assigned tickets</EmptyState>
  const projects = [...new Set(top.map((session) => session.card.context?.project).filter((project): project is string => project !== undefined))]
  if (projects.length === 0) {
    return (
      <div className="px-2 pb-2 pt-1">
        <SessionRows sessions={top} inside={inside} stage={stage} />
      </div>
    )
  }
  const groups = [...projects.map((project) => [project, top.filter((session) => session.card.context?.project === project)] as const), ["No project", top.filter((session) => session.card.context?.project === undefined)] as const].filter(([, rows]) => rows.length > 0)
  return (
    <div className="px-2 pb-2 pt-1">
      {groups.map(([label, rows]) => (
        <div key={label} data-plate={label}>
          <Plate label={label} count={rows.length} />
          <SessionRows sessions={rows} inside={inside} stage={stage} />
        </div>
      ))}
    </div>
  )
}
