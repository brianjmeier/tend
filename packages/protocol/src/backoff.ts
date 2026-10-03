
export const cappedExponentialDelay = (
  attempt: number,
  baseMs: number,
  factor: number,
  capMs: number,
): number => Math.min(baseMs * factor ** Math.min(Math.max(0, attempt), 1_023), capMs)

export const REOPEN_LADDER_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 16_000]

export const ladderDelay = (ladder: readonly number[], rung: number): number =>
  ladder[Math.min(Math.max(0, rung), ladder.length - 1)] ?? 0
