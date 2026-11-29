import { at, decodeWith, list, struct, TendyId as TendyIdCodec, text, union, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import type { CallOutcome, RecentCall } from "../../../../packages/tend/src/ports"
import type { Report } from "../scope/task"
import type { PartKey, Writer } from "../state/index"
import type { Timers } from "../../../../packages/world/src/index"
import { partKey } from "./stores"

export const RECENT_CALLS = partKey(["runtime", "calls"])

export const CALLS_PER_TENDY = 20

export const CALL_NAME_MAX_BYTES = 128

export const OUTCOME_WORDS_MAX_BYTES = 512

export const CALLS_KEPT_MAX_BYTES = 64 * 1024

export const CALLS_WRITTEN_EVERY_MS = 5_000

type KeptTendyCalls = { readonly tendy: TendyId; readonly calls: readonly RecentCall[] }

const callOutcomeCodec = union<CallOutcome>({
  done: {},
  queued: { waitsFor: text },
  refused: { why: text },
  failed: { why: text },
})

const recentCallCodec = struct<RecentCall>({ call: text, at, outcome: callOutcomeCodec })

const keptTendyCallsCodec = list(struct<KeptTendyCalls>({ tendy: TendyIdCodec, calls: list(recentCallCodec) }))

const encoder = new TextEncoder()

const utf8Bytes = (value: string): number => encoder.encode(value).byteLength

const keptWithin = (words: string, bound: number, tooLong: (bytes: number) => string): string => (utf8Bytes(words) <= bound ? words : tooLong(utf8Bytes(words)))

const tooLongWords = (bytes: number): string => `the words were ${bytes} bytes long, more than the ${OUTCOME_WORDS_MAX_BYTES} bytes kept for them, so they were not kept`

const tooLongName = (bytes: number): string => `the call's name was ${bytes} bytes long, more than the ${CALL_NAME_MAX_BYTES} bytes kept for it, so it was not kept`

const boundedOutcome = (outcome: CallOutcome): CallOutcome => {
  if (outcome.kind === "done") return outcome
  if (outcome.kind === "queued") return { kind: "queued", waitsFor: keptWithin(outcome.waitsFor, OUTCOME_WORDS_MAX_BYTES, tooLongWords) }
  return { kind: outcome.kind, why: keptWithin(outcome.why, OUTCOME_WORDS_MAX_BYTES, tooLongWords) }
}

const boundedCall = (entry: RecentCall): RecentCall => ({
  call: keptWithin(entry.call, CALL_NAME_MAX_BYTES, tooLongName),
  at: entry.at,
  outcome: boundedOutcome(entry.outcome),
})

const trimmedToBounds = (entries: readonly KeptTendyCalls[]): KeptTendyCalls[] => {
  const next: KeptTendyCalls[] = entries
    .map((one) => ({ tendy: one.tendy, calls: one.calls.map(boundedCall).slice(-CALLS_PER_TENDY) }))
    .filter((one) => one.calls.length > 0)
  while (next.length > 0 && utf8Bytes(JSON.stringify(next)) > CALLS_KEPT_MAX_BYTES) {
    const first = next[0]!
    if (first.calls.length <= 1) next.shift()
    else next[0] = { tendy: first.tendy, calls: first.calls.slice(1) }
  }
  return next
}

export type RecentCalls = {
  of(tendy: TendyId): readonly RecentCall[]
  record(tendy: TendyId, entry: RecentCall): void
  end(): Promise<void>
}

const callsOf = (kept: readonly KeptTendyCalls[], tendy: TendyId): readonly RecentCall[] => kept.filter((one) => one.tendy === tendy).flatMap((one) => one.calls)

type Due = { readonly kind: "written" } | { readonly kind: "due"; readonly timer: unknown }

export const openRecentCalls = (writer: Writer, timers: Timers, listed: (tendy: TendyId) => boolean, report: Report): RecentCalls => {
  const keptOf = (part: Json | null): KeptTendyCalls[] => {
    if (part === null) return []
    const read = decodeWith(keptTendyCallsCodec, part)
    if (read.kind === "decoded") return trimmedToBounds(read.value)
    report(`the recent calls kept at ${RECENT_CALLS} do not read, so the call tail starts empty`, new Error(read.why))
    return []
  }
  let kept = keptOf(writer.doc().part(RECENT_CALLS))
  let due: Due = { kind: "written" }

  const write = (): Promise<void> => {
    due = { kind: "written" }
    kept = kept.filter((one) => listed(one.tendy))
    return writer
      .commit(() => new Map<PartKey, Json | null>([[RECENT_CALLS, kept.length === 0 ? null : (kept as unknown as Json)]]))
      .then(
        () => undefined,
        (error: unknown) => report("the last calls of the Tendies were not kept in this daemon's state, so a restart does not list them", error),
      )
  }

  return {
    of: (tendy) => callsOf(kept, tendy),
    record: (tendy, entry) => {
      const others = kept.filter((one) => one.tendy !== tendy)
      kept = trimmedToBounds([...others, { tendy, calls: [...callsOf(kept, tendy), boundedCall(entry)] }])
      if (due.kind === "written") due = { kind: "due", timer: timers.setTimeout(() => void write(), CALLS_WRITTEN_EVERY_MS) }
    },
    end: async () => {
      if (due.kind === "written") return
      timers.clearTimeout(due.timer)
      await write()
    },
  }
}
