/**
 * The PR Fleet region, drawn by the fleet itself.
 *
 * Everything Tend gives this file is generic — sessions, cards, chips, a list.
 * Every word that means anything ("needs fix", "merge-ready", "waiting on CI")
 * is this workflow's, and it arrives on `data` from `pr-fleet.ts`, which is the
 * only thing that knows what a pull request is.
 *
 * Copy this file next to your own `tend.context.ts`, publish whatever JSON your
 * watcher already has, and render it however you like: this is plain React on
 * Tend's design tokens, and nothing below is privileged.
 */

import {
  Board,
  Chip,
  EmptyState,
  PresentationStrip,
  RegionTitle,
  SessionCard,
  SessionList,
  StatusNote,
  useContextView,
  type TendTone,
} from "tend/ui"

// Type-only, so none of the watcher's code follows this file into the browser:
// one declaration of what the fleet publishes, read by both sides.
import type { FleetViewData } from "./fleet-view-data"

/** Authored order — the lane a reader should look at first comes first. */
const LANES: readonly { readonly bucket: string; readonly title: string }[] = [
  { bucket: "needs-fix", title: "needs fix" },
  { bucket: "merge-ready", title: "merge-ready" },
  { bucket: "waiting", title: "waiting on CI" },
]

const TONES: Readonly<Record<string, TendTone>> = {
  "needs-fix": "critical",
  "merge-ready": "positive",
  waiting: "neutral",
}

export default function PrFleetView() {
  const { sessions, data } = useContextView()
  const pullRequests = (data as FleetViewData | undefined)?.pullRequests ?? []
  const bySession = new Map(
    pullRequests.map((pullRequest) => [pullRequest.sessionId, pullRequest]),
  )

  const lanes = LANES.map((lane) => ({
    ...lane,
    sessions: sessions.filter(
      (session) => bySession.get(session.id)?.bucket === lane.bucket,
    ),
  })).filter((lane) => lane.sessions.length > 0)

  // A session the fleet has not spoken about yet — a fixer that was just
  // created, a poll that has not come back — leads, rather than hiding under
  // authored structure it is not in yet.
  const unplaced = sessions.filter((session) => !bySession.has(session.id))

  const row = (session: (typeof sessions)[number]) => {
    const pullRequest = bySession.get(session.id)
    return (
      <SessionCard
        key={session.id}
        session={session}
        trailing={
          pullRequest === undefined ? undefined : (
            <Chip tone={TONES[pullRequest.bucket] ?? "neutral"}>
              {pullRequest.failingChecks[0] ?? `#${pullRequest.number}`}
            </Chip>
          )
        }
      />
    )
  }

  return (
    <>
      <header className="context-region__header">
        <RegionTitle>
          <Board />
        </RegionTitle>
        <StatusNote />
      </header>
      <PresentationStrip />
      <SessionList>
        {sessions.length === 0 ? <EmptyState /> : null}
        {unplaced.map(row)}
        {lanes.map((lane) => (
          // The list's gap reaches only its direct children, so a lane owns
          // the spacing of the cards it wraps — the same 16px the default
          // list uses between rows.
          <div
            key={lane.bucket}
            className="pr-fleet-lane"
            style={{ display: "grid", gap: 16 }}
          >
            {/* Plain JSX on the design tokens — print, never the hand: the hand
                is the agent's own line inside each card. */}
            <p
              className="pr-fleet-lane__title"
              style={{
                margin: "6px 0 -6px",
                color: "var(--muted)",
                fontFamily: "var(--sans)",
                fontSize: 9,
                fontWeight: 700,
                letterSpacing: "0.13em",
                textTransform: "uppercase",
              }}
            >
              {lane.title} · {lane.sessions.length}
            </p>
            {lane.sessions.map(row)}
          </div>
        ))}
      </SessionList>
    </>
  )
}
