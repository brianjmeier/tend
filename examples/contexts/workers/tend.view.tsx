import {
  EmptyState,
  Section,
  SessionCard,
  SessionList,
  Stack,
  type RegionProps,
} from "tend/ui"

import type { WorkerCard } from "./types"

type Session = RegionProps<unknown, WorkerCard>["sessions"][number]

const NO_PROJECT = "No project"

/* The strongest state inside a project marks its fold — a folded section
   never hides a fire. */
const strongestTone = (
  members: readonly Session[],
): "warning" | "critical" | undefined =>
  members.some((session) => session.card.context?.tone === "critical")
    ? "critical"
    : members.some((session) => session.card.context?.tone === "warning")
      ? "warning"
      : undefined

/**
 * Workers file under their project's section — the project is a place the
 * worker sits, not a chip it wears. Each section folds to its header;
 * when no worker names a project, the plain list stands (a lone
 * "No project" header would just be noise).
 */
export default function WorkersView({
  sessions,
}: RegionProps<unknown, WorkerCard>) {
  if (sessions.length === 0) {
    return <EmptyState>No assigned tickets.</EmptyState>
  }
  const groups = new Map<string, Session[]>()
  for (const session of sessions) {
    const project = session.card.context?.project ?? NO_PROJECT
    groups.set(project, [...(groups.get(project) ?? []), session])
  }
  if (groups.size === 1 && groups.has(NO_PROJECT)) return <SessionList />
  const sections = [...groups].sort(([left], [right]) =>
    left === NO_PROJECT ? 1 : right === NO_PROJECT ? -1 : 0,
  )
  return (
    <Stack>
      {sections.map(([project, members]) => (
        <Section
          key={project}
          label={project}
          count={members.length}
          tone={strongestTone(members)}
        >
          <SessionList>
            {members.map((session) => (
              <SessionCard key={session.id} session={session} />
            ))}
          </SessionList>
        </Section>
      ))}
    </Stack>
  )
}
