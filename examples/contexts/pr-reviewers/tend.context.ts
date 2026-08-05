import {
  defineContext,
  local,
  type ContextProps,
  type Launch,
  type Tend,
} from "tend"
import { zellij } from "tend/terminals"

import { incomingPullRequests, pullRequestByNumber } from "./github"
import type { PullRequest, ReviewerCard, ReviewerRegion } from "./types"
import { boundedDisplayName, identityFromDisplayName } from "./display-name"
import { createCommandRunner } from "./command"
import {
  createReviewWorkspaces,
  reviewerContextId,
  type PreparedReview,
  type ReviewWorkspaces,
} from "./workspaces"

export const agentArgv = ["pi"] as const

const numberFrom = (displayName: string): number | undefined => {
  const match = identityFromDisplayName(displayName)?.match(/^#([1-9][0-9]*)$/)
  return match == null ? undefined : Number(match[1])
}

const launchFor = (
  pullRequest: PullRequest,
  prepared: PreparedReview,
): Launch => ({
  executable: "/bin/sh",
  args: [
    "-c",
    'while [ ! -f "$TEND_REVIEW_START" ]; do sleep 1; done; exec "$@"',
    "tend-review",
    ...agentArgv,
    `Review pull request ${pullRequest.url}.`,
  ],
  cwd: prepared.checkout,
  env: { TEND_REVIEW_START: prepared.signal },
})

const cardFor = (
  pullRequest: PullRequest,
  reviewing: boolean,
): ReviewerCard => ({
  title: reviewing ? "reviewing" : "waiting",
  chips: [
    `#${pullRequest.number}`,
    ...(pullRequest.checks.state === "running" ? ["CI running"] : []),
    ...(pullRequest.checks.state === "failing"
      ? ["CI failing", ...pullRequest.checks.failing]
      : []),
  ],
  ...(pullRequest.checks.state === "failing"
    ? { tone: "critical" as const }
    : pullRequest.checks.state === "running"
      ? { tone: "active" as const }
      : {}),
})

export const synchronizeReviewers = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  ctx: ContextProps,
  readPullRequests: () => Promise<PullRequest[]> = () =>
    incomingPullRequests(createCommandRunner(tend)),
  workspaces: ReviewWorkspaces = createReviewWorkspaces({
    runner: createCommandRunner(tend),
  }),
  readPullRequest: (number: number) => Promise<PullRequest> = (number) =>
    pullRequestByNumber(number, createCommandRunner(tend)),
): Promise<void> => {
  const incoming = await readPullRequests()
  const trackedByNumber = new Map(
    incoming.map((pullRequest) => [pullRequest.number, pullRequest]),
  )
  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    if (number === undefined || trackedByNumber.has(number)) continue
    const tracked = await readPullRequest(number)
    if (tracked.state === "MERGED") {
      await workspaces.remove(number)
      await tend.sessions.kill(session.id)
    } else {
      trackedByNumber.set(number, tracked)
    }
  }
  const pullRequests = [...trackedByNumber.values()]
  const sessionByNumber = new Map(
    ctx.sessions.flatMap((session) => {
      const number = numberFrom(session.displayName)
      return number === undefined ? [] : [[number, session] as const]
    }),
  )

  for (const pullRequest of pullRequests) {
    const prepared = await workspaces.prepare(pullRequest.number)
    const reviewing = await workspaces.started(pullRequest.number)
    const displayName = boundedDisplayName(
      `#${pullRequest.number}`,
      pullRequest.title,
    )
    const existing = sessionByNumber.get(pullRequest.number)
    if (existing !== undefined) {
      if (!existing.alive) await tend.sessions.revive(existing.id)
      if (existing.displayName !== displayName) {
        await tend.sessions.rename(existing.id, displayName)
      }
      await tend.sessions.draw(existing.id, cardFor(pullRequest, reviewing))
      continue
    }
    const spawned = await tend.sessions.spawn({
      displayName,
      launch: launchFor(pullRequest, prepared),
    })
    sessionByNumber.set(pullRequest.number, {
      id: spawned.id,
      displayName,
      alive: true,
    })
    await tend.sessions.draw(spawned.id, cardFor(pullRequest, reviewing))
  }

  await tend.draw({ pullRequests })
}

export const startReview = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  ctx: ContextProps,
  number: number,
  readPullRequests: () => Promise<PullRequest[]> = () =>
    incomingPullRequests(createCommandRunner(tend)),
  workspaces: ReviewWorkspaces = createReviewWorkspaces({
    runner: createCommandRunner(tend),
  }),
  readPullRequest: (number: number) => Promise<PullRequest> = (number) =>
    pullRequestByNumber(number, createCommandRunner(tend)),
): Promise<{ id: string }> => {
  const incoming = (await readPullRequests()).find(
    (candidate) => candidate.number === number,
  )
  const pullRequest = incoming ?? (await readPullRequest(number))
  const session = ctx.sessions.find(
    (candidate) => candidate.alive && numberFrom(candidate.displayName) === number,
  )
  if (pullRequest.state !== "OPEN" || session === undefined) {
    throw new Error("GitHub returned an invalid response.")
  }
  await workspaces.prepare(number)
  await workspaces.start(number)
  await tend.sessions.draw(session.id, cardFor(pullRequest, true))
  return { id: session.id }
}

export default defineContext<ReviewerRegion, ReviewerCard>({
  id: reviewerContextId,
  title: "PR Reviewers",
  machine: local({ terminal: zellij() }),
  loop: {
    every: "30s",
    run: synchronizeReviewers,
  },
  commands: {
    review: {
      description: "Start the waiting review session for an incoming pull request.",
      input: { number: "number" },
      run: (tend, input: { number: number }, ctx) =>
        startReview(tend, ctx, input.number),
    },
  },
})
