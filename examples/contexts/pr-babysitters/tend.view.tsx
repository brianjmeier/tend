import { useState } from "react"
import {
  Chip,
  EmptyState,
  SessionCard,
  SessionList,
  type RegionProps,
} from "tend/ui"

import type {
  BabysitterCard,
  BabysitterRegion,
  PullRequest,
} from "./types"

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

const chipRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
} as const

const numberFrom = (displayName: string): number | undefined => {
  const match = displayName.match(/^#([1-9][0-9]*) · /)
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

function GitHubLink({ pullRequest }: { pullRequest: PullRequest }) {
  return (
    <a
      className="artifact-action"
      href={pullRequest.url}
      target="_blank"
      rel="noreferrer"
    >
      GitHub ↗
    </a>
  )
}

function BabysitButton({
  pullRequest,
  dispatch,
}: {
  pullRequest: PullRequest
  dispatch: RegionProps["dispatch"]
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <span style={{ display: "grid", gap: 4 }}>
      <button
        className="artifact-action"
        type="button"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          setPending(true)
          setError(undefined)
          void dispatch("babysit", { number: pullRequest.number }).then(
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
        Babysit
      </button>
      {error === undefined ? null : <span role="alert">{error}</span>}
    </span>
  )
}

/**
 * The region is the world, not the work: every authored pull request is
 * drawn whether or not a session is babysitting it. A pull request the user
 * has not started wears its CI state and a Babysit call to action; the one
 * they started wears its session's card instead.
 */
export default function PrBabysittersView({
  draw,
  sessions,
  dispatch,
}: RegionProps<BabysitterRegion, BabysitterCard>) {
  const pullRequests = draw?.pullRequests ?? []
  if (pullRequests.length === 0 && sessions.length === 0) {
    return <EmptyState>No open pull requests you authored.</EmptyState>
  }
  const sessionByNumber = new Map(
    sessions.flatMap((session) => {
      const number = numberFrom(session.displayName)
      return number === undefined ? [] : [[number, session] as const]
    }),
  )
  const knownNumbers = new Set(pullRequests.map(({ number }) => number))
  const unplaced = sessions.filter(
    (session) => !knownNumbers.has(numberFrom(session.displayName) ?? -1),
  )

  const row = (pullRequest: PullRequest) => {
    const session = sessionByNumber.get(pullRequest.number)
    if (session !== undefined) {
      return (
        <SessionCard
          key={session.id}
          session={session}
          trailing={<GitHubLink pullRequest={pullRequest} />}
        />
      )
    }
    const tone = checkTone(pullRequest)
    return (
      <article
        className={`session-card${tone === "neutral" ? "" : ` session-card--${tone}`}`}
        key={`pr-${pullRequest.number}`}
        style={{ cursor: "default" }}
      >
        <span className="session-card__body">
          <span className="session-card__title">{pullRequest.title}</span>
          <span style={chipRowStyle}>
            {chipsFor(pullRequest).map((chip) => (
              /* The chip palette says `positive` where a card says `active`. */
              <Chip key={chip} tone={tone === "active" ? "positive" : tone}>
                {chip}
              </Chip>
            ))}
          </span>
        </span>
        <BabysitButton pullRequest={pullRequest} dispatch={dispatch} />
        <GitHubLink pullRequest={pullRequest} />
      </article>
    )
  }

  return (
    <SessionList>
      {stackInfo(pullRequests).map((stack) => {
        if (stack.members.length === 1) return row(stack.members[0]!)
        return (
          <section key={stack.root} style={laneStyle}>
            <p style={laneTitleStyle}>
              {`Stack #${stack.root} · ${stack.members.length} PRs`}
            </p>
            {stack.members.map((pullRequest) => {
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
                  {row(pullRequest)}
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
