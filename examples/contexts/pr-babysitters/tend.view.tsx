import {
  ActionButton,
  CardShell,
  Chip,
  ChipRow,
  EmptyState,
  ExternalLink,
  SectionLabel,
  SessionCard,
  SessionList,
  tokens,
  type RegionProps,
} from "tend/ui"

import type {
  BabysitterCard,
  BabysitterRegion,
  PullRequest,
} from "./types"

type Session = RegionProps<BabysitterRegion, BabysitterCard>["sessions"][number]

/* The fallback join only: a session whose card has not been drawn yet is
   matched by the number in its display name. Once the loop draws the card,
   the slot's own `key` is the correlation and the name is just a name. */
const numberFrom = (displayName: string): number | undefined => {
  const match = displayName.match(/^#([1-9][0-9]*) · /)
  return match === null ? undefined : Number(match[1])
}

const numberOf = (session: Session): number | undefined => {
  const key = session.card.context?.key
  return key === undefined ? numberFrom(session.displayName) : Number(key)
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

/**
 * The region is the world, not the work: every authored pull request is
 * drawn whether or not a session is babysitting it. A pull request the user
 * has not started wears its CI state and a Babysit call to action; the one
 * they started wears its session's card instead. Everything visual here is
 * the kit — the shell, the chips, the CTA, the link, the section label —
 * and the file keeps only what this context actually knows: what a stack
 * is, and which pull request a session serves.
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
      const number = numberOf(session)
      return number === undefined ? [] : [[number, session] as const]
    }),
  )
  const knownNumbers = new Set(pullRequests.map(({ number }) => number))
  const unplaced = sessions.filter(
    (session) => !knownNumbers.has(numberOf(session) ?? -1),
  )

  const row = (pullRequest: PullRequest) => {
    const session = sessionByNumber.get(pullRequest.number)
    const link = (
      <ExternalLink href={pullRequest.url}>GitHub</ExternalLink>
    )
    if (session !== undefined) {
      return <SessionCard key={session.id} session={session} trailing={link} />
    }
    const tone = checkTone(pullRequest)
    return (
      <CardShell
        key={`pr-${pullRequest.number}`}
        tone={tone}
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
      >
        <span className="session-card__title">{pullRequest.title}</span>
        <ChipRow>
          {chipsFor(pullRequest).map((chip) => (
            <Chip key={chip} tone={tone === "active" ? "positive" : tone}>
              {chip}
            </Chip>
          ))}
        </ChipRow>
      </CardShell>
    )
  }

  return (
    <SessionList>
      {stackInfo(pullRequests).map((stack) => {
        if (stack.members.length === 1) return row(stack.members[0]!)
        return (
          <section
            key={stack.root}
            style={{ display: "grid", gap: tokens.space[3] }}
          >
            <SectionLabel>
              {`Stack #${stack.root} · ${stack.members.length} PRs`}
            </SectionLabel>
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
                    <p
                      style={{
                        margin: 0,
                        color: tokens.color.muted,
                        fontFamily: tokens.font.sans,
                        fontSize: 10,
                      }}
                    >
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
