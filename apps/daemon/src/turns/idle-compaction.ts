export const IDLE_COMPACTION_MIN_TOKENS = 200_000

export const IDLE_COMPACTION_LEAD_MS = 2 * 60_000

export const IDLE_COMPACTION_NOTE = "Compacting while idle, before the prompt cache expires, so the next message does not reread the whole conversation uncached."

export type CacheKept = { readonly until: number; readonly context: number }

export const idleCompactionAt = (kept: CacheKept | null, now: number): number | null => {
  if (kept === null || kept.context < IDLE_COMPACTION_MIN_TOKENS || now >= kept.until) return null
  return Math.max(now, kept.until - IDLE_COMPACTION_LEAD_MS)
}
