export const FIX_PHASES = ["fixing", "waiting", "watching", "healthy", "failed-again", "needs-you", "let-go"] as const

export type FixPhase = (typeof FIX_PHASES)[number]

const CLOSED_PHASES: readonly FixPhase[] = ["healthy", "let-go"]

export const isOpen = (fix: { readonly phase: FixPhase }): boolean => !CLOSED_PHASES.includes(fix.phase)
