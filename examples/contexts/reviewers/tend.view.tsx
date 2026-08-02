/**
 * The Reviewers region, drawn by the reviewer fleet itself.
 *
 * One authored fact rides on each card: which pull request the session was
 * asked to review, published from the places the assignment is born (the
 * `create-review` command, the intake at the door) and joined back here by
 * session id. A session with no known assignment — created before a restart,
 * or arrived without answers — shows its card unlabeled, which is the honest
 * rendering of "this context does not know".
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
} from "tend/ui"

import type { ReviewerViewData } from "./reviewer-view-data"

/** A PR reference is free text and may be a URL; a chip wants a glance. */
const shortPrLabel = (pr: string): string =>
  pr.length <= 28 ? pr : `…${pr.slice(-27)}`

export default function ReviewersView() {
  const { sessions, data } = useContextView()
  const reviews = (data as ReviewerViewData | undefined)?.reviews ?? []
  const bySession = new Map(reviews.map((review) => [review.sessionId, review]))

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
        {sessions.map((session) => {
          const review = bySession.get(session.id)
          return (
            <SessionCard
              key={session.id}
              session={session}
              trailing={
                review === undefined ? undefined : (
                  <Chip>{shortPrLabel(review.pr)}</Chip>
                )
              }
            />
          )
        })}
      </SessionList>
    </>
  )
}
