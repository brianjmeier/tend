import {
  defineContext,
  local,
  type ContextProps,
  type Launch,
  type Tend,
} from "tend"
import { zellij } from "tend/terminals"

import { pullRequestByNumber, watchedPullRequests } from "./github"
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

const launchFor = (pullRequest: PullRequest): Launch => ({
  executable: agentArgv[0],
  args: [
    ...agentArgv.slice(1),
    `Babysit pull request ${pullRequest.url}. Keep it moving until it merges.`,
  ],
})

const cardFor = (pullRequest: PullRequest): BabysitterCard => {
  const chips = [
    `#${pullRequest.number}`,
    ...(pullRequest.checks.state === "running" ? ["CI running"] : []),
    ...(pullRequest.checks.state === "failing"
      ? ["CI failing", ...pullRequest.checks.failing]
      : []),
  ]
  return {
    chips,
    ...(pullRequest.checks.state === "failing"
      ? { tone: "critical" as const }
      : pullRequest.checks.state === "running"
        ? { tone: "active" as const }
        : {}),
  }
}

export const synchronizeBabysitters = async (
  tend: Tend<BabysitterRegion, BabysitterCard>,
  ctx: ContextProps,
  readPullRequests: () => Promise<PullRequest[]> = () =>
    watchedPullRequests(createCommandRunner(tend)),
  readPullRequest: (number: number) => Promise<PullRequest> = (number) =>
    pullRequestByNumber(number, createCommandRunner(tend)),
): Promise<void> => {
  const trackedByNumber = new Map(
    (await readPullRequests()).map((pullRequest) => [pullRequest.number, pullRequest]),
  )
  for (const session of ctx.sessions) {
    const number = numberFrom(session.displayName)
    if (number === undefined || trackedByNumber.has(number)) continue
    const tracked = await readPullRequest(number)
    if (tracked.state === "OPEN") {
      trackedByNumber.set(number, tracked)
    } else {
      await tend.sessions.archive(session.id)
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
      await tend.sessions.draw(existing.id, cardFor(pullRequest))
      continue
    }
    const spawned = await tend.sessions.spawn({
      displayName,
      launch: launchFor(pullRequest),
    })
    sessionByNumber.set(pullRequest.number, {
      id: spawned.id,
      displayName,
      alive: true,
    })
    await tend.sessions.draw(spawned.id, cardFor(pullRequest))
  }

  await tend.draw({ pullRequests })
}

export default defineContext<BabysitterRegion, BabysitterCard>({
  id: "pr-babysitters",
  title: "PR Babysitters",
  machine: local({ terminal: zellij() }),
  loop: {
    every: "30s",
    run: synchronizeBabysitters,
  },
})
