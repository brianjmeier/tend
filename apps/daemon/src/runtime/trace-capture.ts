
import {
  decodeTraceRecord,
  TRACE_RECORD_BYTE_LIMIT,
  type TraceDropReason,
  type TraceRecordV1,
} from "../../../../packages/protocol/src/trace-record"
import type { DaemonScope } from "./daemon-runtime"

export type TraceCaptureDropReason = TraceDropReason | "capacity" | "closed"
export type TraceCaptureView = {
  readonly records: readonly TraceRecordV1[]
  readonly bytes: number
  readonly capacity: number
  readonly byteLimit: number
  readonly dropped: Readonly<Record<TraceCaptureDropReason, number>>
}
export type TraceCapture = {
  record(value: unknown): void
  read(): TraceCaptureView
  drain(): TraceCaptureView
}

export const TRACE_CAPTURE_CAPACITY = 2048
export const TRACE_CAPTURE_BYTE_LIMIT = 512 * 1024

export const createTraceCapture = (options: {
  scope: DaemonScope
  capacity?: number
  byteLimit?: number
  drained?: (view: TraceCaptureView) => void
}): TraceCapture => {
  const capacity = Math.max(1, Math.floor(options.capacity ?? TRACE_CAPTURE_CAPACITY))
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
