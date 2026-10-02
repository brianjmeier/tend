/**
 * The shared pull request stack (`@ui/pull-request-stack`): source you own,
 * imported by the PR templates. Every pull request is a kit `PrRow` — number
 * · title · CI · the call to action — stacked under its base when one PR is
 * built on another; a pull request a session is already working wears that
 * session's state instead of the call to action. On the kit (slice 6): the
 * template keeps only the station's words.
 */

import { useState } from "react"

import { CiMark, cx, EmptyState, IconButton, Link, Press, PrRow, Refusal, useStationView, useControls, type LifeState, type PrFact, type RegionStage } from "tend/kit"
import { SessionRows } from "./session-rows"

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

type WireSession = ReturnType<typeof useStationView>["sessions"][number]

/* The session working a pull request: the card's own `key` names the number
   once the loop drew it; before that, the number in the display name. */
const numberOf = (session: WireSession): number | undefined => {
  const key = (session.card.station as { readonly key?: unknown } | null)?.key
  if (typeof key === "string" && /^[1-9][0-9]*$/.test(key)) return Number(key)
  const match = session.displayName.match(/^#([1-9][0-9]*) · /)
  return match === null ? undefined : Number(match[1])
}

const stateOf = (session: WireSession): LifeState => {
  if (!session.alive) return "resting"
  switch (session.conversation?.status) {
    case "waiting":
      return "needs"
    case "running":
    case "compacting":
      return "working"
    case "stopping":
      return "stopping"
    case "exited":
      return "returned"
    case "failed":
      return "broken"
    default:
      return "settled"
  }
}

const factsOf = (pullRequest: PullRequest, session: WireSession | undefined): PrFact[] => {
  const ci: PrFact = {
    text: (
      <span className="inline-flex items-center gap-1">
        {pullRequest.checks.state === "running" ? null : <CiMark ok={pullRequest.checks.state === "passing"} />}
        {pullRequest.checks.state === "passing" ? "checks pass" : pullRequest.checks.state === "running" ? "CI running" : `CI failing · ${pullRequest.checks.failing.join(" · ")}`}
      </span>
    ),
    tone: pullRequest.checks.state === "failing" ? "amber" : "muted",
  }
  return session === undefined ? [ci] : [ci, { text: stateOf(session), tone: stateOf(session) === "working" ? "green" : "muted" }]
}

/* The filter reads what a row already says — number, title, and the two
   branch names — because those are the words someone hunting a pull request
   would type. Case and the number sign are the user's business. */
const matches = (pullRequest: PullRequest, query: string): boolean =>
  [`#${pullRequest.number}`, pullRequest.title, pullRequest.headRefName, pullRequest.baseRefName].join("\n").toLowerCase().includes(query)

/** The stacks: a pull request built on another's head sits under it. */
export const stacksOf = (pullRequests: readonly PullRequest[]): ReadonlyArray<{ readonly pullRequest: PullRequest; readonly depth: number }> => {
  const byHead = new Map(pullRequests.filter((pullRequest) => !pullRequest.isCrossRepository).map((pullRequest) => [pullRequest.headRefName, pullRequest]))
  const children = new Map<number, PullRequest[]>()
  const roots: PullRequest[] = []
  for (const pullRequest of [...pullRequests].sort((left, right) => left.number - right.number)) {
    const base = byHead.get(pullRequest.baseRefName)
    if (base === undefined || base.number === pullRequest.number) roots.push(pullRequest)
    else children.set(base.number, [...(children.get(base.number) ?? []), pullRequest])
  }
  const out: Array<{ pullRequest: PullRequest; depth: number }> = []
  const walk = (pullRequest: PullRequest, depth: number) => {
    out.push({ pullRequest, depth })
    for (const child of children.get(pullRequest.number) ?? []) walk(child, depth + 1)
  }
  for (const root of roots) walk(root, 0)
  /* A cycle (a fork whose branch name collides with a base) never reaches a
     root: its members print flat at the end rather than vanish. */
  for (const pullRequest of pullRequests) if (!out.some((entry) => entry.pullRequest.number === pullRequest.number)) out.push({ pullRequest, depth: 0 })
  return out
}

export function PullRequestStack({
  pullRequests,
  act,
  cta,
  empty,
  dispatch,
  stage,
}: {
  readonly pullRequests: readonly PullRequest[]
  /** The station's action the call to action dispatches, with `{ number }`. */
  readonly act: string
  readonly cta: string
  readonly empty: string
  readonly dispatch: (action: string, input: object) => Promise<object>
  /** The shell's hands on a session row (open / beside / the ⋯). */
  readonly stage?: RegionStage
}) {
  const [query, setQuery] = useState("")
  const controls = useControls(dispatch)
  const { sessions } = useStationView()
  const sessionFor = (number: number) => sessions.find((session) => numberOf(session) === number)
  /* Sessions whose pull request the draw does not carry (gone, or never
     drawn) wash up as rows under the stack — never hidden. */
  const drawn = new Set(pullRequests.map((pullRequest) => pullRequest.number))
  const loose = sessions.filter((session) => { const number = numberOf(session); return number === undefined || !drawn.has(number) })
  if (pullRequests.length === 0 && loose.length === 0) return <EmptyState icon="git">{empty}</EmptyState>
  const needle = query.trim().toLowerCase()
  const visible = needle === "" ? pullRequests : pullRequests.filter((pullRequest) => matches(pullRequest, needle))
  return (
    <div className="flex flex-col gap-1 px-2 pb-2 pt-1" data-pull-request-stack="">
      <label className="flex h-7 w-[220px] items-center gap-[6px] rounded-press border border-line px-2 text-meta text-faint">
        <input
          type="search"
          aria-label="Filter pull requests"
          placeholder="Filter"
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-meta text-ink outline-none placeholder:text-faint"
        />
      </label>
      {visible.length === 0 ? (
        <p className="m-0 px-[10px] py-2 text-meta text-muted">No pull requests match “{needle}”.</p>
      ) : (
        stacksOf(visible).map(({ pullRequest, depth }) => {
          const session = sessionFor(pullRequest.number)
          const key = `${act}:${pullRequest.number}`
          const control = controls.state(key)
          return (
            <div key={pullRequest.number} className={cx(depth > 0 && "pl-9")} data-pr={pullRequest.number} data-depth={depth}>
              <PrRow
                number={pullRequest.number}
                title={session === undefined ? pullRequest.title : session.displayName}
                age=""
                facts={factsOf(pullRequest, session)}
                working={session !== undefined && stateOf(session) === "working"}
                hovered={session === undefined}
                lead={
                  session === undefined
                    ? <Press kind="quiet" size="sm" icon="bolt" busy={control.busy === true} onClick={() => { if (control.busy !== true) controls.run(key, act, { number: pullRequest.number }) }}>{cta}</Press>
                    : <Press kind="quiet" size="sm" icon="external" onClick={() => stage?.openSession?.(session.id, "replace")}>Open</Press>
                }
                verbs={
                  <Link href={pullRequest.url} className="inline-flex" label={`#${pullRequest.number} on GitHub`}>
                    <IconButton name="external" label="GitHub" size={13} box={24} />
                  </Link>
                }
                {...(session === undefined || stage?.openSession === undefined ? {} : { onOpen: () => stage.openSession!(session.id, "replace") })}
              />
              {control.failure === undefined ? null : (
                <div className="pl-[52px]">
                  <Refusal text={control.failure} />
                </div>
              )}
            </div>
          )
        })
      )}
      {loose.length === 0 ? null : <SessionRows sessions={loose} {...(stage === undefined ? {} : { stage })} />}
    </div>
  )
}
