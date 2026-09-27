// Day's durable calendar writes are explicit API calls. The block ID encodes
// to a Google-safe event ID, so replaying a queued write addresses the same row.
import type { ManagedCommandRunner } from "../lib/managed-command"
import type { CalendarWrite } from "./outbox"
import { titleOf } from "../block"

const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events"
const TIMEOUT_MS = 20_000
const chars = "0123456789abcdefghijklmnopqrstuv"

/** Injective base32hex encoding; Google event IDs allow exactly this alphabet. */
export const googleEventIdForBlock = (blockId: string): string => {
  const bytes = new TextEncoder().encode(blockId)
  let bits = 0
  let value = 0
  let encoded = "tend"
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      encoded += chars[(value >>> bits) & 31]
    }
  }
  if (bits > 0) encoded += chars[(value << (5 - bits)) & 31]
  return encoded
}

const statusOf = (result: { stdout: string; stderr: string }): number | undefined => {
  const match = result.stderr.match(/\b(?:HTTP|error|status(?: code)?)\s*[:=]?\s*(400|401|403|404|409|410|412|429|5\d\d)\b/i)
  return match === null ? undefined : Number(match[1])
}
type Invocation = { ok: true } | { ok: false; status?: number }

const eventOf = (write: CalendarWrite, id: string) => ({
  id,
  summary: titleOf(write.block.name),
  description: [write.block.reason, write.block.repository].filter(Boolean).join(" · "),
  start: { dateTime: new Date(write.block.start).toISOString() },
  end: { dateTime: new Date(write.block.end).toISOString() },
  extendedProperties: { private: { tendBlockId: write.blockId, tendWriteId: write.id } },
})

export type CalendarWriteCall = (write: CalendarWrite) => Promise<void>
export type GogCalendarWrites = {
  blockCut: (block: CalendarWrite["block"], write: CalendarWrite) => Promise<void>
  blockMoved: (block: CalendarWrite["block"], write: CalendarWrite) => Promise<void>
  blockDropped: (block: CalendarWrite["block"], write: CalendarWrite) => Promise<void>
}

/** Fixed-method writer for queued cut/move/drop intentions. Error messages
 * never include command output, which may carry credentials or calendar data. */
export const createGogCalendarWriter = (options: { runner: ManagedCommandRunner; account: string; calendarId: string; executable?: string }): CalendarWriteCall => {
  const invoke = async (write: CalendarWrite, method: "insert" | "update" | "delete"): Promise<Invocation> => {
    const eventId = googleEventIdForBlock(write.blockId)
    const argv = [
      options.executable ?? "gog", "--account", options.account, "--no-input", "--json",
      "api", "call", "calendar", "v3", `calendar.events.${method}`,
      "--allow-write", "--force", "--scope", WRITE_SCOPE,
      "--params", JSON.stringify({ calendarId: options.calendarId, ...(method === "insert" ? {} : { eventId }) }),
      ...(method === "delete" ? [] : ["--body", JSON.stringify(eventOf(write, eventId))]),
    ]
    let result
    try { result = await options.runner.run(argv, { timeoutMs: TIMEOUT_MS, source: "day-calendar-write" }) }
    catch { throw new Error("gog could not write Google Calendar.") }
    if (result.exitCode === 0) return { ok: true }
    const status = statusOf(result)
    return { ok: false, ...(status === undefined ? {} : { status }) }
  }

  return async (write) => {
    if (!options.account.trim() || !options.calendarId.trim()) throw new Error("Day needs a Google account and calendar for gog.")
    if (write.blockId !== write.block.id || !write.id.trim()) throw new Error("Day's queued calendar write is malformed.")
    if (write.kind === "blockDropped") {
      const status = await invoke(write, "delete")
      if (status.ok || status.status === 404 || status.status === 410) return
      throw new Error("gog could not write Google Calendar.")
    }
    if (write.kind === "blockMoved") {
      const status = await invoke(write, "update")
      if (!status.ok) throw new Error("gog could not write Google Calendar.")
      return
    }
    const status = await invoke(write, "insert")
    if (status.ok) return
    // A previous insert may have committed before Day observed its result.
    // Google's duplicate-ID response identifies that exact stable resource.
    if (status.status === 409) {
      const updateStatus = await invoke(write, "update")
      if (updateStatus.ok) return
    }
    throw new Error("gog could not write Google Calendar.")
  }
}

/** Shape consumed by Day's existing calendar seam. */
export const createGogCalendarWrites = (options: Parameters<typeof createGogCalendarWriter>[0]): GogCalendarWrites => {
  const write = createGogCalendarWriter(options)
  return {
    blockCut: (_block, queued) => write(queued),
    blockMoved: (_block, queued) => write(queued),
    blockDropped: (_block, queued) => write(queued),
  }
}
