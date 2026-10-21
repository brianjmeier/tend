import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import station, { delegateWorker, synchronizeWorkers } from "./tend.station"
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
  const renamed: Array<[string, { displayName: string; subtitle?: string | null; expectedIdentityRevision: number }]> = []
  const archived: string[] = []
  const revived: string[] = []
  let refuseSpawn: Error | undefined
  const tend = {
    sessions: {
      spawn: async (input: unknown) => {
        if (refuseSpawn !== undefined) throw refuseSpawn
        spawned.push(input)
        return { id: `worker-${spawned.length}` }
      },
      draw: async (id: string, card: WorkerCard) => {
        drawn.push([id, card])
      },
      rename: async (id: string, identity: { displayName: string; subtitle?: string | null; expectedIdentityRevision: number }) => {
        renamed.push([id, identity])
      },
      archive: async (id: string) => {
        archived.push(id)
      },
      revive: async (id: string) => {
        revived.push(id)
      },
    },
  } as unknown as Tend<unknown, WorkerCard>
  return { tend, spawned, drawn, renamed, archived, revived, refuse: (error: Error) => { refuseSpawn = error } }
}

describe("the Workers station", () => {
  test("spawns and draws one worker for each assigned ticket", async () => {
    const recording = recordingTend()

    await synchronizeWorkers(recording.tend, {
      machine: "local",
      id: "workers",
      title: "Workers",
      sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal,
    }, async () => [ticket], async () => "unassigned")

    expect(recording.spawned).toEqual([
      {
        displayName: "TEN-15 · Ship workers",
        subtitle: "Ship workers",
        conversation: {
          keepAlive: false,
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
      machine: "local",
      id: "workers",
      title: "Workers",
      sessions: [
        { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", subtitle: "Old title", alive: true },
        { machine: "local", id: "worker-done", callsign: "called-worker-done", identityRevision: 0, asks: [], displayName: "TEN-14 · Done", alive: false },
        { machine: "local", id: "manual", callsign: "called-manual", identityRevision: 0, asks: [], displayName: "scratch", alive: true },
      ],
      requests: [],
      asked: [], fallback: null, signal: new AbortController().signal,
    }, async () => [ticket], async () => "done")

    expect(recording.spawned).toEqual([])
    expect(recording.renamed).toEqual([
      ["worker-live", { displayName: "TEN-15 · Ship workers", subtitle: "Ship workers", expectedIdentityRevision: 0 }],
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
        machine: "local",
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "manual", callsign: "called-manual", identityRevision: 0, asks: [], displayName: "server · logs", alive: true },
          { machine: "local", id: "worker-done", callsign: "called-worker-done", identityRevision: 0, asks: [], displayName: "TEN-14 · Done", alive: false },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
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
          machine: "local",
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", alive: true },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
        },
        async () => [],
        async () => "active",
      ),
    ).rejects.toThrow("Linear returned an incomplete response.")
    expect(recording.archived).toEqual([])

    await synchronizeWorkers(
      recording.tend,
      {
        machine: "local",
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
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
          machine: "local",
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", alive: true },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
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
        { machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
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
        machine: "local",
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Short", alive: true },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [{ ...ticket, title: "x".repeat(100) }],
    )
    expect(recording.renamed[0]?.[0]).toBe("worker-live")
    expect(recording.renamed[0]?.[1].displayName.length).toBeLessThanOrEqual(80)
  })

  test("keeps a worker when positive confirmation fails", async () => {
    const recording = recordingTend()
    await expect(
      synchronizeWorkers(
        recording.tend,
        {
          machine: "local",
          id: "workers",
          title: "Workers",
          sessions: [
            { machine: "local", id: "worker-live", callsign: "called-worker-live", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", alive: true },
          ],
          requests: [],
          asked: [], fallback: null, signal: new AbortController().signal,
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
        machine: "local",
        id: "workers",
        title: "Workers",
        sessions: [
          { machine: "local", id: "worker-dead", callsign: "called-worker-dead", identityRevision: 0, asks: [], displayName: "TEN-15 · Ship workers", alive: false },
        ],
        requests: [],
        asked: [], fallback: null, signal: new AbortController().signal,
      },
      async () => [ticket],
    )

    expect(recording.revived).toEqual(["worker-dead"])
    expect(recording.spawned).toEqual([])
  })

  test("declares the active assignment loop and, for the hand alone, the delegate action", () => {
    expect(station.id).toBe("workers")
    expect(station.title).toBe("Workers")
    expect(station.loop?.every).toBe("30s")
    expect(Object.keys(station.actions ?? {})).toEqual(["delegate"])
  })
})

describe("delegating a worker", () => {
  const link = { session: "sess-owner", board: "plan", shape: "deliver" }

  test("spawns a conversation on the goal with the shape as the spawn's link, and draws its card", async () => {
    const recording = recordingTend()

    const answer = await delegateWorker(recording.tend, { goal: "  Deliver the diff  ", link })

    expect(answer).toEqual({ id: "worker-1" })
    expect(recording.spawned).toEqual([
      { displayName: "by hand · Deliver the diff", subtitle: "Deliver the diff", conversation: { keepAlive: false, prompt: "Deliver the diff" }, link },
    ])
    expect(recording.drawn).toEqual([["worker-1", { title: "working", tone: "active" }]])
  })

  test("without a shape the spawn carries no link at all", async () => {
    const recording = recordingTend()

    await delegateWorker(recording.tend, { goal: "Deliver the diff" })

    expect(recording.spawned).toEqual([{ displayName: "by hand · Deliver the diff", subtitle: "Deliver the diff", conversation: { keepAlive: false, prompt: "Deliver the diff" } }])
  })

  test("names the session `by hand · ` plus the goal's first line, bounded like a ticket's name", async () => {
    const recording = recordingTend()
    const long = "x".repeat(120)

    await delegateWorker(recording.tend, { goal: `${long}
second line` })

    const [spawned] = recording.spawned as Array<{ displayName: string; conversation: { prompt: string } }>
    expect(spawned?.displayName).toBe(`by hand · ${"x".repeat(69)}…`)
    expect(spawned?.conversation.prompt).toBe(`${long}
second line`)
  })

  test("a link the daemon refuses spawns nothing, draws nothing and speaks the daemon's reason", async () => {
    const recording = recordingTend()
    recording.refuse(new Error('The board "plan" holds no shape "ghost".'))

    await expect(delegateWorker(recording.tend, { goal: "Never", link: { ...link, shape: "ghost" } }))
      .rejects.toThrow('The board "plan" holds no shape "ghost".')
    expect(recording.drawn).toEqual([])
  })

  test("a hand-started goal that names a ticket is left alone by the Linear loop: not archived when the ticket is done, not claimed when it is active", async () => {
    const recording = recordingTend()
    const readIdentifiers: string[] = []
    await delegateWorker(recording.tend, { goal: "TEN-9 · Investigate this manually" })
    const [spawned] = recording.spawned as Array<{ displayName: string }>
    const manual = { machine: "local", id: "worker-1", callsign: "called-worker-1", identityRevision: 0, asks: [], displayName: spawned!.displayName, alive: true }

    await synchronizeWorkers(
      recording.tend,
      { machine: "local", id: "workers", title: "Workers", sessions: [manual], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [],
      async (identifier) => { readIdentifiers.push(identifier); return "done" },
    )
    expect({ archived: recording.archived, readIdentifiers }).toEqual({ archived: [], readIdentifiers: [] })

    await synchronizeWorkers(
      recording.tend,
      { machine: "local", id: "workers", title: "Workers", sessions: [manual], requests: [], asked: [], fallback: null, signal: new AbortController().signal },
      async () => [{ ...ticket, identifier: "TEN-9", title: "Investigate", url: "https://linear.app/tend/issue/TEN-9" }],
      async (identifier) => { readIdentifiers.push(identifier); return "done" },
    )
    expect(recording.renamed).toEqual([])
    expect(recording.revived).toEqual([])
    expect(recording.archived).toEqual([])
    expect((recording.spawned as Array<{ displayName: string }>).map((entry) => entry.displayName)).toEqual([
      "by hand · TEN-9 · Investigate this manually",
      "TEN-9 · Investigate",
    ])
  })

  test("refuses an empty goal before anything is spawned", async () => {
    const recording = recordingTend()

    await expect(delegateWorker(recording.tend, { goal: "   " })).rejects.toThrow("A worker needs a goal.")
    expect(recording.spawned).toEqual([])
  })

  test("is the station's +, kept from agents, whose schema admits the intake's link", () => {
    const delegate = station.actions?.delegate
    expect(delegate?.primary).toBe(true)
    expect(delegate?.title).toBe("New worker…")
    expect(delegate?.access).toBe("user")
    expect(delegate?.input).toEqual({
      goal: "string",
      link: { type: "object", optional: true, properties: { session: { type: "string", optional: true }, board: "string", shape: "string" } },
    })
  })
})
