import {
  defineStation,
  local,
  type StationProps,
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
  reviewerStationId,
  type PreparedReview,
  type ReviewWorkspaces,
} from "./workspaces"

export const agentArgv = ["pi"] as const

const numberFrom = (displayName: string): number | undefined => {
  const match = identityFromDisplayName(displayName)?.match(/^#([1-9][0-9]*)$/)
  return match == null ? undefined : Number(match[1])
}

const displayNameFor = (pullRequest: PullRequest): string =>
  boundedDisplayName(`#${pullRequest.number}`, pullRequest.title)

const launchFor = (
  pullRequest: PullRequest,
  prepared: PreparedReview,
): Launch => ({
  executable: agentArgv[0],
  args: [...agentArgv.slice(1), `Review pull request ${pullRequest.url}.`],
  cwd: prepared.checkout,
})

const cardFor = (pullRequest: PullRequest): ReviewerCard => ({
  key: String(pullRequest.number),
  title: "reviewing",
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

export const observeReviewRequests = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  ctx: StationProps,
  readPullRequests: () => Promise<PullRequest[]> = () =>
    incomingPullRequests(createCommandRunner(tend, commandIo)),
  readPullRequest: (number: number) => Promise<PullRequest> = (number) =>
    pullRequestByNumber(number, createCommandRunner(tend, commandIo)),
): Promise<void> => {
  const byNumber = new Map(
    (await readPullRequests()).map((pullRequest) => [
      pullRequest.number,
      pullRequest,
    ]),
  )
  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    if (number === undefined || byNumber.has(number)) continue
    const tracked = await readPullRequest(number)
    if (tracked.state === "MERGED") {
      await tend.sessions.archive(session.id)
    } else {
      byNumber.set(number, tracked)
    }
  }

  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    const pullRequest = number === undefined ? undefined : byNumber.get(number)
    if (pullRequest === undefined) continue
    const displayName = displayNameFor(pullRequest)
    if (session.displayName !== displayName) {
      await tend.sessions.rename(session.id, { displayName, expectedIdentityRevision: session.identityRevision })
    }
    await tend.sessions.draw(session.id, cardFor(pullRequest))
  }

  await tend.draw({ pullRequests: [...byNumber.values()] })
}

export const startReview = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  ctx: StationProps,
  number: number,
  workspaces: ReviewWorkspaces = createReviewWorkspaces({
    environment: process.env,
    runner: createCommandRunner(tend, commandIo),
  }),
  readPullRequest: (number: number) => Promise<PullRequest> = (candidate) =>
    pullRequestByNumber(candidate, createCommandRunner(tend, commandIo)),
  buildLaunch: (pullRequest: PullRequest, prepared: PreparedReview) => Launch = launchFor,
): Promise<{ id: string }> => {
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error("The pull request number is invalid.")
  }
  const pullRequest = await readPullRequest(number)
  if (pullRequest.state !== "OPEN") {
    throw new Error(`Pull request #${number} is no longer open.`)
  }
  const displayName = displayNameFor(pullRequest)
  const existing = ctx.sessions.find(
    (session) => numberFrom(session.displayName) === number,
  )
  if (existing !== undefined) {
    if (!existing.alive) await tend.sessions.revive(existing.id, { then: "continue" })
    if (existing.displayName !== displayName) {
      await tend.sessions.rename(existing.id, { displayName, expectedIdentityRevision: existing.identityRevision })
    }
    await tend.sessions.draw(existing.id, cardFor(pullRequest))
    return { id: existing.id }
  }
  const prepared = await workspaces.prepare(number)
  const spawned = await tend.sessions.spawn({
    displayName,
    launch: buildLaunch(pullRequest, prepared),
  })
  await tend.sessions.draw(spawned.id, cardFor(pullRequest))
  return { id: spawned.id }
}

export const removeReviewCheckout = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  session: { displayName: string },
  workspaces: ReviewWorkspaces = createReviewWorkspaces({
    environment: process.env,
    runner: createCommandRunner(tend, commandIo),
  }),
): Promise<void> => {
  const number = numberFrom(session.displayName)
  if (number === undefined) return
  await workspaces.remove(number)
}

export const restoreReviewCheckout = async (
  tend: Tend<ReviewerRegion, ReviewerCard>,
  session: { displayName: string },
  workspaces: ReviewWorkspaces = createReviewWorkspaces({
    environment: process.env,
    runner: createCommandRunner(tend, commandIo),
  }),
): Promise<void> => {
  const number = numberFrom(session.displayName)
  if (number === undefined) return
  await workspaces.prepare(number)
}

const commandIo = {
  timers: {
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  spawn: Bun.spawn,
  signal: process.kill,
}

export default defineStation<ReviewerRegion, ReviewerCard>({
  id: reviewerStationId,
  title: "PR Reviewers",
  machine: local({ terminal: zellij() }),
  loop: {
    every: "30s",
    run: observeReviewRequests,
  },
  sessionLifecycle: {
    remove: (tend, event) => removeReviewCheckout(tend, event.session),
    restore: (tend, session) => restoreReviewCheckout(tend, session),
  },
  actions: {
    review: {
      description: "Start the review session for an incoming pull request.",
      input: { number: "number" },
      access: "user",
      run: (tend, input: { number: number }, ctx) =>
        startReview(tend, ctx, input.number),
    },
  },
})
