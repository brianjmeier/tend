/** Pi's compaction lifecycle, shared by snapshot reduction and live progress.
 * Manual compaction exposes idle before notifying listeners; automatic
 * compaction remains inside a turn until the agent settles. */
export function compactionStatus(event: { type?: unknown; reason?: unknown }): "compacting" | "idle" | "running" | undefined {
  if (event.type === "compaction_start") return "compacting"
  if (event.type === "compaction_end") return event.reason === "manual" ? "idle" : "running"
  return undefined
}
