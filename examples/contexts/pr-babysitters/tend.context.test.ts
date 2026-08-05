import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import context, { synchronizeBabysitters } from "./tend.context"
import type { BabysitterCard, PullRequest } from "./types"

const pullRequest: PullRequest = {
  number: 42,
  title: "Ship canvas",
  url: "https://github.com/brianjmeier/michiadas/pull/42",
  state: "OPEN",
  headRefName: "canvas",
  baseRefName: "main",
  isCrossRepository: false,
  checks: { state: "failing", failing: ["test"] },
}

const recordingTend = () => {
  const regions: unknown[] = []
  const spawned: unknown[] = []
  const drawn: Array<[string, BabysitterCard]> = []
  const archived: string[] = []
  const renamed: Array<[string, string]> = []
  const revived: string[] = []
  const tend = {
    draw: async (region: unknown) => {
      regions.push(region)
    },
    sessions: {
      spawn: async (input: unknown) => {
        spawned.push(input)
        return { id: `babysitter-${spawned.length}` }
      },
      draw: async (id: string, card: BabysitterCard) => {
        drawn.push([id, card])
      },
      archive: async (id: string) => {
        archived.push(id)
      },
      rename: async (id: string, name: string) => {
        renamed.push([id, name])
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend
  return { tend, regions, spawned, drawn, archived, renamed, revived }
}

describe("the PR Babysitters context", () => {
  test("spawns one authored-PR babysitter and puts CI trouble on its card", async () => {
    const recording = recordingTend()

    await synchronizeBabysitters(
      recording.tend,
      { id: "pr-babysitters", title: "PR Babysitters", sessions: [] },
      async () => [pullRequest],
    )

    expect(recording.spawned).toEqual([
      {
        displayName: "#42 · Ship canvas",
        launch: {
          executable: "pi",
          args: [
            "Babysit pull request https://github.com/brianjmeier/michiadas/pull/42. Keep it moving until it merges.",
          ],
        },
      },
    ])
    expect(recording.drawn).toEqual([
      [
        "babysitter-1",
        { chips: ["#42", "CI failing", "test"], tone: "critical" },
      ],
    ])
    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
  })

  test("archives a babysitter after its pull request closes", async () => {
    const recording = recordingTend()

    await synchronizeBabysitters(
      recording.tend,
      {
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { id: "old", displayName: "#41 · Merged", alive: false },
          { id: "manual", displayName: "scratch", alive: true },
        ],
      },
      async () => [],
      async (number) => ({
        ...pullRequest,
        number,
        state: "CLOSED",
      }),
    )

    expect(recording.archived).toEqual(["old"])
  })

  test("keeps an authored PR when the open-list feed briefly omits it", async () => {
    const recording = recordingTend()

    await synchronizeBabysitters(
      recording.tend,
      {
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { id: "existing", displayName: "#42 · Ship canvas", alive: true },
        ],
      },
      async () => [],
      async () => pullRequest,
    )

    expect(recording.archived).toEqual([])
    expect(recording.spawned).toEqual([])
    expect(recording.drawn[0]?.[0]).toBe("existing")
    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
  })

  test("bounds Unicode PR names and renames a short title to a long one", async () => {
    const spawned = recordingTend()
    await synchronizeBabysitters(
      spawned.tend,
      { id: "pr-babysitters", title: "PR Babysitters", sessions: [] },
      async () => [{ ...pullRequest, title: "🧵".repeat(60) }],
    )
    const name = (spawned.spawned[0] as { displayName: string }).displayName
    expect(name.length).toBeLessThanOrEqual(80)
    expect(name.startsWith("#42 · ")).toBe(true)

    const existing = recordingTend()
    await synchronizeBabysitters(
      existing.tend,
      {
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { id: "babysitter-live", displayName: "#42 · Short", alive: true },
        ],
      },
      async () => [{ ...pullRequest, title: "x".repeat(100) }],
    )
    expect(existing.renamed[0]?.[0]).toBe("babysitter-live")
    expect(existing.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("revives the stable babysitter for an authored open PR", async () => {
    const recording = recordingTend()
    await synchronizeBabysitters(
      recording.tend,
      {
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { id: "babysitter-dead", displayName: "#42 · Ship canvas", alive: false },
        ],
      },
      async () => [pullRequest],
    )

    expect(recording.revived).toEqual(["babysitter-dead"])
    expect(recording.spawned).toEqual([])
  })

  test("declares an automatic loop and no command", () => {
    expect(context.id).toBe("pr-babysitters")
    expect(context.title).toBe("PR Babysitters")
    expect(context.loop?.every).toBe("30s")
    expect(context.commands).toBeUndefined()
  })
})
