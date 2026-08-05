import { EmptyState, SessionList, type RegionProps } from "tend/ui"

import type { WorkerCard } from "./types"

export default function WorkersView({
  sessions,
}: RegionProps<unknown, WorkerCard>) {
  return sessions.length === 0 ? (
    <EmptyState>No assigned tickets.</EmptyState>
  ) : (
    <SessionList />
  )
}
