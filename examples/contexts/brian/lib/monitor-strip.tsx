/**
 * The monitors a Worker keeps, read before its words (docs/worker-monitors.md):
 * at the head of its conversation, one line per monitor — dot · name · what
 * it last said · when. The alerts, the errors and the paused stand first,
 * so the line that needs a person is the one the eye lands on; the rest
 * keep their roster order, the disabled last. Nothing here is a verb: a monitor is asked about, paused or removed
 * through the context's own actions, by the Worker or by `tend call`.
 *
 * The strip is the view's, drawn into the conversation's `head` place — the
 * one Tend lends a context between the session's header and the transcript.
 * Tend knows nothing of monitors; it draws nothing of its own there.
 */

import { ageOf, Chip, StateDot, useNow, type DotState } from "tend/kit"

import type { MonitorFact, MonitorFactStatus } from "./monitor-facts"

/** The dot each status wears, in the lifecycle's own grammar: an alert is
 *  the amber 'needs you'; an error, and a monitor paused after three of
 *  them (the loop's own giving up, docs/worker-monitors.md), the red
 *  'broken'; a disabled one is gone. */
const DOT: Readonly<Record<MonitorFactStatus, DotState>> = {
  ok: "settled",
  alert: "needs",
  error: "broken",
  paused: "broken",
  disabled: "gone",
  pending: "queued",
}

/** What stands first: the statuses a person should read before the rest —
 *  alerts, errors, then the paused; ok and pending keep the roster's order;
 *  the disabled stand last. */
const URGENCY: Readonly<Record<MonitorFactStatus, number>> = { alert: 0, error: 1, paused: 2, ok: 3, pending: 3, disabled: 4 }

/** The statuses that need a person: the lines that stand first and read
 *  in ink, with the status named. A paused monitor is one that stopped
 *  looking, which is a fact about what it watches as much as an alert. */
const LOUD: ReadonlySet<MonitorFactStatus> = new Set(["alert", "error", "paused"])

/** The facts in reading order: alerts, errors and the paused first, the
 *  rest as the roster lists them with the disabled last. The sort is
 *  stable, so two oks never swap. */
export const readingOrder = (facts: readonly MonitorFact[]): readonly MonitorFact[] =>
  [...facts].sort((a, b) => URGENCY[a.status] - URGENCY[b.status])

export function MonitorStrip({ facts }: { readonly facts: readonly MonitorFact[] }) {
  const now = useNow()
  if (facts.length === 0) return null
  const rows = readingOrder(facts)
  const loud = rows.filter((fact) => LOUD.has(fact.status)).length
  return (
    <div role="group" aria-label={`Monitors · ${rows.length}`} data-desk-monitors={loud} className="flex flex-none flex-col border-b border-line bg-paper-deep px-3 py-[3px] text-meta">
      {rows.map((fact) => (
        <div key={fact.id} data-desk-monitor={fact.status} className="flex min-h-7 items-center gap-2 touch:min-h-9">
          <StateDot state={DOT[fact.status]} />
          <span className="flex-none font-mono text-fact text-ink">{fact.name}</span>
          {/* The status in words: a chip where it needs a person or is off,
              and for a screen reader alone where the dot says 'ok'. */}
          {fact.status === "ok" ? (
            <span className="sr-only">ok</span>
          ) : (
            <Chip tone={fact.status === "alert" ? "amber" : fact.status === "error" || fact.status === "paused" ? "red" : "neutral"} mono={false}>
              {fact.status}
            </Chip>
          )}
          {/* What it said last, whole in the title where the line truncates it. */}
          <span className={LOUD.has(fact.status) ? "min-w-0 flex-1 truncate text-ink" : "min-w-0 flex-1 truncate text-muted"} title={fact.summary ?? undefined}>
            {fact.summary ?? (fact.status === "pending" ? "not run yet" : "")}
          </span>
          <span className="flex-none font-mono text-fact text-faint">{ageOf(fact.at, now)}</span>
        </div>
      ))}
    </div>
  )
}
