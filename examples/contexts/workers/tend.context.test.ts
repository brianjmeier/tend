import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import context, { synchronizeWorkers } from "./tend.context"
import type { LinearTicket, WorkerCard } from "./types"

const ticket: LinearTicket = {
  identifier: "TEN-15",
  title: "Ship workers",
  url: "https://linear.app/tend/issue/TEN-15",
  project: "Canvas",
}

const recordingTend = () => {
  const spawned: unknown[] = []
  const drawn: Array<[string, WorkerCard]> = []
  const renamed: Array<[string, string]> = []
  const archived: string[] = []
  const revived: string[] = []
  const tend = {
    sessions: {
      spawn: async (input: unknown) => {
        spawned.push(input)
        return { id: `worker-${spawned.length}` }
      },
      draw: async (id: string, card: WorkerCard) => {
        drawn.push([id, card])
      },
      rename: async (id: string, name: string) => {
        renamed.push([id, name])
      },
      archive: async (id: string) => {
        archived.push(id)
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend<unknown, WorkerCard>
  return { tend, spawned, drawn, renamed, archived, revived }
}

describe("the Workers context", () => {
  test("spawns and draws one worker for each assigned ticket", async () => {
    const recording = recordingTend()

    await synchronizeWorkers(recording.tend, {
      id: "workers",
      title: "Workers",
      sessions: [],
    }, async () => [ticket], async () => "unassigned")

    expect(recording.spawned).toEqual([
      {
        displayName: "TEN-15 · Ship workers",
        conversation: {
          prompt:
            "Work on Linear ticket TEN-15: Ship workers. Drive it to done.",
        },
      },
    ])
    expect(recording.drawn).toEqual([
      [
        "worker-1",
        { title: "working", chips: ["TEN-15"], tone: "active", project: "Canvas" },
      ],
    ])
  })

  test("reuses the ticket session and archives work no longer assigned", async () => {
    const recording = recordingTend()

    await synchronizeWorkers(recording.tend, {
      id: "workers",
      title: "Workers",
      sessions: [
        { machine: "local", id: "worker-live", displayName: "TEN-15 · Old title", alive: true },
        { machine: "local", id: "worker-done", displayName: "TEN-14 · Done", alive: false },
        { machine: "local", id: "manual", displayName: "scratch", alive: true },
      ],
    }, async () => [ticket], async () => "done")

    expect(recording.spawned).toEqual([])
    expect(recording.renamed).toEqual([
      ["worker-live", "TEN-15 · Ship workers"],
    ])
    expect(recording.drawn[0]?.[0]).toBe("worker-live")
    expect(recording.archived).toEqual(["worker-done"])
  })

  test("ignores a manual separator name while genuine workers still reconcile", async () => {
    const recording = recordingTend()
    const pointReads: string[] = []

    await synchronizeWorkers(
      recording.tend,
      {
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "manual", displayName: "server · logs", alive: true },
          { machine: "local", id: "worker-done", displayName: "TEN-14 · Done", alive: false },
        ],
      },
      async () => [ticket],
      async (identifier) => {
        pointReads.push(identifier)
        return "done"
      },
    )

    expect(pointReads).toEqual(["TEN-14"])
    expect(recording.archived).toEqual(["worker-done"])
    expect(recording.spawned).toHaveLength(1)
    expect(recording.drawn).toEqual([
      [
        "worker-1",
        { title: "working", chips: ["TEN-15"], tone: "active", project: "Canvas" },
      ],
    ])
  })

  test("keeps a worker when an exhaustive snapshot omits a still-assigned ticket", async () => {
    const recording = recordingTend()

    await expect(
      synchronizeWorkers(
        recording.tend,
        {
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", displayName: "TEN-15 · Ship workers", alive: true },
          ],
        },
        async () => [],
        async () => "active",
      ),
    ).rejects.toThrow("Linear returned an incomplete response.")
    expect(recording.archived).toEqual([])

    await synchronizeWorkers(
      recording.tend,
      {
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-live", displayName: "TEN-15 · Ship workers", alive: true },
        ],
      },
      async () => [ticket],
      async () => "active",
    )
    expect(recording.archived).toEqual([])
    expect(recording.drawn.at(-1)?.[0]).toBe("worker-live")
  })

  test("archives only after a point read confirms unassignment or done", async () => {
    for (const disposition of ["unassigned", "done"] as const) {
      const recording = recordingTend()
      await synchronizeWorkers(
        recording.tend,
        {
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", displayName: "TEN-15 · Ship workers", alive: true },
          ],
        },
        async () => [],
        async () => disposition,
      )
      expect(recording.archived).toEqual(["worker-live"])
    }
  })

  test("keeps stable full ticket identity in deterministic 80-character names", async () => {
    for (const title of ["x".repeat(71), "x".repeat(72), "🧵".repeat(60)]) {
      const recording = recordingTend()
      await synchronizeWorkers(
        recording.tend,
        { id: "workers", title: "Workers", sessions: [] },
        async () => [{ ...ticket, title }],
      )
      const name = (recording.spawned[0] as { displayName: string }).displayName
      expect(name.length).toBeLessThanOrEqual(80)
      expect(name.startsWith("TEN-15 · ")).toBe(true)
      expect(name.includes("\ufffd")).toBe(false)
    }

    const recording = recordingTend()
    await synchronizeWorkers(
      recording.tend,
      {
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-live", displayName: "TEN-15 · Short", alive: true },
        ],
      },
      async () => [{ ...ticket, title: "x".repeat(100) }],
    )
    expect(recording.renamed[0]?.[0]).toBe("worker-live")
    expect(recording.renamed[0]?.[1].length).toBeLessThanOrEqual(80)
  })

  test("keeps a worker when positive confirmation fails", async () => {
    const recording = recordingTend()
    await expect(
      synchronizeWorkers(
        recording.tend,
        {
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", displayName: "TEN-15 · Ship workers", alive: true },
          ],
        },
        async () => [],
        async () => {
          throw new Error("Linear returned an invalid response.")
        },
      ),
    ).rejects.toThrow("Linear returned an invalid response.")
    expect(recording.archived).toEqual([])
  })

  test("revives the stable worker when its assigned ticket is still active", async () => {
    const recording = recordingTend()
    await synchronizeWorkers(
      recording.tend,
      {
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-dead", displayName: "TEN-15 · Ship workers", alive: false },
        ],
      },
      async () => [ticket],
    )

    expect(recording.revived).toEqual(["worker-dead"])
    expect(recording.spawned).toEqual([])
  })

  test("declares the active assignment loop and no manual action", () => {
    expect(context.id).toBe("workers")
    expect(context.title).toBe("Workers")
    expect(context.loop?.every).toBe("30s")
    expect(context.actions).toBeUndefined()
  })
})
