/**
 * The daemon's process-local trace capture (TEL-01): a bounded ring of
 * trace records (packages/protocol trace-record.ts) that producers write
 * synchronously and the local viewer reads. It owns nothing but memory,
 * awaits nothing, and never throws into a producer: a malformed or
 * content-carrying record is refused and counted, a full ring lets its
 * oldest record go and counts the loss, so a gap can never pass for a quiet
 * run. Disposal hands whatever is buffered to the owner's `drained` seam and
 * closes the ring; sinks, settings and inspection routes come with TEL-03.
 */

import {
  decodeTraceRecord,
  TRACE_RECORD_BYTE_LIMIT,
  type TraceDropReason,
  type TraceRecordV1,
} from "../../../../packages/protocol/src/trace-record"
import type { DaemonScope } from "./daemon-runtime"

export type TraceCaptureDropReason = TraceDropReason | "capacity" | "closed"
export type TraceCaptureView = {
  /** Oldest first; a fresh array each read. */
  readonly records: readonly TraceRecordV1[]
  readonly bytes: number
  readonly capacity: number
  readonly byteLimit: number
  /** Process-local totals since the capture opened; a drain keeps them. */
  readonly dropped: Readonly<Record<TraceCaptureDropReason, number>>
}
export type TraceCapture = {
  /** Synchronous and total: decodes, redacts, evicts, counts — never throws. */
  record(value: unknown): void
  read(): TraceCaptureView
  /** Read and empty the ring; the drop totals stay. */
  drain(): TraceCaptureView
}

export const TRACE_CAPTURE_CAPACITY = 2048
export const TRACE_CAPTURE_BYTE_LIMIT = 512 * 1024

export const createTraceCapture = (options: {
  scope: DaemonScope
  capacity?: number
  byteLimit?: number
  /** Receives the final drain at disposal. */
  drained?: (view: TraceCaptureView) => void
}): TraceCapture => {
  const capacity = Math.max(1, Math.floor(options.capacity ?? TRACE_CAPTURE_CAPACITY))
  // One well-formed record must always fit, or the ring could hold nothing.
  const byteLimit = Math.max(TRACE_RECORD_BYTE_LIMIT, Math.floor(options.byteLimit ?? TRACE_CAPTURE_BYTE_LIMIT))
  const ring: Array<{ record: TraceRecordV1; bytes: number } | undefined> = new Array(capacity)
  let head = 0
  let length = 0
  let bytes = 0
  let closed = false
  const dropped: Record<TraceCaptureDropReason, number> = {
    invalid: 0,
    "unsupported-version": 0,
    oversized: 0,
    "forbidden-key": 0,
    capacity: 0,
    closed: 0,
  }
  const count = (reason: TraceCaptureDropReason) => {
    dropped[reason] = Math.min(Number.MAX_SAFE_INTEGER, dropped[reason] + 1)
  }
  const evictOldest = () => {
    const oldest = ring[head]!
    ring[head] = undefined
    head = (head + 1) % capacity
    length--
    bytes -= oldest.bytes
    count("capacity")
  }
  const snapshot = (): TraceCaptureView => {
    const records: TraceRecordV1[] = []
    for (let index = 0; index < length; index++) records.push(ring[(head + index) % capacity]!.record)
    return { records, bytes, capacity, byteLimit, dropped: { ...dropped } }
  }
  const drain = (): TraceCaptureView => {
    const view = snapshot()
    ring.fill(undefined)
    head = 0
    length = 0
    bytes = 0
    return view
  }
  options.scope.own(() => {
    closed = true
    const view = drain()
    options.drained?.(view)
  })
  return {
    record: value => {
      if (closed) { count("closed"); return }
      let outcome
      try { outcome = decodeTraceRecord(value) }
      catch { count("invalid"); return }
      if (outcome.kind === "dropped") { count(outcome.reason); return }
      while (length === capacity || bytes + outcome.bytes > byteLimit) evictOldest()
      ring[(head + length) % capacity] = { record: outcome.record, bytes: outcome.bytes }
      length++
      bytes += outcome.bytes
    },
    read: snapshot,
    drain,
  }
}
