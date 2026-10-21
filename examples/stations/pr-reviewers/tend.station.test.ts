import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import station, {
  observeReviewRequests,
  removeReviewCheckout,
  restoreReviewCheckout,
  startReview,
} from "./tend.station"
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
  const archived: string[] = []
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
      rename: async (id: string, identity: { displayName: string }) => {
        renamed.push([id, identity.displayName])
      },
      archive: async (id: string) => {
        archived.push(id)
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend<ReviewerRegion, ReviewerCard>
  return { tend, regions, spawned, drawn, archived, renamed, revived }
}

const recordingWorkspaces = () => {
  const prepares: number[] = []
  const removals: number[] = []
  const workspaces: ReviewWorkspaces = {
    prepare: async (number) => {
      prepares.push(number)
      return { checkout: `/state/pr-${number}` }
    },
    remove: async (number) => {
      removals.push(number)
    },
  }
  return { workspaces, prepares, removals }
}

describe("the PR Reviewers station", () => {
  test("draws the incoming review requests and prepares nothing", async () => {
    const recording = recordingTend()

    await observeReviewRequests(
      recording.tend,
      { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [pullRequest],
    )

    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
    expect(recording.spawned).toEqual([])
    expect(recording.drawn).toEqual([])
    expect(recording.revived).toEqual([])
    expect(recording.archived).toEqual([])
  })

  test("leaves a resting reviewer resting", async () => {
    const recording = recordingTend()

    await observeReviewRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { machine: "local", id: "reviewer-dead", callsign: "called-reviewer-dead", identityRevision: 0, asks: [], displayName: "#42 · Ship canvas", alive: false },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [pullRequest],
    )

    expect(recording.revived).toEqual([])
    expect(recording.spawned).toEqual([])
  })

  test("Review point-reads, prepares the checkout, then spawns one session", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    const order: string[] = []
    workspace.workspaces.prepare = async (number) => {
      order.push("prepare")
      workspace.prepares.push(number)
      return { checkout: `/state/pr-${number}` }
    }

    await expect(
      startReview(
        recording.tend,
        { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        42,
        workspace.workspaces,
        async (number) => {
          order.push(`read:${number}`)
          return pullRequest
        },
      ),
    ).resolves.toEqual({ id: "reviewer-1" })

    expect(order).toEqual(["read:42", "prepare"])
    expect(workspace.prepares).toEqual([42])
    expect(recording.spawned).toEqual([
      {
        displayName: "#42 · Ship canvas",
        launch: {
          executable: "pi",
          args: [
            "Review pull request https://github.com/brianjmeier/michiadas/pull/42.",
          ],
          cwd: "/state/pr-42",
        },
      },
    ])
    expect(recording.drawn).toEqual([
      [
        "reviewer-1",
        { key: "42", title: "reviewing", chips: ["#42", "CI running"], tone: "active" },
      ],
    ])
  })

  test("Review refuses a pull request that is no longer open, before preparing", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await expect(
      startReview(
        recording.tend,
        { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        42,
        workspace.workspaces,
        async () => ({ ...pullRequest, state: "MERGED" }),
      ),
    ).rejects.toThrow("Pull request #42 is no longer open.")
    expect(workspace.prepares).toEqual([])
    expect(recording.spawned).toEqual([])
  })

  test("Review builds the supplied launch from the point-read and prepared checkout", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    const current = { ...pullRequest, title: "Current review scope" }
    await startReview(
      recording.tend,
      { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      current.number,
      workspace.workspaces,
      async () => current,
      (found, prepared) => ({ executable: "/runtime/bun", args: ["/owned/review.ts", found.url],
        cwd: prepared.checkout, env: { REVIEW_TITLE: found.title } }),
    )
    expect(recording.spawned).toEqual([{
      displayName: "#42 · Current review scope",
      launch: { executable: "/runtime/bun", args: ["/owned/review.ts", current.url],
        cwd: "/state/pr-42", env: { REVIEW_TITLE: "Current review scope" } },
    }])
  })

  test("Review refuses a pull request number GitHub cannot be asked for", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await expect(
      startReview(
        recording.tend,
        { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        0,
        workspace.workspaces,
        async () => pullRequest,
      ),
    ).rejects.toThrow("The pull request number is invalid.")
    expect(workspace.prepares).toEqual([])
    expect(recording.spawned).toEqual([])
  })

  test("Review returns the session it already started, reviving it at rest", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await expect(
      startReview(
        recording.tend,
        {
          machine: "local",
          id: "pr-reviewers",
          title: "PR Reviewers",
          sessions: [
            { machine: "local", id: "reviewer-live", callsign: "called-reviewer-live", identityRevision: 0, asks: [], displayName: "#42 · Short", alive: false },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
        },
        42,
        workspace.workspaces,
        async () => ({ ...pullRequest, title: "x".repeat(100) }),
      ),
    ).resolves.toEqual({ id: "reviewer-live" })

    expect(workspace.prepares).toEqual([])
    expect(recording.spawned).toEqual([])
    expect(recording.revived).toEqual(["reviewer-live"])
    expect(recording.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("Review bounds a Unicode pull request title", async () => {
    const recording = recordingTend()
    await startReview(
      recording.tend,
      { machine: "local", id: "pr-reviewers", title: "PR Reviewers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      42,
      recordingWorkspaces().workspaces,
      async () => ({ ...pullRequest, title: "🧵".repeat(60) }),
    )
    const name = (recording.spawned[0] as { displayName: string }).displayName
    expect(name.length).toBeLessThanOrEqual(80)
    expect(name.startsWith("#42 · ")).toBe(true)
  })

  test("a merged pull request's session leaves through archive", async () => {
    const recording = recordingTend()

    await observeReviewRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { machine: "local", id: "reviewing", callsign: "called-reviewing", identityRevision: 0, asks: [], displayName: "#41 · Reviewing", alive: true },
          { machine: "local", id: "manual", callsign: "called-manual", identityRevision: 0, asks: [], displayName: "scratch", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [],
      async (number) => ({ ...pullRequest, number, state: "MERGED" }),
    )

    expect(recording.archived).toEqual(["reviewing"])
  })

  test("the lifecycle hook removes the checkout of the session leaving", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await removeReviewCheckout(
      recording.tend,
      { displayName: "#42 · Ship canvas" },
      workspace.workspaces,
    )
    expect(workspace.removals).toEqual([42])

    await removeReviewCheckout(
      recording.tend,
      { displayName: "scratch" },
      workspace.workspaces,
    )
    expect(workspace.removals).toEqual([42])
  })

  test("a failed checkout removal refuses the archive", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    workspace.workspaces.remove = async () => {
      throw new Error("cleanup failed")
    }

    await expect(
      removeReviewCheckout(
        recording.tend,
        { displayName: "#42 · Ship canvas" },
        workspace.workspaces,
      ),
    ).rejects.toThrow("cleanup failed")
  })

  test("the lifecycle hook re-prepares the checkout of the session returning", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()

    await restoreReviewCheckout(
      recording.tend,
      { displayName: "#42 · Ship canvas" },
      workspace.workspaces,
    )
    expect(workspace.prepares).toEqual([42])

    await restoreReviewCheckout(
      recording.tend,
      { displayName: "scratch" },
      workspace.workspaces,
    )
    expect(workspace.prepares).toEqual([42])
  })

  test("a restore retried after a refusal re-prepares the same checkout", async () => {
    const recording = recordingTend()
    const workspace = recordingWorkspaces()
    let refuse = true
    const prepare = workspace.workspaces.prepare
    workspace.workspaces.prepare = async (number) => {
      if (refuse) {
        refuse = false
        throw new Error("The review checkout is not clean.")
      }
      return prepare(number)
    }

    await expect(
      restoreReviewCheckout(
        recording.tend,
        { displayName: "#42 · Ship canvas" },
        workspace.workspaces,
      ),
    ).rejects.toThrow("The review checkout is not clean.")

    await restoreReviewCheckout(
      recording.tend,
      { displayName: "#42 · Ship canvas" },
      workspace.workspaces,
    )
    expect(workspace.prepares).toEqual([42])
  })

  test("keeps an open PR after its review request is satisfied", async () => {
    const recording = recordingTend()

    await observeReviewRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-reviewers",
        title: "PR Reviewers",
        sessions: [
          { machine: "local", id: "reviewed", callsign: "called-reviewed", identityRevision: 0, asks: [], displayName: "#42 · Ship canvas", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [],
      async () => pullRequest,
    )

    expect(recording.archived).toEqual([])
    expect(recording.drawn).toContainEqual([
      "reviewed",
      { key: "42", title: "reviewing", chips: ["#42", "CI running"], tone: "active" },
    ])
    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
  })

  test("declares the automatic loop, the user-only Review action, and its lifecycle hook", () => {
    expect(station.id).toBe("pr-reviewers")
    expect(station.title).toBe("PR Reviewers")
    expect(station.loop?.every).toBe("30s")
    expect(Object.keys(station.actions ?? {})).toEqual(["review"])
    expect(station.actions?.review?.access).toBe("user")
    expect(station.actions?.review?.description).toBe(
      "Start the review session for an incoming pull request.",
    )
    expect(typeof station.sessionLifecycle?.remove).toBe("function")
    expect(typeof station.sessionLifecycle?.restore).toBe("function")
  })
})
