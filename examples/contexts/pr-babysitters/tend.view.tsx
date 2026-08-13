import type { ReactNode } from "react"

import {
  ActionButton,
  CardShell,
  CardStack,
  EmptyState,
  ExternalLink,
  Section,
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

type StackNode = {
  pullRequest: PullRequest
  children: StackNode[]
}

/* Pull requests chain into a tree by branch names — not always a line.
   The tree stays one stack you navigate: a linear run flows flat, and at
   a fork each side branch folds into a stack of its own, in place, dealt
   open as you walk down. A fork's head lives in another repo, so a
   cross-repository pull request never parents by branch name; and one
   the walk cannot reach (a branch-name cycle) is still drawn — nothing
   hidden. */
const treeInfo = (pullRequests: PullRequest[]): StackNode[] => {
  const byHead = new Map(
    pullRequests
      .filter((pullRequest) => !pullRequest.isCrossRepository)
      .map((pullRequest) => [pullRequest.headRefName, pullRequest]),
  )
  const childrenOf = (parent: PullRequest): PullRequest[] =>
    parent.isCrossRepository
      ? []
      : pullRequests
          .filter((child) => child.baseRefName === parent.headRefName)
          .sort((left, right) => left.number - right.number)

  const placed = new Set<number>()
  const build = (pullRequest: PullRequest): StackNode => {
    placed.add(pullRequest.number)
    return {
      pullRequest,
      children: childrenOf(pullRequest).flatMap((child) =>
        placed.has(child.number) ? [] : [build(child)],
      ),
    }
  }
  const inOrder = [...pullRequests].sort(
    (left, right) => left.number - right.number,
  )
  const roots: StackNode[] = []
  for (const root of inOrder.filter(
    (pullRequest) => byHead.get(pullRequest.baseRefName) === undefined,
  ))
    if (!placed.has(root.number)) roots.push(build(root))
  for (const leftover of inOrder)
    if (!placed.has(leftover.number)) roots.push(build(leftover))
  return roots
}

const sizeOf = (node: StackNode): number =>
  1 + node.children.reduce((sum, child) => sum + sizeOf(child), 0)

/**
 * The region is the world, not the work: every authored pull request is
 * drawn whether or not a session is babysitting it. A pull request the user
 * has not started wears its CI state and a Babysit call to action; the one
 * they started wears its session's card instead. Everything visual here is
 * the kit — the shell, the chips, the CTA, the link, the folding stack —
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
    return (
      <CardShell
        key={`pr-${pullRequest.number}`}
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

  const crumb = (number: number) => (
    <p
      style={{
        margin: 0,
        color: tokens.color.muted,
        fontFamily: tokens.font.sans,
        fontSize: 10,
      }}
    >
      {`on #${number}`}
    </p>
  )

  const anyCritical = (node: StackNode): boolean =>
    checkTone(node.pullRequest) === "critical" ||
    node.children.some(anyCritical)

  /* One stack, navigated: the run flows flat, and at a fork each side
     branch folds into its own stack right where it leaves — the lowest
     number carries the line on. */
  const branchRows = (
    node: StackNode,
    depth: number,
    parent?: number,
  ): ReactNode[] => {
    const { pullRequest, children } = node
    const [runsOn, ...forks] = children
    return [
      <div
        key={pullRequest.number}
        style={{ display: "grid", gap: 2, paddingLeft: depth * 22 }}
      >
        {parent === undefined ? null : crumb(parent)}
        {row(pullRequest)}
      </div>,
      ...forks.map((fork) => (
        <div
          key={`fork-${fork.pullRequest.number}`}
          style={{ paddingLeft: (depth + 1) * 22 }}
        >
          <CardStack
            speech={`#${fork.pullRequest.number}`}
            label={`#${fork.pullRequest.number}`}
            edge={String(sizeOf(fork))}
            {...(anyCritical(fork) ? { fire: "critical" as const } : {})}
          >
            {branchRows(fork, 0, pullRequest.number)}
          </CardStack>
        </div>
      )),
      ...(runsOn === undefined
        ? []
        : branchRows(runsOn, depth + 1, pullRequest.number)),
    ]
  }

  return (
    <SessionList>
      {treeInfo(pullRequests).map((root) => {
        if (sizeOf(root) === 1) return row(root.pullRequest)
        return (
          <Section
            key={root.pullRequest.number}
            label={`Stack #${root.pullRequest.number}`}
            count={sizeOf(root)}
            tone={anyCritical(root) ? "critical" : undefined}
          >
            {branchRows(root, 0)}
          </Section>
        )
      })}
      {unplaced.map((session) => (
        <SessionCard key={session.id} session={session} />
      ))}
    </SessionList>
  )
}
