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
  BabysitterCard,
  BabysitterRegion,
  PullRequest,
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
 * The region is the world, not the work: every authored pull request is
 * drawn whether or not a session is babysitting it. A pull request the user
 * has not started wears its CI state and a Babysit call to action; the one
 * they started wears its session's card instead. Everything visual is the
 * kit; this file keeps only what the context knows: how pull requests
 * chain (branch names, and a fork's head lives in another repo so it never
 * parents), and which one a session serves.
 */
export default function PrBabysittersView({
  draw,
  dispatch,
}: RegionProps<BabysitterRegion, BabysitterCard>) {
  const pullRequests = draw?.pullRequests ?? []
  const { sessionFor, unplaced } = useSessionIndex(numberFrom)
  const loose = unplaced(pullRequests.map(({ number }) => number))
  if (pullRequests.length === 0 && loose.length === 0) {
    return <EmptyState>No open pull requests you authored.</EmptyState>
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
              action="babysit"
              input={{ number: pullRequest.number }}
              dispatch={dispatch}
            >
              Babysit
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
