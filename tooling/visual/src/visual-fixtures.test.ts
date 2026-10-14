
import { describe, expect, test } from "bun:test"

import { FRAME_KINDS } from "../../../packages/protocol/src/wire-vocabulary"
import { createVisualTendClient } from "./visual-client"
import {
  HELD_WORKERS_VIEW,
  getVisualClientOptions,
  getVisualState,
  visualStateNames,
  wireVisualWhiteboard,
} from "./visual-fixtures"

describe("the advertised states", () => {
  test("every name the harness lists answers a state", () => {
    expect(visualStateNames.length).toBeGreaterThan(0)
    for (const name of visualStateNames) {
      expect(getVisualState(name).status).toMatch(
        /^(connecting|ready|unavailable)$/,
      )
    }
  })

  test("a name nobody serves says which name it was", () => {
    expect(() => getVisualState("nonesuch")).toThrow(
      'There is no visual state named "nonesuch".',
    )
  })

  test("every dark twin is the same world in the other appearance", () => {
    const twins = visualStateNames.filter((name) => name.endsWith("-dark"))
    expect(twins.length).toBeGreaterThan(0)
    for (const twin of twins) {
      const light = getVisualState(twin.slice(0, -"-dark".length))
      const dark = getVisualState(twin)
      expect(light.settings?.appearance).toBe("light")
      expect(dark.settings?.appearance).toBe("dark")
      expect(dark.status).toBe(light.status)
      expect(dark.snapshot?.stations ?? []).toEqual(
        light.snapshot?.stations ?? [],
      )
    }
  })
})

describe("the states themselves", () => {
  test("archived holds a restorable closed board for a live conversation", async () => {
    const state = getVisualState("archived")
    const options = getVisualClientOptions("archived")
    const owner = state.snapshot?.stations
      .flatMap((station) => station.sessions)
      .find((session) => session.id === "sess-plan")

    expect(owner?.conversation).toBeDefined()
    expect(await options?.boardArchive?.archived("sess-plan")).toEqual([
      {
        sessionId: "sess-plan",
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ])
    await options?.boardArchive?.restore(
      "sess-plan",
      "cycle-26-priorities",
    )
    expect(await options?.boardArchive?.archived("sess-plan")).toEqual([])
  })

  test("populated is a ready board of three stations", () => {
    const state = getVisualState("populated")

    expect(state.status).toBe("ready")
    expect(state.snapshot?.stations).toHaveLength(3)
    expect(state.snapshot?.stations.map((station) => station.title)).toEqual([
      "PR Babysitters",
      "Workers",
      "Planner",
    ])
  })

  test("empty is ready with nothing on it", () => {
    const state = getVisualState("empty")

    expect(state.status).toBe("ready")
    expect(state.snapshot?.stations).toEqual([])
  })

  test("frames puts a frame Tend can speak on every region", () => {
    const stations = getVisualState("frames").snapshot?.stations ?? []

    expect(stations.length).toBeGreaterThan(0)
    for (const station of stations) {
      expect(station.frame).not.toBeNull()
      expect(FRAME_KINDS as readonly string[]).toContain(station.frame!.kind)
      expect(station.frame!.detail.length).toBeGreaterThan(0)
    }
  })

  test("connecting has neither settings nor a board yet", () => {
    const state = getVisualState("connecting")

    expect(state.status).toBe("connecting")
    expect(state.snapshot).toBeUndefined()
    expect(state.settings).toBeUndefined()
  })

  test("build-skew is an outage nobody should retry", () => {
    const state = getVisualState("build-skew")

    expect(state.status).toBe("unavailable")
    expect(state.status === "unavailable" && state.issue.code).toBe(
      "daemon-build-skew",
    )
  })

  test("stale keeps the last board standing behind the outage", () => {
    const state = getVisualState("stale")

    expect(state.status).toBe("unavailable")
    expect(state.snapshot?.stations).toEqual(
      getVisualState("populated").snapshot?.stations ?? [],
    )
  })

  test("cards exercises both slots: print, the hand, a dead card, a foreign shape", () => {
    const stations = getVisualState("cards").snapshot?.stations ?? []
    const sessions = stations.flatMap((station) => station.sessions)

    const drawnStationSlots = sessions.filter(
      (session) =>
        typeof session.card.station === "object" &&
        session.card.station !== null,
    )
    const drawnAgentSlots = sessions.filter(
      (session) =>
        typeof session.card.agent === "object" && session.card.agent !== null,
    )
    expect(drawnStationSlots.length).toBeGreaterThan(0)
    expect(drawnAgentSlots.length).toBeGreaterThan(0)

    expect(
      sessions.some((session) => {
        const slot = session.card.station as Record<string, unknown> | null
        return slot !== null && typeof slot === "object" && "headline" in slot
      }),
    ).toBe(true)

    expect(sessions.some((session) => !session.alive)).toBe(true)
  })

  test("machines stages every reach: held, adrift, out of reach, and a stub", () => {
    const stations = getVisualState("machines").snapshot?.stations ?? []
    const pins = getVisualState("machines").snapshot?.machinePins ?? []
    const byId = new Map(stations.map((entry) => [entry.id, entry]))

    expect(new Set(pins.map((pin) => pin.stationId))).toEqual(
      new Set(stations.map((entry) => entry.id)),
    )
    expect(pins.some((pin) => pin.declared !== pin.pinned)).toBe(true)

    const builders = byId.get("builders")
    expect(builders?.frame?.kind).toBe("reconnecting")
    expect(builders?.sessions.some((entry) => entry.alive)).toBe(true)

    const stubs = stations.filter(
      (entry) =>
        entry.frame?.kind === "reconnecting" &&
        !entry.sessions.some((session) => session.alive),
    )
    expect(stubs.map((entry) => entry.id)).toEqual([
      "toolwrights",
      "pr-medics",
      "reviewers",
    ])
  })

  test("dense stands wide columns beside resting ones", () => {
    const stations = getVisualState("dense").snapshot?.stations ?? []
    const alive = (entry: (typeof stations)[number]) =>
      entry.sessions.some((session) => session.alive)

    expect(stations.some(alive)).toBe(true)
    expect(stations.filter((entry) => !alive(entry)).length).toBeGreaterThan(0)
    expect(stations.every((entry) => entry.sessions.length > 0)).toBe(true)
  })

  test("mail stages an unread card, a quiet one, and a mailbox never spoken to", () => {
    const sessions = (getVisualState("mail").snapshot?.stations ?? []).flatMap(
      (station) => station.sessions,
    )

    expect(sessions.map((session) => session.mail)).toEqual([
      { revision: 4, count: 4 },
      { revision: 1, count: 1 },
      { revision: 0, count: 0 },
    ])
  })

  test("desk-workers stages Brian's Workers view over the roster draw, its sessions on the pinned devbox", () => {
    const state = getVisualState("desk-workers")
    const stations = state.snapshot?.stations ?? []
    const workers = stations.find((entry) => entry.id === "workers")

    expect(stations.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights"])
    expect(state.snapshot?.machinePins?.find((pin) => pin.stationId === "workers")).toEqual({ stationId: "workers", pinned: "dev-brian", declared: "dev-brian" })
    expect(workers?.view?.href).toBe("/fixture-views/brian-workers.js")
    for (const name of ["desk-workers", "desk-workers-remembered", "desk-workers-dropped", "workers-mixed"]) {
      const sessions = getVisualState(name).snapshot?.stations.find((entry) => entry.id === "workers")?.sessions ?? []
      expect(sessions.length).toBeGreaterThan(0)
      expect(new Set(sessions.map((session) => session.machine))).toEqual(new Set(["dev-brian"]))
    }
    expect(workers?.sessions.find((session) => session.id === "w-extract")?.displayName).toBe("Extract Sprint Grooming Action Items")

    const draw = workers?.draw as {
      workers: { slot: string; sessionId: string | null; workspace?: { mode: string; cwd?: string } }[]
    }
    expect(draw.workers.find((worker) => worker.sessionId === "w-extract")?.workspace).toMatchObject({ mode: "isolated", cwd: "/home/brian/tend/s-extract" })
  })

  test("prs-desk lays the redesign's facts over Brian's #3075 — the Next and its then clause, a tone on every mark, the visible Fix and the kept report — and the board's other rows carry their plate, Next, tones and press (build brief 17)", () => {
    const state = getVisualState("prs-desk")
    type Row = { pr: number; plate?: string; laterGroup?: string | null; next?: string | null; nextThen?: string[]; landing?: { kind: string }; glance: { word: string; verb?: { label: string } | null; verbVisible?: boolean }; steps: { id: string; state: string; tone?: string; facts: { text: string; tone?: string }[]; hand: string | null }[]; fixReport?: { verdict: string; fold: string; questions: string[]; verified: boolean; sha: string } | null; size?: unknown }
    const board = state.snapshot?.stations.find((entry) => entry.id === "prs")?.draw as { yours: Row[]; fixing: Row[]; market: Row[]; draftPrs: Row[] }
    const desk = board.yours.find((row) => row.pr === 3075)!
    expect(desk.plate).toBe("needsYou")
    expect(desk.next).toBe("rebase onto main — conflict")
    expect(desk.nextThen).toEqual(["answer @alanpog's change request", "fix CI — ADR Approval Gate"])
    expect(desk.glance).toMatchObject({ word: "rebase onto main — conflict", verb: { label: "Fix" }, verbVisible: true })
    expect(desk.steps.map((step) => [step.id, step.state, step.tone])).toEqual([
      ["ci", "hollow", "bad"],
      ["review", "hollow", "bad"],
      ["rebase", "hollow", "bad"],
      ["land", "hollow", "none"],
    ])
    expect(desk.steps.find((step) => step.id === "ci")?.facts.slice(0, 2)).toEqual([{ text: "✕ ADR Approval Gate", tone: "error" }, { text: "12 of 13 green" }])
    expect(desk.landing).toEqual({ kind: "plain" })
    expect(desk.fixReport).toMatchObject({ verdict: "needs-brian", fold: "conflict fold · attempt 1", verified: true })
    expect(desk.fixReport?.questions).toHaveLength(1)
    expect(desk.fixReport?.sha).toHaveLength(40)
    const sibling = board.yours.find((row) => row.pr === 3131)!
    expect(sibling).toMatchObject({ plate: "yours", next: "ready to merge", glance: { word: "ready · lands after #3075", verbVisible: false } })
    expect(sibling.steps.map((step) => step.tone)).toEqual(["ok", "none", "ok", "warn"])
    expect(sibling.fixReport).toBeUndefined()
    expect(board.yours.find((row) => row.pr === 3080)?.glance).toMatchObject({ word: "ready to merge", verb: { label: "Auto merge" }, verbVisible: true })
    const lane = board.fixing.find((row) => row.pr === 3268)!
    expect(lane.glance.word).toBe("fixing · conflict fold 2 of 3")
    expect(lane.steps.find((step) => step.id === "rebase")?.hand).toBe("rebasing onto main, one conflict left in registry.sql")
    expect(board.market.find((row) => row.pr === 3303)?.glance.word).toBe("CI + CodeRabbit at head")
    expect(board.draftPrs.map((row) => [row.pr, row.plate, row.laterGroup])).toEqual([[3312, "later", "drafts"], [3311, "later", "drafts"], [3310, "later", "drafts"]])
    expect(state.snapshot?.stations.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights"])
    expect(getVisualClientOptions("prs-desk")?.fetchViewBundle).toBeDefined()
  })

  test("prs-desk-3473 is the market PR's desk (ruling 22): asked, a read-only ledger, the size as if read", () => {
    const state = getVisualState("prs-desk-3473")
    const board = state.snapshot?.stations.find((entry) => entry.id === "prs")?.draw as { market: { pr: number; plate: string; group: string; size?: { files: number; additions: number; deletions: number; commits: number } | null; steps: { id: string; tone?: string }[]; glance: { verbVisible?: boolean } }[] }
    const desk = board.market.find((row) => row.pr === 3473)!
    expect(desk).toMatchObject({ plate: "needsYou", group: "asked", size: { files: 14, additions: 412, deletions: 88, commits: 3 }, glance: { verbVisible: true } })
    expect(desk.steps.map((step) => step.tone)).toEqual(["ok", "warn", "none", "none"])
    expect(board.market.filter((row) => row.pr !== 3473).every((row) => row.size === undefined || row.size === null)).toBe(true)
    expect(getVisualClientOptions("prs-desk-3473")?.fetchViewBundle).toBeDefined()
  })
})

describe("the client options", () => {
  test("the Workers station's settings ride the client: desk-workers is configured, workers-setup is not, and both lend configure and fix", async () => {
    const stationOfName = async (name: string) => (await getVisualClientOptions(name)!.listStations!()).stations[0]!
    expect((await stationOfName("desk-workers")).settings?.values).toMatchObject({ login: "example", repositories: ["example-org/monorepo"] })
    expect((await stationOfName("workers-setup")).settings?.values).toMatchObject({ repositories: [] })
    for (const name of ["desk-workers", "workers-setup"]) {
      const options = getVisualClientOptions(name)!
      expect(options.configureStation).toBeDefined()
      expect(options.repairStation).toBeDefined()
    }
    expect(getVisualState("workers-setup").snapshot?.stations.find((station) => station.id === "workers")).toBeDefined()
  })

  test("the archived states answer the drawer's read with entries", async () => {
    for (const name of ["archived", "archived-dark"]) {
      const options = getVisualClientOptions(name)
      expect(options?.sessions).toBeDefined()
      const entries = await options!.sessions!.archived()
      expect(entries.length).toBeGreaterThan(0)
      for (const entry of entries) {
        expect(typeof entry.stationId).toBe("string")
        expect(typeof entry.id).toBe("string")
        expect(typeof entry.displayName).toBe("string")
      }
    }
  })

  test("the mail states answer the drawer's read, ascending and paged", async () => {
    for (const name of ["mail", "mail-dark"]) {
      const verbs = getVisualClientOptions(name)?.sessions
      expect(verbs).toBeDefined()

      const whole = await verbs!.messages("sess-w1", 0)
      expect(whole.messages.map((message) => message.revision)).toEqual([
        1, 2, 3, 4,
      ])
      expect(
        new Set(whole.messages.map((message) => message.from.kind)),
      ).toEqual(new Set(["user", "agent", "station"]))
      expect(whole.nextRevision).toBe(4)

      const rest = await verbs!.messages("sess-w1", whole.nextRevision)
      expect(rest.messages).toEqual([])
      expect((await verbs!.messages("sess-w3", 0)).messages).toEqual([])
    }
  })

  test("a state with no staged verbs still reads the fixture working folder", async () => {
    const listing = await getVisualClientOptions("populated")!.sessions!.files.list("any", "")
    expect(listing.kind === "folder" ? listing.entries.map((entry) => entry.name) : []).toContain("src")
  })

  test("the failed-view states answer the Workers bundle with the failure they name", async () => {
    const workersView = (name: string) =>
      getVisualState(name).snapshot?.stations.find((station) => station.id === "workers")?.view
    const bundle = (name: string) => getVisualClientOptions(name)!.fetchViewBundle!

    for (const name of ["view-fetch-failed", "view-fetch-failed-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).rejects.toThrow(
        "The Tend daemon no longer serves this view bundle.",
      )
    }
    for (const name of ["view-invalid", "view-invalid-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).resolves.toBe("export default 42")
      expect(getVisualClientOptions(name)?.reloadStation).toBeDefined()
    }
    for (const name of ["view-crashed", "view-crashed-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).resolves.toContain("props.draw.stacks.length")
    }
    expect(new Set(["view-fetch-failed", "view-invalid", "view-crashed"].map((name) => workersView(name)!.href)).size).toBe(3)
  })

  test("the recovery states stage a failure the person's verb really recovers from", async () => {
    const workersOf = (name: string) => getVisualState(name).snapshot?.stations.find((station) => station.id === "workers")
    const bundle = (name: string) => getVisualClientOptions(name)!.fetchViewBundle!

    for (const name of ["view-fetch-retried", "view-fetch-retried-dark"]) {
      const href = workersOf(name)!.view!.href
      const first = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(first).toBe("The Tend daemon answered 503 for this view bundle. Retry when it is back.")
      const second = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(second).not.toBe(first)
    }
    for (const name of ["view-crashed-again", "view-crashed-again-dark"]) {
      const source = await bundle(name)(workersOf(name)!.view!.href)
      expect(source).toContain("props.draw.stacks.length")
      expect(source).toContain("draw ${draws.count}")
    }
    for (const name of ["view-reload-fixed", "view-reload-fixed-dark"]) {
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toBe("export default 42")
      expect(getVisualClientOptions(name)?.reloadStation).toBeDefined()
    }
    for (const name of ["view-crashed-daemon-lost", "view-crashed-daemon-lost-dark"]) {
      const state = getVisualState(name)
      expect(state.status).toBe("unavailable")
      expect(workersOf(name)!.view).toEqual(workersOf(name.replace("-daemon-lost", ""))!.view)
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toContain("props.draw.stacks.length")
    }
    const hrefs = ["view-fetch-failed", "view-invalid", "view-crashed", "view-fetch-retried", "view-crashed-again", "view-reload-fixed"].map(
      (name) => workersOf(name)!.view!.href,
    )
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })

  test("the last-good state reloads into a version whose bundle never crosses, over a built view", async () => {
    const workersOf = (name: string) => getVisualState(name).snapshot?.stations.find((station) => station.id === "workers")
    for (const name of ["view-last-good", "view-last-good-dark"]) {
      const before = workersOf(name)!
      expect(before.view).toEqual({ href: "/fixture-views/workers.js", fingerprint: "fixture-workers" })

      const options = getVisualClientOptions(name)!
      const client = createVisualTendClient(getVisualState(name), options)
      wireVisualWhiteboard(client)
      const receipt = await options.reloadStation!("workers")
      const after = client.getState()
      const workers = after.status === "ready" ? after.snapshot?.stations.find((station) => station.id === "workers") : undefined
      expect(workers?.view).toEqual(HELD_WORKERS_VIEW)
      expect(receipt.fingerprint).toBe(HELD_WORKERS_VIEW.fingerprint)

      let settled = false
      void options.fetchViewBundle!(HELD_WORKERS_VIEW.href).then(
        () => { settled = true },
        () => { settled = true },
      )
      await Promise.resolve()
      expect(settled).toBe(false)
    }
  })
})
