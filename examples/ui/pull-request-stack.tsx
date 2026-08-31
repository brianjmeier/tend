/**
 * The GitHub pull-request policy, as source you own.
 *
 * Tend renders the workflow; it never defines one (AGENTS.md). Chaining pull
 * requests by branch name, reading CI into a tone, spelling the chips, joining
 * a session to the number in its display name, dispatching the call to action —
 * every line below is a decision about *GitHub*, not about drawing. So it does
 * not live in `tend/ui`: it ships beside the contexts as shared source
 * (`@ui/pull-request-stack`), copied into `ui/` beside your contexts root and
 * edited freely. Moved out of the kit 2026-08-13 on Brian's ruling.
 *
 * Everything it draws with comes back from `tend/ui` — the generic policies
 * (`TreeStack`, `useSessionIndex`, `treeOf`) and the atoms stay in the kit, so
 * this file styles itself entirely through the published component vocabulary
 * and needs no stylesheet of its own. That is deliberate: a shared component
 * composes the kit's components rather than reaching for the app's class names,
 * and the kit's stylesheet keeps owning every pixel it paints. The one bare
 * element is the filter field — the kit ships no input atom — and it wears
 * Tailwind utilities against the shared tokens exactly as a context's own view
 * may (AGENTS.md).
 */

import { useState } from "react"

import {
  ActionButton,
  CardShell,
  EmptyState,
  ExternalLink,
  SessionCard,
  Stack,
  TreeStack,
  treeOf,
  useSessionIndex,
  type DefaultCardDraw,
  type TendBoardSession,
} from "tend/ui"

/**
 * The pull request this stack draws — the fields the policy reads, nothing
 * more. A context's own draw shape may carry extra fields freely; this is
 * the structural floor.
 */
export type PullRequest = {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly headRefName: string
  readonly baseRefName: string
  readonly isCrossRepository: boolean
  readonly checks: {
    readonly state: "passing" | "running" | "failing"
    readonly failing: readonly string[]
  }
}

type CardTone = NonNullable<DefaultCardDraw["tone"]>

/* The kit's tone ladder, mirrored here rather than imported: `strongestToneOf`
   and `readCardSlot` are private to `tend/ui`, and a workflow component is not
   a reason to widen the kit's surface. Same order, same fold — the strongest
   non-neutral tone in the set — so a card and its plate agree. */
const CARD_TONES: readonly CardTone[] = [
  "neutral",
  "active",
  "warning",
  "critical",
]

/* What a card slot said about its tone, or nothing: a slot is whatever the
   author published, so anything that is not one of the four tones is a shape
   this component does not own and ignores. */
const slotTone = (draw: unknown): CardTone | undefined => {
  if (typeof draw !== "object" || draw === null || Array.isArray(draw)) {
    return undefined
  }
  const { tone } = draw as Record<string, unknown>
  return CARD_TONES.find((candidate) => candidate === tone)
}

const strongestToneOf = (
  tones: Iterable<CardTone | undefined>,
): CardTone | undefined => {
  let strongest: CardTone | undefined
  for (const tone of tones) {
    if (tone === undefined || tone === "neutral") continue
    if (
      strongest === undefined ||
      CARD_TONES.indexOf(tone) > CARD_TONES.indexOf(strongest)
    ) {
      strongest = tone
    }
  }
  return strongest
}

const prTone = (
  pullRequest: PullRequest,
): "neutral" | "active" | "critical" =>
  pullRequest.checks.state === "failing"
    ? "critical"
    : pullRequest.checks.state === "running"
      ? "active"
      : "neutral"

const prChips = (pullRequest: PullRequest): string[] => [
  `#${pullRequest.number}`,
  ...(pullRequest.checks.state === "running" ? ["CI running"] : []),
  ...(pullRequest.checks.state === "failing"
    ? ["CI failing", ...pullRequest.checks.failing]
    : []),
]

/* The fallback join only: a session whose card has not been drawn yet is
   matched by the number in its display name. Once the loop draws the card,
   the slot's own `key` is the correlation and the name is just a name. */
const prNumberFrom = (session: TendBoardSession): number | undefined => {
  const match = session.displayName.match(/^#([1-9][0-9]*) · /)
  return match === null ? undefined : Number(match[1])
}

/* The filter reads what a card already says — number, title, and the two
   branch names — because those are the words someone hunting a pull request
   would type. Case and the number sign are the user's business. */
const prMatches = (pullRequest: PullRequest, query: string): boolean =>
  [
    `#${pullRequest.number}`,
    pullRequest.title,
    pullRequest.headRefName,
    pullRequest.baseRefName,
  ]
    .join("\n")
    .toLowerCase()
    .includes(query)

/**
 * GitHub pull requests as stacks you navigate — the whole policy, one
 * component. Every pull request is drawn with its CI state, a call to
 * action dispatching `act`, and a link out; one with a session wears the
 * session's card instead. They chain into trees by branch names — a
 * fork's head lives in another repo, so a cross-repository pull request
 * never parents — and the tree renders through `TreeStack`: runs flow
 * flat, side branches fold in place, sessions the draw does not know
 * still render at the tail. A field above the stack filters the drawn
 * pull requests by number, title, or branch; the query is component
 * state, and a pull request it hides keeps its session out of the tail.
 */
export function PullRequestStack({
  pullRequests,
  act,
  cta,
  empty,
  dispatch,
}: {
  readonly pullRequests: readonly PullRequest[]
  /** The context action a card's button dispatches, fed `{ number }`. */
  readonly act: string
  /** The word on that button. */
  readonly cta: string
  /** The sentence when nothing is drawn and no session stands. */
  readonly empty: string
  readonly dispatch: (action: string, input: object) => Promise<object>
}) {
  const [query, setQuery] = useState("")
  const { sessionFor, unplaced } = useSessionIndex(prNumberFrom)
  /* The tail answers against the whole draw, not the filtered one: a pull
     request the field hides takes its session with it, and only a session
     the draw never knew washes up unplaced. */
  const loose = unplaced(pullRequests.map(({ number }) => number))
  if (pullRequests.length === 0 && loose.length === 0) {
    return <EmptyState>{empty}</EmptyState>
  }

  const needle = query.trim().toLowerCase()
  const visible =
    needle === ""
      ? pullRequests
      : pullRequests.filter((pullRequest) => prMatches(pullRequest, needle))

  const byHead = new Map(
    visible
      .filter((pullRequest) => !pullRequest.isCrossRepository)
      .map((pullRequest) => [pullRequest.headRefName, pullRequest]),
  )
  const nodes = treeOf(
    [...visible].sort((left, right) => left.number - right.number),
    (pullRequest) => pullRequest.number,
    (pullRequest) => byHead.get(pullRequest.baseRefName)?.number,
  )

  /* A row's fire is whatever that row actually wears. Where a session stands
     in for the pull request, the card is drawn from both of its slots, so the
     CI state alone would let a collapsed stack swallow an agent shouting for
     help under green checks — the plate must speak for the card, not for a
     part of it. */
  const toneFor = (pullRequest: PullRequest): DefaultCardDraw["tone"] => {
    const session = sessionFor(pullRequest.number)
    return session === undefined
      ? prTone(pullRequest)
      : strongestToneOf([
          prTone(pullRequest),
          slotTone(session.card.context),
          slotTone(session.card.agent),
        ])
  }

  const row = (pullRequest: PullRequest) => {
    const session = sessionFor(pullRequest.number)
    const link = <ExternalLink href={pullRequest.url}>GitHub</ExternalLink>
    if (session !== undefined) {
      return <SessionCard session={session} trailing={link} />
    }
    return (
      <CardShell
        tone={prTone(pullRequest)}
        title={pullRequest.title}
        chips={prChips(pullRequest)}
        trailing={
          <>
            <ActionButton
              action={act}
              input={{ number: pullRequest.number }}
              dispatch={dispatch}
            >
              {cta}
            </ActionButton>
            {link}
          </>
        }
      />
    )
  }

  return (
    <Stack>
      {pullRequests.length > 0 && (
        <input
          type="search"
          aria-label="Filter pull requests"
          placeholder="Filter pull requests"
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
          className="w-full rounded border border-hairline bg-card-bg px-2.5 py-1.5 type-note text-ink placeholder:text-muted focus:border-accent-line focus:outline-none"
        />
      )}
      {visible.length === 0 && loose.length === 0 ? (
        <EmptyState>No pull requests match “{needle}”.</EmptyState>
      ) : (
        <TreeStack
          nodes={nodes}
          row={row}
          speechFor={(pullRequest) => `#${pullRequest.number}`}
          toneOf={toneFor}
          unplaced={loose}
        />
      )}
    </Stack>
  )
}
