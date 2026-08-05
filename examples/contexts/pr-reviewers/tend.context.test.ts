import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import context, {
  startReview,
  synchronizeReviewers,
} from "./tend.context"
import type { PullRequest, ReviewerCard, ReviewerRegion } from "./types"
import type { ReviewWorkspaces } from "./workspaces"

const pullRequest: PullRequest = {
  number: 42,
  title: "Ship canvas",
  url: "https://github.com/brianjmeier/michiadas/pull/42",
  state: "OPEN",
  headRefName: "canvas",
  baseRefName: "main",
  isCrossRepository: false,
  checks: { state: "running", failing: [] },
}

const recordingTend = () => {
  const regions: ReviewerRegion[] = []
  const spawned: unknown[] = []
  const drawn: Array<[string, ReviewerCard]> = []
  const killed: string[] = []
  const renamed: Array<[string, string]> = []
  const revived: string[] = []
  const tend = {
    draw: async (region: ReviewerRegion) => {
      regions.push(region)
    },
    sessions: {
      spawn: async (input: unknown) => {
        spawned.push(input)
        return { id: `reviewer-${spawned.length}` }
      },
      draw: async (id: string, card: ReviewerCard) => {
        drawn.push([id, card])
      },
      rename: async (id: string, displayName: string) => {
        renamed.push([id, displayName])
      },
      kill: async (id: string) => {
        killed.push(id)
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend<ReviewerRegion, ReviewerCard>
  return { tend, regions, spawned, drawn, killed, renamed, revived }
}

const recordingWorkspaces = () => {
  const prepares: number[] = []
  const starts: number[] = []
  const removals: number[] = []
  const started = new Set<number>()
  const workspaces: ReviewWorkspaces = {
    prepare: async (number) => {
      prepares.push(number)
      return {
        checkout: `/state/pr-${number}`,
        signal: `/state/pr-${number}/.tend-review`,
      }
    },
    start: async (number) => {
      starts.push(number)
      started.add(number)
    },
    started: async (number) => started.has(number),
    remove: async (number) => {
      removals.push(number)
    },
  }
  return { workspaces, prepares, starts, removals, started }
}

describe("the PR Reviewers context", () => {
  test("spawns one incoming PR session waiting in its checkout", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await synchronizeReviewers(
      recording.tend,
      { id: "pr-reviewers", title: "PR Reviewers", sessions: [] },
      async () => [pullRequest],
      workspace.workspaces,
    )

    expect(recording.spawned).toEqual([
      {
        displayName: "#42 · Ship canvas",
        launch: {
          executable: "/bin/sh",
          args: [
            "-c",
            'while [ ! -f "$TEND_REVIEW_START" ]; do sleep 1; done; exec "$@"',
            "tend-review",
            "pi",
            "Review pull request https://github.com/brianjmeier/michiadas/pull/42.",
          ],
          cwd: "/state/pr-42",
          env: { TEND_REVIEW_START: "/state/pr-42/.tend-review" },
        },
      },
    ])
    expect(recording.drawn).toEqual([
      [
        "reviewer-1",
        { title: "waiting", chips: ["#42", "CI running"], tone: "active" },
      ],
    ])
  })

  test("Review signals the same waiting session and redraws it", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    const props = {
      id: "pr-reviewers",
      title: "PR Reviewers",
      sessions: [
        { id: "reviewer-live", displayName: "#42 · Ship canvas", alive: true },
      ],
    }

    await expect(
      startReview(
        recording.tend,
        props,
        42,
        async () => [pullRequest],
        workspace.workspaces,
      ),
    ).resolves.toEqual({ id: "reviewer-live" })
    expect(workspace.prepares).toEqual([42])
    expect(workspace.starts).toEqual([42])
    expect(recording.spawned).toEqual([])
    expect(recording.drawn).toEqual([
      [
        "reviewer-live",
        { title: "reviewing", chips: ["#42", "CI running"], tone: "active" },
      ],
    ])
  })

  test("Review keeps working after an open PR leaves the review-request feed", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    const props = {
      id: "pr-reviewers",
      title: "PR Reviewers",
      sessions: [
        { id: "reviewer-live", displayName: "#42 · Ship canvas", alive: true },
      ],
    }

    await expect(
      startReview(
        recording.tend,
        props,
        42,
        async () => [],
        workspace.workspaces,
        async () => pullRequest,
      ),
    ).resolves.toEqual({ id: "reviewer-live" })
    expect(workspace.starts).toEqual([42])
  })

  test("merged PRs kill and clear waiting and reviewing checkouts alike", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    workspace.started.add(41)

    await synchronizeReviewers(
      recording.tend,
      {
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { id: "waiting", displayName: "#40 · Waiting", alive: true },
          { id: "reviewing", displayName: "#41 · Reviewing", alive: true },
          { id: "manual", displayName: "scratch", alive: true },
        ],
      },
      async () => [],
      workspace.workspaces,
      async (number) => ({
        ...pullRequest,
        number,
        state: "MERGED",
      }),
    )

    expect(recording.killed).toEqual(["waiting", "reviewing"])
    expect(workspace.removals).toEqual([40, 41])
  })

  test("keeps a merged session until its checkout cleanup succeeds", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    workspace.workspaces.remove = async (number) => {
      workspace.removals.push(number)
      throw new Error("cleanup failed")
    }

    await expect(
      synchronizeReviewers(
        recording.tend,
        {
          id: "pr-reviewers",
          title: "PR Reviewers",
          sessions: [
            { id: "merged", displayName: "#42 · Ship canvas", alive: true },
          ],
        },
        async () => [],
        workspace.workspaces,
        async () => ({ ...pullRequest, state: "MERGED" }),
      ),
    ).rejects.toThrow("cleanup failed")

    expect(workspace.removals).toEqual([42])
    expect(recording.killed).toEqual([])
  })

  test("keeps an open PR after its review request is satisfied", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    workspace.started.add(42)

    await synchronizeReviewers(
      recording.tend,
      {
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { id: "reviewed", displayName: "#42 · Ship canvas", alive: true },
        ],
      },
      async () => [],
      workspace.workspaces,
      async () => pullRequest,
    )

    expect(recording.killed).toEqual([])
    expect(workspace.removals).toEqual([])
    expect(recording.drawn).toContainEqual([
      "reviewed",
      { title: "reviewing", chips: ["#42", "CI running"], tone: "active" },
    ])
    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
  })

  test("bounds Unicode PR names and renames a short title to a long one", async () => {
    const workspace = recordingWorkspaces()
    const spawned = recordingTend()
    await synchronizeReviewers(
      spawned.tend,
      { id: "pr-reviewers", title: "PR Reviewers", sessions: [] },
      async () => [{ ...pullRequest, title: "🧵".repeat(60) }],
      workspace.workspaces,
    )
    const name = (spawned.spawned[0] as { displayName: string }).displayName
    expect(name.length).toBeLessThanOrEqual(80)
    expect(name.startsWith("#42 · ")).toBe(true)

    const existing = recordingTend()
    await synchronizeReviewers(
      existing.tend,
      {
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { id: "reviewer-live", displayName: "#42 · Short", alive: true },
        ],
      },
      async () => [{ ...pullRequest, title: "x".repeat(100) }],
      workspace.workspaces,
    )
    expect(existing.renamed[0]?.[0]).toBe("reviewer-live")
    expect(existing.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("revives the stable reviewer for an incoming open PR", async () => {
    const recording = recordingTend()
    await synchronizeReviewers(
      recording.tend,
      {
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { id: "reviewer-dead", displayName: "#42 · Ship canvas", alive: false },
        ],
      },
      async () => [pullRequest],
      recordingWorkspaces().workspaces,
    )

    expect(recording.revived).toEqual(["reviewer-dead"])
    expect(recording.spawned).toEqual([])
  })

  test("declares the automatic loop and Review command", () => {
    expect(context.id).toBe("pr-reviewers")
    expect(context.title).toBe("PR Reviewers")
    expect(context.loop?.every).toBe("30s")
    expect(Object.keys(context.commands ?? {})).toEqual(["review"])
    expect(context.commands?.review?.description).toBe(
      "Start the waiting review session for an incoming pull request.",
    )
  })
})
