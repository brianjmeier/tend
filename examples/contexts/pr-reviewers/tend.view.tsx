import { useState } from "react"
import { EmptyState, SessionCard, SessionList, type RegionProps } from "tend/ui"

import type { PullRequest, ReviewerCard, ReviewerRegion } from "./types"

const laneStyle = { display: "grid", gap: 12 } as const

const laneTitleStyle = {
  margin: 0,
  color: "var(--muted)",
  fontFamily: "var(--sans)",
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: "0.13em",
  textTransform: "uppercase",
} as const

const numberFrom = (displayName: string): number | undefined => {
  const match = displayName.match(/^#([1-9][0-9]*) · /)
  return match === null ? undefined : Number(match[1])
}

const stackInfo = (pullRequests: PullRequest[]) => {
  const byHead = new Map(
    pullRequests
      .filter((pullRequest) => !pullRequest.isCrossRepository)
      .map((pullRequest) => [pullRequest.headRefName, pullRequest]),
  )
  const parentOf = (pullRequest: PullRequest): PullRequest | undefined =>
    byHead.get(pullRequest.baseRefName)
  const rootOf = (pullRequest: PullRequest): PullRequest => {
    let current = pullRequest
    const visited = new Set<number>()
    while (!visited.has(current.number)) {
      visited.add(current.number)
      const parent = parentOf(current)
      if (parent === undefined) break
      current = parent
    }
    return current
  }
  const depthOf = (pullRequest: PullRequest): number => {
    let depth = 0
    let current = pullRequest
    const visited = new Set<number>()
    while (!visited.has(current.number)) {
      visited.add(current.number)
      const parent = parentOf(current)
      if (parent === undefined) break
      depth += 1
      current = parent
    }
    return depth
  }
  const groups = new Map<number, PullRequest[]>()
  for (const pullRequest of pullRequests) {
    const root = rootOf(pullRequest).number
    groups.set(root, [...(groups.get(root) ?? []), pullRequest])
  }
  return [...groups]
    .sort(([left], [right]) => left - right)
    .map(([root, members]) => ({
      root,
      members: members.sort(
        (left, right) =>
          depthOf(left) - depthOf(right) || left.number - right.number,
      ),
      parentOf,
      depthOf,
    }))
}

function ReviewActions({
  pullRequest,
  reviewing,
  dispatch,
}: {
  pullRequest: PullRequest
  reviewing: boolean
  dispatch: RegionProps["dispatch"]
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <span
      style={{
        display: "flex",
        minWidth: 0,
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        className="artifact-action"
        type="button"
        disabled={reviewing || pending}
        aria-busy={pending || undefined}
        onClick={() => {
          setPending(true)
          setError(undefined)
          void dispatch("review", { number: pullRequest.number }).then(
            () => setPending(false),
            (failure) => {
              setPending(false)
              setError(
                failure instanceof Error ? failure.message : String(failure),
              )
            },
          )
        }}
      >
        Review
      </button>
      <a
        className="artifact-action"
        href={pullRequest.url}
        target="_blank"
        rel="noreferrer"
      >
        GitHub ↗
      </a>
      {error === undefined ? null : <span role="alert">{error}</span>}
    </span>
  )
}

export default function PrReviewersView({
  draw,
  sessions,
  dispatch,
}: RegionProps<ReviewerRegion, ReviewerCard>) {
  if (sessions.length === 0) {
    return <EmptyState>No pull requests waiting for review.</EmptyState>
  }
  const sessionByNumber = new Map(
    sessions.flatMap((session) => {
      const number = numberFrom(session.displayName)
      return number === undefined ? [] : [[number, session] as const]
    }),
  )
  const knownNumbers = new Set((draw?.pullRequests ?? []).map(({ number }) => number))
  const unplaced = sessions.filter(
    (session) => !knownNumbers.has(numberFrom(session.displayName) ?? -1),
  )
  const card = (pullRequest: PullRequest) => {
    const session = sessionByNumber.get(pullRequest.number)
    if (session === undefined) return null
    return (
      <SessionCard
        key={session.id}
        session={session}
        trailing={
          <ReviewActions
            pullRequest={pullRequest}
            reviewing={session.card.context?.title === "reviewing"}
            dispatch={dispatch}
          />
        }
      />
    )
  }

  return (
    <SessionList>
      {stackInfo(draw?.pullRequests ?? []).map((stack) => {
        const members = stack.members.filter((member) =>
          sessionByNumber.has(member.number),
        )
        if (members.length === 0) return null
        if (members.length === 1) return card(members[0]!)
        return (
          <section key={stack.root} style={laneStyle}>
            <p style={laneTitleStyle}>
              {`Stack #${stack.root} · ${members.length} PRs`}
            </p>
            {members.map((pullRequest) => {
              const parent = stack.parentOf(pullRequest)
              return (
                <div
                  key={pullRequest.number}
                  style={{
                    display: "grid",
                    gap: 2,
                    paddingLeft: stack.depthOf(pullRequest) * 22,
                  }}
                >
                  {parent === undefined ? null : (
                    <p style={{ margin: 0, color: "var(--muted)", fontSize: 10 }}>
                      {`on #${parent.number}`}
                    </p>
                  )}
                  {card(pullRequest)}
                </div>
              )
            })}
          </section>
        )
      })}
      {unplaced.map((session) => (
        <SessionCard key={session.id} session={session} />
      ))}
    </SessionList>
  )
}
