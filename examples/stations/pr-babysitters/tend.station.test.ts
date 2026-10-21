import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import station, {
  babysitPullRequest,
  observePullRequests,
} from "./tend.station"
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
      rename: async (id: string, identity: { displayName: string }) => {
        renamed.push([id, identity.displayName])
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend
  return { tend, regions, spawned, drawn, archived, renamed, revived }
}

describe("the PR Babysitters station", () => {
  test("draws the authored pull requests and starts nothing", async () => {
    const recording = recordingTend()

    await observePullRequests(
      recording.tend,
      { machine: "local", id: "pr-babysitters", title: "PR Babysitters", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [pullRequest],
    )

    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
    expect(recording.spawned).toEqual([])
    expect(recording.drawn).toEqual([])
    expect(recording.revived).toEqual([])
    expect(recording.archived).toEqual([])
  })

  test("leaves a resting babysitter resting", async () => {
    const recording = recordingTend()

    await observePullRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { machine: "local", id: "babysitter-dead", callsign: "called-babysitter-dead", identityRevision: 0, asks: [], displayName: "#42 · Ship canvas", alive: false },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [pullRequest],
    )

    expect(recording.revived).toEqual([])
    expect(recording.spawned).toEqual([])
  })

  test("draws CI trouble on a babysitter the user started", async () => {
    const recording = recordingTend()

    await observePullRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { machine: "local", id: "babysitter-live", callsign: "called-babysitter-live", identityRevision: 0, asks: [], displayName: "#42 · Ship canvas", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [pullRequest],
    )

    expect(recording.drawn).toEqual([
      [
        "babysitter-live",
        {
          key: "42",
          title: "babysitting",
          chips: ["#42", "CI failing", "test"],
          tone: "critical",
        },
      ],
    ])
  })

  test("Babysit re-reads the pull request and spawns one focused session", async () => {
    const recording = recordingTend()
    const read: number[] = []

    await expect(
      babysitPullRequest(
        recording.tend,
        { machine: "local", id: "pr-babysitters", title: "PR Babysitters", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        42,
        async (number) => {
          read.push(number)
          return pullRequest
        },
      ),
    ).resolves.toEqual({ id: "babysitter-1" })

    expect(read).toEqual([42])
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
        {
          key: "42",
          title: "babysitting",
          chips: ["#42", "CI failing", "test"],
          tone: "critical",
        },
      ],
    ])
  })

  test("Babysit refuses a pull request that is no longer open", async () => {
    const recording = recordingTend()

    await expect(
      babysitPullRequest(
        recording.tend,
        { machine: "local", id: "pr-babysitters", title: "PR Babysitters", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        42,
        async () => ({ ...pullRequest, state: "MERGED" }),
      ),
    ).rejects.toThrow("Pull request #42 is no longer open.")
    expect(recording.spawned).toEqual([])
  })

  test("Babysit refuses a pull request number GitHub cannot be asked for", async () => {
    const recording = recordingTend()

    await expect(
      babysitPullRequest(
        recording.tend,
        { machine: "local", id: "pr-babysitters", title: "PR Babysitters", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
        0,
        async () => pullRequest,
      ),
    ).rejects.toThrow("The pull request number is invalid.")
    expect(recording.spawned).toEqual([])
  })

  test("Babysit returns the session it already started, reviving it at rest", async () => {
    const recording = recordingTend()

    await expect(
      babysitPullRequest(
        recording.tend,
        {
          machine: "local",
          id: "pr-babysitters",
          title: "PR Babysitters",
          sessions: [
            { machine: "local", id: "babysitter-live", callsign: "called-babysitter-live", identityRevision: 0, asks: [], displayName: "#42 · Short", alive: false },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
        },
        42,
        async () => ({ ...pullRequest, title: "x".repeat(100) }),
      ),
    ).resolves.toEqual({ id: "babysitter-live" })

    expect(recording.spawned).toEqual([])
    expect(recording.revived).toEqual(["babysitter-live"])
    expect(recording.renamed[0]?.[0]).toBe("babysitter-live")
    expect(recording.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("Babysit bounds a Unicode pull request title", async () => {
    const recording = recordingTend()
    await babysitPullRequest(
      recording.tend,
      { machine: "local", id: "pr-babysitters", title: "PR Babysitters", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      42,
      async () => ({ ...pullRequest, title: "🧵".repeat(60) }),
    )
    const name = (recording.spawned[0] as { displayName: string }).displayName
    expect(name.length).toBeLessThanOrEqual(80)
    expect(name.startsWith("#42 · ")).toBe(true)
  })

  test("archives a babysitter after its pull request closes", async () => {
    const recording = recordingTend()

    await observePullRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { machine: "local", id: "old", callsign: "called-old", identityRevision: 0, asks: [], displayName: "#41 · Merged", alive: false },
          { machine: "local", id: "manual", callsign: "called-manual", identityRevision: 0, asks: [], displayName: "scratch", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [],
      async (number) => ({ ...pullRequest, number, state: "CLOSED" }),
    )

    expect(recording.archived).toEqual(["old"])
  })

  test("keeps an authored PR when the open-list feed briefly omits it", async () => {
    const recording = recordingTend()

    await observePullRequests(
      recording.tend,
      {
        machine: "local",
        id: "pr-babysitters",
        title: "PR Babysitters",
        sessions: [
          { machine: "local", id: "existing", callsign: "called-existing", identityRevision: 0, asks: [], displayName: "#42 · Ship canvas", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [],
      async () => pullRequest,
    )

    expect(recording.archived).toEqual([])
    expect(recording.spawned).toEqual([])
    expect(recording.drawn[0]?.[0]).toBe("existing")
    expect(recording.regions).toEqual([{ pullRequests: [pullRequest] }])
  })

  test("declares the automatic loop and the user-only Babysit action", () => {
    expect(station.id).toBe("pr-babysitters")
    expect(station.title).toBe("PR Babysitters")
    expect(station.loop?.every).toBe("30s")
    expect(Object.keys(station.actions ?? {})).toEqual(["babysit"])
    expect(station.actions?.babysit?.access).toBe("user")
    expect(station.actions?.babysit?.description).toBe(
      "Start one babysitting session for an authored pull request.",
    )
  })
})
