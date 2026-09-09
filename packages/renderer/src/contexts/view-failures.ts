/**
 * The renderer's own memory of failed context views (UX-09, TDA-01): a
 * RegionView that could not draw its context's view reports the failure
 * here, keyed by context, so the sidebar can wear the navigation cue — the
 * red dot beside the section's count with the reason as its tooltip —
 * before the page is looked at. Renderer-local by design: a client failure
 * is never persisted as daemon state, and a failure is forgotten the
 * moment the slot that reported it recovers or leaves.
 */

import { useEffect, useRef, useSyncExternalStore } from "react"

/** The three failures, named apart: the bundle did not fetch or import
 *  (`fetch`), it imported but is not a component (`module`), it rendered
 *  and crashed (`crash`). */
export type ViewFailureKind = "fetch" | "module" | "crash"

/** The word each failure prints in the header's state slot. */
export const VIEW_FAILURE_WORD: Readonly<Record<ViewFailureKind, string>> = {
  fetch: "view not loaded",
  module: "view invalid",
  crash: "view crashed",
}

export type ViewFailureReport = {
  /** The bundle that failed — a section's cue applies only while the
   *  context still names this href, so a replaced bundle's failure is
   *  forgotten with it. */
  readonly href: string
  readonly kind: ViewFailureKind
  readonly word: string
  readonly sentence: string
}

/* Every standing failure slot holds its own token: a context drawn in two
   places (a page tab and a board region) keeps its cue until the last slot
   recovers. */
const slots = new Map<string, Map<object, ViewFailureReport>>()
let snapshot: ReadonlyMap<string, ViewFailureReport> = new Map()
const listeners = new Set<() => void>()

const publish = () => {
  snapshot = new Map([...slots].flatMap(([contextId, reports]) => {
    const first = reports.values().next()
    return first.done ? [] : [[contextId, first.value] as const]
  }))
  for (const listener of listeners) listener()
}

const report = (contextId: string, token: object, failure: ViewFailureReport) => {
  const reports = slots.get(contextId) ?? new Map<object, ViewFailureReport>()
  reports.set(token, failure)
  slots.set(contextId, reports)
  publish()
}

const forget = (contextId: string, token: object) => {
  const reports = slots.get(contextId)
  if (reports === undefined || !reports.delete(token)) return
  if (reports.size === 0) slots.delete(contextId)
  publish()
}

export const readViewFailures = (): ReadonlyMap<string, ViewFailureReport> => snapshot

export const subscribeViewFailures = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The failures standing now, one per context, for the shell's rail. */
export const useViewFailures = (): ReadonlyMap<string, ViewFailureReport> =>
  useSyncExternalStore(subscribeViewFailures, readViewFailures, readViewFailures)

/** A failure slot's report: held while the slot stands, forgotten when
 *  it recovers or leaves. */
export const useReportViewFailure = (contextId: string, failure: ViewFailureReport): void => {
  const token = useRef({})
  const { href, kind, word, sentence } = failure
  useEffect(() => {
    const own = token.current
    report(contextId, own, { href, kind, word, sentence })
    return () => forget(contextId, own)
  }, [contextId, href, kind, word, sentence])
}

/** Tests: forget everything. */
export const resetViewFailures = (): void => {
  slots.clear()
  publish()
}
