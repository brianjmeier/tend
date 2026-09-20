import {
  defineStation,
  local,
  type StationProps,
  type Launch,
  type Tend,
} from "tend"
import { zellij } from "tend/terminals"

import { authoredPullRequests, pullRequestByNumber } from "./github"
import type {
  BabysitterCard,
  BabysitterRegion,
  PullRequest,
} from "./types"
import { boundedDisplayName, identityFromDisplayName } from "./display-name"
import { createCommandRunner } from "./command"

export const agentArgv = ["pi"] as const

const numberFrom = (displayName: string): number | undefined => {
  const match = identityFromDisplayName(displayName)?.match(/^#([1-9][0-9]*)$/)
  return match == null ? undefined : Number(match[1])
}

const displayNameFor = (pullRequest: PullRequest): string =>
  boundedDisplayName(`#${pullRequest.number}`, pullRequest.title)

const launchFor = (pullRequest: PullRequest): Launch => ({
  executable: agentArgv[0],
  args: [
    ...agentArgv.slice(1),
    `Babysit pull request ${pullRequest.url}. Keep it moving until it merges.`,
  ],
})

const cardFor = (pullRequest: PullRequest): BabysitterCard => ({
  key: String(pullRequest.number),
  title: "babysitting",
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

/**
 * Discovery draws objects only (§13). The loop reads the authored pull
 * requests, keeps the cards of the sessions the user already started honest,
 * and archives a babysitter whose pull request has left the world. It never
 * spawns and never revives: observation is not execution (§11).
 */
export const observePullRequests = async (
  tend: Tend<BabysitterRegion, BabysitterCard>,
  ctx: StationProps,
  readPullRequests: () => Promise<PullRequest[]> = () =>
    authoredPullRequests(createCommandRunner(tend)),
  readPullRequest: (number: number) => Promise<PullRequest> = (number) =>
    pullRequestByNumber(number, createCommandRunner(tend)),
): Promise<void> => {
  const byNumber = new Map(
    (await readPullRequests()).map((pullRequest) => [
      pullRequest.number,
      pullRequest,
    ]),
  )
  /* A session outlives one page of the feed: ask GitHub about its pull
     request directly before concluding the work here is over. */
  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    if (number === undefined || byNumber.has(number)) continue
    const tracked = await readPullRequest(number)
    if (tracked.state === "OPEN") {
      byNumber.set(number, tracked)
    } else {
      await tend.sessions.archive(session.id)
    }
  }

  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    const pullRequest = number === undefined ? undefined : byNumber.get(number)
    if (pullRequest === undefined) continue
    const displayName = displayNameFor(pullRequest)
    if (session.displayName !== displayName) {
      await tend.sessions.rename(session.id, { displayName })
    }
    await tend.sessions.draw(session.id, cardFor(pullRequest))
  }

  await tend.draw({ pullRequests: [...byNumber.values()] })
}

/**
 * The user's word (§13): re-read the chosen pull request, refuse a stale
 * identity, and spawn the one focused session that babysits it. Clicking
 * Babysit again returns the session already on the board.
 */
export const babysitPullRequest = async (
  tend: Tend<BabysitterRegion, BabysitterCard>,
  ctx: StationProps,
  number: number,
  readPullRequest: (number: number) => Promise<PullRequest> = (candidate) =>
    pullRequestByNumber(candidate, createCommandRunner(tend)),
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
    if (!existing.alive) await tend.sessions.revive(existing.id)
    if (existing.displayName !== displayName) {
      await tend.sessions.rename(existing.id, { displayName })
    }
    await tend.sessions.draw(existing.id, cardFor(pullRequest))
    return { id: existing.id }
  }
  const spawned = await tend.sessions.spawn({
    displayName,
    launch: launchFor(pullRequest),
  })
  await tend.sessions.draw(spawned.id, cardFor(pullRequest))
  return { id: spawned.id }
}

export default defineStation<BabysitterRegion, BabysitterCard>({
  id: "pr-babysitters",
  title: "PR Babysitters",
  machine: local({ terminal: zellij() }),
  loop: {
    every: "30s",
    run: observePullRequests,
  },
  actions: {
    babysit: {
      description: "Start one babysitting session for an authored pull request.",
      input: { number: "number" },
      access: "user",
      run: (tend, input: { number: number }, ctx) =>
        babysitPullRequest(tend, ctx, input.number),
    },
  },
})
