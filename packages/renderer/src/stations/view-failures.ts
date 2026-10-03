
import { useEffect, useRef, useSyncExternalStore } from "react"

export type ViewFailureKind = "fetch" | "module" | "crash"

export const VIEW_FAILURE_WORD: Readonly<Record<ViewFailureKind, string>> = {
  fetch: "view not loaded",
  module: "view invalid",
  crash: "view crashed",
}

export type ViewFailureReport = {
  readonly href: string
  readonly kind: ViewFailureKind
  readonly word: string
  readonly sentence: string
}

const slots = new Map<string, Map<object, ViewFailureReport>>()
let snapshot: ReadonlyMap<string, ViewFailureReport> = new Map()
const listeners = new Set<() => void>()

const publish = () => {
  snapshot = new Map([...slots].flatMap(([stationId, reports]) => {
    const first = reports.values().next()
    return first.done ? [] : [[stationId, first.value] as const]
  }))
  for (const listener of listeners) listener()
}

const report = (stationId: string, token: object, failure: ViewFailureReport) => {
  const reports = slots.get(stationId) ?? new Map<object, ViewFailureReport>()
  reports.set(token, failure)
  slots.set(stationId, reports)
  publish()
}

const forget = (stationId: string, token: object) => {
  const reports = slots.get(stationId)
  if (reports === undefined || !reports.delete(token)) return
  if (reports.size === 0) slots.delete(stationId)
  publish()
}

export const readViewFailures = (): ReadonlyMap<string, ViewFailureReport> => snapshot

export const subscribeViewFailures = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useViewFailures = (): ReadonlyMap<string, ViewFailureReport> =>
  useSyncExternalStore(subscribeViewFailures, readViewFailures, readViewFailures)

export const useReportViewFailure = (stationId: string, failure: ViewFailureReport): void => {
  const token = useRef({})
  const { href, kind, word, sentence } = failure
  useEffect(() => {
    const own = token.current
    report(stationId, own, { href, kind, word, sentence })
    return () => forget(stationId, own)
  }, [stationId, href, kind, word, sentence])
}

export const resetViewFailures = (): void => {
  slots.clear()
  publish()
}
