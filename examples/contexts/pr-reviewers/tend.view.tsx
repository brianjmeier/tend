import {
  ActionButton,
  CardShell,
  EmptyState,
  ExternalLink,
  SessionCard,
  TreeStack,
  treeOf,
  useSessionIndex,
  type RegionProps,
  type TendCanvasSession,
} from "tend/ui"

import type {
  PullRequest,
  ReviewerCard,
  ReviewerRegion,
} from "./types"

/* The fallback join only: a session whose card has not been drawn yet is
   matched by the number in its display name. Once the loop draws the card,
   the slot's own `key` is the correlation and the name is just a name. */
const numberFrom = (session: TendCanvasSession): number | undefined => {
  const match = session.displayName.match(/^#([1-9][0-9]*) · /)
  return match === null ? undefined : Number(match[1])
}

const checkTone = (pullRequest: PullRequest): "neutral" | "active" | "critical" =>
  pullRequest.checks.state === "failing"
    ? "critical"
    : pullRequest.checks.state === "running"
      ? "active"
      : "neutral"

const chipsFor = (pullRequest: PullRequest): string[] => [
  `#${pullRequest.number}`,
  ...(pullRequest.checks.state === "running" ? ["CI running"] : []),
  ...(pullRequest.checks.state === "failing"
    ? ["CI failing", ...pullRequest.checks.failing]
    : []),
]

/**
 * Every incoming review request is drawn — with its stack, its CI state, a
 * Review call to action, and a link out. Nothing here has a session until
 * the user chooses Review; the ones that do wear their session's card
 * instead. Everything visual is the kit; this file keeps only what the
 * context knows: how pull requests chain (branch names, and a fork's head
 * lives in another repo so it never parents), and which one a session
 * serves.
 */
export default function PrReviewersView({
  draw,
  dispatch,
}: RegionProps<ReviewerRegion, ReviewerCard>) {
  const pullRequests = draw?.pullRequests ?? []
  const { sessionFor, unplaced } = useSessionIndex(numberFrom)
  const loose = unplaced(pullRequests.map(({ number }) => number))
  if (pullRequests.length === 0 && loose.length === 0) {
    return <EmptyState>No pull requests waiting for review.</EmptyState>
  }

  const byHead = new Map(
    pullRequests
      .filter((pullRequest) => !pullRequest.isCrossRepository)
      .map((pullRequest) => [pullRequest.headRefName, pullRequest]),
  )
  const nodes = treeOf(
    [...pullRequests].sort((left, right) => left.number - right.number),
    (pullRequest) => pullRequest.number,
    (pullRequest) => byHead.get(pullRequest.baseRefName)?.number,
  )

  const row = (pullRequest: PullRequest) => {
    const session = sessionFor(pullRequest.number)
    const link = <ExternalLink href={pullRequest.url}>GitHub</ExternalLink>
    if (session !== undefined) {
      return <SessionCard session={session} trailing={link} />
    }
    return (
      <CardShell
        tone={checkTone(pullRequest)}
        title={pullRequest.title}
        chips={chipsFor(pullRequest)}
        trailing={
          <>
            <ActionButton
              action="review"
              input={{ number: pullRequest.number }}
              dispatch={dispatch}
            >
              Review
            </ActionButton>
            {link}
          </>
        }
      />
    )
  }

  return (
    <TreeStack
      nodes={nodes}
      row={row}
      speechFor={(pullRequest) => `#${pullRequest.number}`}
      toneOf={checkTone}
      unplaced={loose}
    />
  )
}
