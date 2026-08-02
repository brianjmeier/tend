/**
 * The PR Babysitters region, drawn by the babysitter itself.
 *
 * Everything Tend hands this file is generic — sessions, cards, chips, a
 * list. Every word that means anything ("stack", "CI failing", "on #12") is
 * this workflow's own, and it arrives on `data` from `pr-babysitters.ts`,
 * which reads it off the same `gh pr view` it already polls.
 *
 * Two relationships live here that Tend has no vocabulary for:
 * - a stack — PR B based on PR A's branch — drawn as a lane with indent and a
 *   printed `└ on #A` line, so which stack and which position read at a
 *   glance;
 * - CI state — a red check wears the same critical stamp geometry the
 *   built-in "needs you" wears, plus the failing check's own name. Green CI
 *   says nothing: success is silent.
 */

import {
  Board,
  Chip,
  EmptyState,
  PresentationStrip,
  RegionTitle,
  SessionCard,
  SessionList,
  Stamp,
  StatusNote,
  useContextView,
} from "tend/ui"

import type {
  BabysitterPullRequestView,
  BabysitterViewData,
} from "./babysitter-view-data"

const laneTitleStyle = {
  margin: "6px 0 -6px",
  color: "var(--muted)",
  fontFamily: "var(--sans)",
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: "0.13em",
  textTransform: "uppercase",
} as const

export default function PrBabysittersView() {
  const { sessions, data } = useContextView()
  const pullRequests =
    (data as BabysitterViewData | undefined)?.pullRequests ?? []
  const sessionById = new Map(sessions.map((session) => [session.id, session]))
  const bySession = new Map(
    pullRequests.map((pullRequest) => [pullRequest.sessionId, pullRequest]),
  )

  // Only rows whose session is on the canvas: a row the poll published for a
  // card that has since gone carries nothing to draw on.
  const known = pullRequests.filter((pullRequest) =>
    sessionById.has(pullRequest.sessionId),
  )
  // A session the poll has not spoken about yet leads, rather than hiding
  // under authored structure it is not in.
  const unplaced = sessions.filter((session) => !bySession.has(session.id))

  const stacks = new Map<number, BabysitterPullRequestView[]>()
  for (const pullRequest of known) {
    if (pullRequest.stack === undefined) continue
    const members = stacks.get(pullRequest.stack.root) ?? []
    stacks.set(pullRequest.stack.root, [...members, pullRequest])
  }
  const stackLanes = [...stacks.entries()]
    .sort(([left], [right]) => left - right)
    .map(([root, members]) => ({
      root,
      members: [...members].sort(
        (left, right) =>
          (left.stack?.position ?? 0) - (right.stack?.position ?? 0) ||
          left.number - right.number,
      ),
    }))
  const singles = known
    .filter((pullRequest) => pullRequest.stack === undefined)
    .sort(
      (left, right) =>
        Number(right.checks === "failing") - Number(left.checks === "failing") ||
        left.number - right.number,
    )

  const failing = known.filter(
    (pullRequest) => pullRequest.checks === "failing",
  )

  const card = (pullRequest: BabysitterPullRequestView) => {
    const session = sessionById.get(pullRequest.sessionId)
    if (session === undefined) return null
    return (
      <SessionCard
        key={session.id}
        session={session}
        trailing={
          <>
            <Chip>#{pullRequest.number}</Chip>
            {pullRequest.state === "CLOSED" ? (
              <Chip tone="warning">closed</Chip>
            ) : null}
            {pullRequest.checks === "pending" ? <Chip>CI running</Chip> : null}
            {pullRequest.checks === "failing" ? (
              <>
                <Stamp tone="critical">CI failing</Stamp>
                {pullRequest.failingChecks[0] === undefined ? null : (
                  <Chip tone="critical">{pullRequest.failingChecks[0]}</Chip>
                )}
              </>
            ) : null}
          </>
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
        {/* Data-driven urgency at the region's edge: while any watched PR is
            red, the babysitter's own margin note outranks the published
            status line. */}
        {failing.length > 0 ? (
          <StatusNote
            text={`${failing.length} of ${known.length} PRs red`}
            tone="critical"
          />
        ) : (
          <StatusNote />
        )}
      </header>
      <PresentationStrip />
      <SessionList>
        {sessions.length === 0 ? <EmptyState /> : null}
        {unplaced.map((session) => (
          <SessionCard key={session.id} session={session} />
        ))}
        {stackLanes.map((lane) => (
          // The list's gap reaches only its direct children, so a lane owns
          // the spacing of the cards it wraps — the same 16px the default
          // list uses between rows.
          <div key={lane.root} style={{ display: "grid", gap: 16 }}>
            <p style={laneTitleStyle}>
              stack on #{lane.root} · {lane.members.length} PRs
            </p>
            {lane.members.map((pullRequest) => (
              <div
                key={pullRequest.number}
                style={{
                  paddingLeft:
                    ((pullRequest.stack?.position ?? 1) - 1) * 22,
                  display: "grid",
                  gap: 2,
                }}
              >
                {/* Connective print between cards: which PR this one sits
                    on, in the mono voice machine facts print in. */}
                {pullRequest.stack?.onNumber === undefined ? null : (
                  <p
                    style={{
                      margin: 0,
                      color: "var(--muted)",
                      fontFamily: "var(--mono)",
                      fontSize: 10,
                    }}
                  >
                    └ on #{pullRequest.stack.onNumber}
                  </p>
                )}
                {card(pullRequest)}
              </div>
            ))}
          </div>
        ))}
        {singles.map(card)}
      </SessionList>
    </>
  )
}
