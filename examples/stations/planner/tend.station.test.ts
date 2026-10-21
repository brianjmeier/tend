import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import station, { planTicket, refreshPlanner } from "./tend.station"
import type { LinearTicket, PlannerRegion } from "./types"

const ticket: LinearTicket = {
  identifier: "TEN-16",
  title: "Ship planner",
  url: "https://linear.app/tend/issue/TEN-16",
  project: "Canvas",
}

const recordingTend = () => {
  const regions: PlannerRegion[] = []
  const spawned: unknown[] = []
  const renamed: Array<[string, string]> = []
  const revived: string[] = []
  const tend = {
    draw: async (region: PlannerRegion) => {
      regions.push(region)
    },
    sessions: {
      spawn: async (input: unknown) => {
        spawned.push(input)
        return { id: `plan-${spawned.length}` }
      },
      rename: async (id: string, identity: { displayName: string }) => {
        renamed.push([id, identity.displayName])
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend<PlannerRegion>
  return { tend, regions, spawned, renamed, revived }
}

describe("the Planner station", () => {
  test("draws assigned tickets in the default region shape and starts nothing", async () => {
    const recording = recordingTend()

    await refreshPlanner(
      recording.tend,
      { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [ticket],
    )

    expect(recording.regions).toEqual([
      {
        sections: [
          {
            label: "Canvas",
            items: [
              {
                key: "TEN-16",
                title: "Ship planner",
                chips: ["TEN-16"],
                href: "https://linear.app/tend/issue/TEN-16",
                action: {
                  label: "Plan",
                  name: "plan",
                  input: { identifier: "TEN-16" },
                },
              },
            ],
          },
        ],
      },
    ])
    expect(recording.spawned).toEqual([])
    expect(recording.revived).toEqual([])
    expect(recording.renamed).toEqual([])
  })

  test("a ticket whose session exists draws the session standing in its place", async () => {
    const recording = recordingTend()

    await refreshPlanner(
      recording.tend,
      {
        machine: "local",
        id: "planner",
        title: "Planner",
        sessions: [
          { machine: "local", id: "plan-live", callsign: "called-plan-live", identityRevision: 0, asks: [], displayName: "TEN-16 · Ship planner", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [ticket],
    )

    const item = recording.regions[0]?.sections?.[0]?.items?.[0]
    expect(item?.sessionId).toBe("plan-live")
    expect(item?.action).toBeUndefined()
  })

  test("no assigned tickets draws the empty note, not an empty grid", async () => {
    const recording = recordingTend()

    await refreshPlanner(
      recording.tend,
      { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [],
    )

    expect(recording.regions).toEqual([
      { note: "No assigned tickets.", sections: [] },
    ])
  })

  test("Plan names one new session for the refetched ticket", async () => {
    const recording = recordingTend()

    const result = await planTicket(
      recording.tend,
      { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      "TEN-16",
      async () => [ticket],
    )

    expect(recording.spawned).toEqual([
      {
        displayName: "TEN-16 · Ship planner",
        launch: {
          executable: "pi",
          args: ["Plan Linear ticket TEN-16: Ship planner."],
        },
      },
    ])
    expect(result).toEqual({ id: "plan-1" })
  })

  test("Plan returns the existing live ticket session and refuses stale input", async () => {
    const recording = recordingTend()
    const props = {
      machine: "local",
      id: "planner",
      title: "Planner",
      sessions: [
        { machine: "local", id: "plan-live", callsign: "called-plan-live", identityRevision: 0, asks: [], displayName: "TEN-16 · Ship planner", alive: true },
      ],
      requests: [],
      asked: [], fallback: null, signal: new AbortController().signal,
    }

    await expect(
      planTicket(recording.tend, props, "TEN-16", async () => [ticket]),
    ).resolves.toEqual({ id: "plan-live" })
    expect(recording.spawned).toEqual([])
    await expect(
      planTicket(recording.tend, props, "TEN-99", async () => [ticket]),
    ).rejects.toThrow("TEN-99 is no longer an assigned ticket.")
  })

  test("Plan passes the refetched ticket to the supplied launch builder", async () => {
    const recording = recordingTend()
    const current = { ...ticket, title: "Current planning scope" }
    await planTicket(
      recording.tend,
      { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      ticket.identifier,
      async () => [current],
      (found) => ({ executable: "/runtime/bun", args: ["/owned/plan.ts", found.identifier, found.title],
        cwd: "/work/planning", env: { PLAN_SOURCE: found.url } }),
    )
    expect(recording.spawned).toEqual([{
      displayName: "TEN-16 · Current planning scope",
      launch: { executable: "/runtime/bun", args: ["/owned/plan.ts", "TEN-16", "Current planning scope"],
        cwd: "/work/planning", env: { PLAN_SOURCE: current.url } },
    }])
  })

  test("Plan revives the stable dead ticket session instead of duplicating it", async () => {
    const recording = recordingTend()
    await expect(
      planTicket(
        recording.tend,
        {
          machine: "local",
          id: "planner",
          title: "Planner",
          sessions: [
            { machine: "local", id: "plan-dead", callsign: "called-plan-dead", identityRevision: 0, asks: [], displayName: "TEN-16 · Ship planner", alive: false },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
        },
        "TEN-16",
        async () => [ticket],
      ),
    ).resolves.toEqual({ id: "plan-dead" })
    expect(recording.revived).toEqual(["plan-dead"])
    expect(recording.spawned).toEqual([])
  })

  test("concurrent Plan calls share one ticket session", async () => {
    const recording = recordingTend()
    const props = { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal }

    const [first, second] = await Promise.all([
      planTicket(recording.tend, props, "TEN-16", async () => [ticket]),
      planTicket(recording.tend, props, "TEN-16", async () => [ticket]),
    ])

    expect(recording.spawned).toHaveLength(1)
    expect(first).toEqual(second)
  })

  test("bounds Unicode planning names and renames a short title to a long one", async () => {
    const spawned = recordingTend()
    await planTicket(
      spawned.tend,
      { machine: "local", id: "planner", title: "Planner", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      "TEN-16",
      async () => [{ ...ticket, title: "🧵".repeat(60) }],
    )
    const name = (spawned.spawned[0] as { displayName: string }).displayName
    expect(name.length).toBeLessThanOrEqual(80)
    expect(name.startsWith("TEN-16 · ")).toBe(true)

    const existing = recordingTend()
    await planTicket(
      existing.tend,
      {
        machine: "local",
        id: "planner",
        title: "Planner",
        sessions: [
          { machine: "local", id: "plan-live", callsign: "called-plan-live", identityRevision: 0, asks: [], displayName: "TEN-16 · Short", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      "TEN-16",
      async () => [{ ...ticket, title: "x".repeat(100) }],
    )
    expect(existing.renamed[0]?.[0]).toBe("plan-live")
    expect(existing.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("declares the polling loop and the user-only Plan action", () => {
    expect(station.id).toBe("planner")
    expect(station.title).toBe("Planner")
    expect(station.loop?.every).toBe("30s")
    expect(Object.keys(station.actions ?? {})).toEqual(["plan"])
    expect(station.actions?.plan?.access).toBe("user")
    expect(station.actions?.plan?.description).toBe(
      "Start a planning session for an assigned Linear ticket.",
    )
  })
})
