import {
  EmptyState,
  GroupedSections,
  SessionCard,
  type RegionProps,
} from "tend/ui"

import type { WorkerCard } from "./types"

/**
 * Workers file under their project's section — the project is a place the
 * worker sits, not a chip it wears. Each section folds to its plate, the
 * strongest state inside marking the fold; when no worker names a project,
 * the plain list stands (a lone "No project" header would just be noise).
 */
export default function WorkersView({
  sessions,
}: RegionProps<unknown, WorkerCard>) {
  if (sessions.length === 0) {
    return <EmptyState>No assigned tickets.</EmptyState>
  }
  return (
    <GroupedSections
      items={sessions}
      groupOf={(session) => session.card.context?.project}
      ungrouped="No project"
      row={(session) => <SessionCard key={session.id} session={session} />}
      toneOf={(session) => session.card.context?.tone}
    />
  )
}
