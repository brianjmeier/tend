import type { Phase } from "./daemon-runtime"

export const SHUTDOWN_GRACE_MS = 5_000

const SLICES = { services: 6, hosting: 5, sessions: 5, merger: 1, writer: 2, endpoints: 1 } as const
const SLICE_MS = SHUTDOWN_GRACE_MS / Object.values(SLICES).reduce((total, slices) => total + slices, 0)

export const PHASE_BUDGET_MS: Readonly<Record<Phase, number>> = {
  services: SLICES.services * SLICE_MS,
  hosting: SLICES.hosting * SLICE_MS,
  sessions: SLICES.sessions * SLICE_MS,
  merger: SLICES.merger * SLICE_MS,
  writer: SLICES.writer * SLICE_MS,
}

export const OWNER_STOP_BOUND_MS = (Math.min(SLICES.services, SLICES.hosting, SLICES.sessions) - 1) * SLICE_MS
