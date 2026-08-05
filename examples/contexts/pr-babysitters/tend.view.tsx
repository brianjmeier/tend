import { EmptyState, SessionCard, SessionList, type RegionProps } from "tend/ui"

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

export default function PrBabysittersView({
  draw,
  sessions,
}: RegionProps<BabysitterRegion, BabysitterCard>) {
  if (sessions.length === 0) {
    return <EmptyState>No watched pull requests.</EmptyState>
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

  return (
    <SessionList>
      {stackInfo(draw?.pullRequests ?? []).map((stack) => {
        const members = stack.members.filter((member) =>
          sessionByNumber.has(member.number),
        )
        if (members.length === 0) return null
        if (members.length === 1) {
          const session = sessionByNumber.get(members[0]!.number)!
          return <SessionCard key={session.id} session={session} />
        }
        return (
          <section key={stack.root} style={laneStyle}>
            <p style={laneTitleStyle}>
              {`Stack #${stack.root} · ${members.length} PRs`}
            </p>
            {members.map((pullRequest) => {
              const session = sessionByNumber.get(pullRequest.number)!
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
                  <SessionCard session={session} />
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
