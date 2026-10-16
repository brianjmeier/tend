export type FixPhase = "fixing" | "waiting" | "watching" | "healthy" | "failed-again" | "needs-you" | "let-go"

const CLOSED_PHASES: readonly FixPhase[] = ["healthy", "let-go"]

export const isOpen = (fix: { readonly phase: FixPhase }): boolean => !CLOSED_PHASES.includes(fix.phase)
