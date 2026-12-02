import type { ListenerDeclaration, Outcome } from "tend"

export const ASKING_LOOK_MS = 5 * 60_000

const SETTLED: Outcome = { kind: "settled" }

export const asking: ListenerDeclaration<true> = { id: "askReviewers", every: ASKING_LOOK_MS, when: async () => null, then: async () => SETTLED }
