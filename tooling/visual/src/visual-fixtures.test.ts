/**
 * The visual harness is only useful while every state it advertises is a
 * state it can actually put on screen, and while those states speak the wire
 * the app decodes. This holds both lines.
 */

import { describe, expect, test } from "bun:test"

import { FRAME_KINDS } from "../../../packages/protocol/src/wire-vocabulary"
import { createVisualTendClient } from "./visual-client"
import {
  HELD_WORKERS_VIEW,
  getVisualClientOptions,
  getVisualState,
  visualStateNames,
  ARRIVAL_AFTER_MS,
  arrivingFilesDispatcher,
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
      expect(FRAME_KINDS).toContain(station.frame!.kind)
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

    /* One slot must carry a shape the default card does not speak. */
    expect(
      sessions.some((session) => {
        const slot = session.card.station as Record<string, unknown> | null
        return slot !== null && typeof slot === "object" && "headline" in slot
      }),
    ).toBe(true)

    /* And one card must be dead, so the revive affordance shows. */
    expect(sessions.some((session) => !session.alive)).toBe(true)
  })

  test("machines stages every reach: held, adrift, out of reach, and a stub", () => {
    const stations = getVisualState("machines").snapshot?.stations ?? []
    const pins = getVisualState("machines").snapshot?.machinePins ?? []
    const byId = new Map(stations.map((entry) => [entry.id, entry]))

    /* Every station on the board wears a pin, so no state is unlabelled. */
    expect(new Set(pins.map((pin) => pin.stationId))).toEqual(
      new Set(stations.map((entry) => entry.id)),
    )
    expect(pins.some((pin) => pin.declared !== pin.pinned)).toBe(true)

    /* Out of reach with work still running: keeps its column. */
    const builders = byId.get("builders")
    expect(builders?.frame?.kind).toBe("reconnecting")
    expect(builders?.sessions.some((entry) => entry.alive)).toBe(true)

    /* Out of reach with nothing running: the stubs. More than one, because
       the finding was five columns printing one sentence. */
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
    /* And every station still holds cards — the difference is liveness,
       not emptiness, which is the whole point of the comparison. */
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

  test("desk-workers stages Brian's Workers view over the roster draw with the Extract Worker's files entry and cue, its sessions on the pinned devbox", () => {
    const state = getVisualState("desk-workers")
    const stations = state.snapshot?.stations ?? []
    const workers = stations.find((entry) => entry.id === "workers")

    /* The Stage 2 world, the Workers station wearing Brian's own view and
       pinned to the devbox. The view scopes by the example's profile
       selection — Work since the live sync — which hides every `local`
       session; the desk only stands while no session is on `local`. */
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
      files: Record<string, { root: string; label: string; lsp: { kind: string } }>
      reveal: Record<string, { root: string; path: string; note?: string; by: string }>
    }
    /* The roster's projection stands under the pairing facts. */
    expect(draw.workers.find((worker) => worker.sessionId === "w-extract")?.workspace).toMatchObject({ mode: "isolated", cwd: "/home/brian/tend/s-extract" })
    expect(draw.files).toEqual({ "w-extract": { root: "worker:s-extract", label: "monorepo · main", lsp: { kind: "on" } } })
    expect(draw.reveal["w-extract"]).toMatchObject({ root: "worker:s-extract", path: "apps/dashboard/lib/notification-center/focus.ts", note: "this is the race", by: "agent" })
  })

  test("prs-desk lays the redesign's facts over Brian's #3075 — the Next and its then clause, a tone on every mark, the visible Fix and the kept report — and the board's other rows carry their plate, Next, tones and press (build brief 17)", () => {
    const state = getVisualState("prs-desk")
    type Row = { pr: number; plate?: string; laterGroup?: string | null; next?: string | null; nextThen?: string[]; landing?: { kind: string }; glance: { word: string; verb?: { label: string } | null; verbVisible?: boolean }; steps: { id: string; state: string; tone?: string; facts: { text: string; tone?: string }[]; hand: string | null }[]; fixReport?: { verdict: string; fold: string; questions: string[]; verified: boolean; sha: string } | null; size?: unknown }
    const board = state.snapshot?.stations.find((entry) => entry.id === "prs")?.draw as { yours: Row[]; fixing: Row[]; market: Row[]; draftPrs: Row[] }
    const desk = board.yours.find((row) => row.pr === 3075)!
    /* Rulings 2, 7, 18: Needs you, the Next as the word, the rest as the then clause, Fix at rest. */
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
    /* PR-06: the kept report, verified at its head, with the worker's question. */
    expect(desk.fixReport).toMatchObject({ verdict: "needs-brian", fold: "conflict fold · attempt 1", verified: true })
    expect(desk.fixReport?.questions).toHaveLength(1)
    expect(desk.fixReport?.sha).toHaveLength(40)
    /* The stack child (ruling 13): Yours, ready, lands after its root; no report leaks onto it. */
    const sibling = board.yours.find((row) => row.pr === 3131)!
    expect(sibling).toMatchObject({ plate: "yours", next: "ready to merge", glance: { word: "ready · lands after #3075", verbVisible: false } })
    expect(sibling.steps.map((step) => step.tone)).toEqual(["ok", "none", "ok", "warn"])
    expect(sibling.fixReport).toBeUndefined()
    /* A green PR of his arms from the row (rulings 9, 17). */
    expect(board.yours.find((row) => row.pr === 3080)?.glance).toMatchObject({ word: "ready to merge", verb: { label: "Auto merge" }, verbVisible: true })
    /* The lane's word and the worker's line in the hand on the moving step (ruling 26). */
    const lane = board.fixing.find((row) => row.pr === 3268)!
    expect(lane.glance.word).toBe("fixing · conflict fold 2 of 3")
    expect(lane.steps.find((step) => step.id === "rebase")?.hand).toBe("rebasing onto main, one conflict left in registry.sql")
    /* No obligation word under Volunteers (review 1.2); drafts under Later's fold (ruling 4). */
    expect(board.market.find((row) => row.pr === 3303)?.glance.word).toBe("CI + CodeRabbit at head")
    expect(board.draftPrs.map((row) => [row.pr, row.plate, row.laterGroup])).toEqual([[3312, "later", "drafts"], [3311, "later", "drafts"], [3310, "later", "drafts"]])
    /* The world around the desk is the Stage 2 shell's, its Workers on their devbox. */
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

describe("the Day scenes", () => {
  const dayOf = (name: string) => {
    const state = getVisualState(name)
    const station = state.snapshot?.stations.find((entry) => entry.id === "day")
    expect(station?.view?.href).toBe("/fixture-views/brian-day.js")
    expect(getVisualClientOptions(name)?.fetchViewBundle).toBeDefined()
    return station!.draw as { day: { nowLabel: string; label: string; hours: string[] }; norths: { scope: { name: string }; line: string; agreedLabel: string }[]; blocks: { id: string }[]; workers: { id: string; standing: string; needsYou: boolean; children: { needsYou: boolean }[] }[]; doubled: { title: string; span: { start: number; end: number } | null } }
  }

  test("day is the morning at 10:12 in Buenos Aires: two blocks of Brian's, two blocks of workers and two beside the plan on a 09:00 – 17:00 rail", () => {
    const draw = dayOf("day")
    expect(draw.day).toMatchObject({ label: "Mon 21 Sep", nowLabel: "10:12" })
    expect(draw.day.hours).toEqual(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"])
    expect(draw.blocks).toHaveLength(2)
    expect(draw.workers.map((row) => row.standing)).toEqual(["working", "working", "outside", "back-burner"])
    expect(draw.workers.flatMap((row) => row.children).filter((child) => child.needsYou)).toHaveLength(1)
    expect(getVisualState("day-dark").settings?.appearance).toBe("dark")
  })

  test("day-crowded is eleven workers at 11:40: three blocks with children and two at the foot", () => {
    const draw = dayOf("day-crowded")
    expect(draw.day.nowLabel).toBe("11:40")
    const positioned = draw.workers.filter((row) => row.standing === "working")
    expect(positioned).toHaveLength(3)
    expect(positioned.reduce((sum, row) => sum + row.children.length, 0) + (draw.workers.length - positioned.length)).toBe(11)
    const sessions = getVisualState("day-crowded").snapshot?.stations.find((station) => station.id === "workers")?.sessions ?? []
    expect(sessions.map((session) => session.id)).toContain("day-THE-4402")
  })

  test("day-noon and day-back are the same day later: the now-line at 12:00 and at 13:34", () => {
    expect(dayOf("day-noon").day.nowLabel).toBe("12:00")
    expect(dayOf("day-back").day.nowLabel).toBe("13:34")
  })

  test("day-cut is the morning after three cuts by hand: a project with its tickets, a picked ticket wearing its key, a line of text, and empty time between them", () => {
    const draw = dayOf("day-cut") as unknown as { blocks: { title: string; chips: string[]; headline: string; spanLabel: string; children: { id: string }[] }[] }
    expect(draw.blocks.map((block) => [block.title, block.chips, block.headline, block.spanLabel])).toEqual([
      ["Bring the Day station to life", ["Project · Linear · THE"], "In progress · 1 of 3 tickets done", "09:00 – 11:30"],
      ["Wire the cut into the day", ["THE-4410"], "Not started", "11:30 – 12:00"],
      ["Close the loop", [], "Not started", "13:00 – 15:00"],
    ])
    expect(draw.blocks[0]!.children.map((child) => child.id)).toEqual(["THE-4401", "THE-4402", "THE-4403"])
    expect(getVisualState("day-cut-dark").settings?.appearance).toBe("dark")
  })

  test("every scene carries the items Backlog publishes, a project led by Project · the source's label; day-stale says the projection's age in the crumb", () => {
    const names = (dayOf("day") as unknown as { names: { kind: string; title: string; lead: string }[] }).names
    expect(names.filter((name) => name.kind === "project").map((name) => [name.title, name.lead])).toEqual([["Bring the Day station to life", "Project · Linear · THE"], ["Backlog intake", "Project · Linear · THE"]])
    expect(names.filter((name) => name.kind === "ticket").length).toBeGreaterThan(0)
    expect((dayOf("day-stale") as unknown as { sources: string[] }).sources).toEqual(["Google Calendar", "Linear · THE 42m old"])
  })

  test("day-group is the morning after a block was dragged over another: Close the loop and Wire the cut share 14:30 – 15:00, light and dark", () => {
    const draw = dayOf("day-group") as unknown as { blocks: { id: string; spanLabel: string }[] }
    expect(draw.blocks.map((block) => [block.id, block.spanLabel])).toEqual([["b-day", "09:00 – 11:30"], ["b-loop", "13:00 – 15:00"], ["b-4410", "14:30 – 15:30"]])
    expect(getVisualState("day-group-dark").settings?.appearance).toBe("dark")
  })

  test("day-group-resized is day-group after Wire the cut's start was carried to 15:00 (A4b): the two stand apart and the corner names the resize with Undo, light and dark", () => {
    const draw = dayOf("day-group-resized") as unknown as { blocks: { id: string; spanLabel: string }[]; corner: { words: string; press: { action: string } } }
    expect(draw.blocks.map((block) => [block.id, block.spanLabel])).toEqual([["b-day", "09:00 – 11:30"], ["b-loop", "13:00 – 15:00"], ["b-4410", "15:00 – 15:30"]])
    expect([draw.corner.words, draw.corner.press.action]).toEqual(["resized Wire the cut into the day to 15:00 – 15:30", "undo"])
    expect(getVisualState("day-group-resized-dark").settings?.appearance).toBe("dark")
  })

  test("day-late holds a block that runs past the rail, and its daemon refuses a move that would carry the hidden edge further off it", async () => {
    const draw = dayOf("day-late") as unknown as { blocks: { id: string; spanLabel: string }[] }
    expect(draw.blocks.map((block) => [block.id, block.spanLabel])).toContainEqual(["b-late", "16:00 – 18:00"])
    const dispatch = getVisualClientOptions("day-late")!.dispatchAction!
    await expect(dispatch("day", "arrange", { id: "b-late", start: 0, end: 1 })).rejects.toThrow("Review the intake rules would end at 18:30, off the rail: a drag moves an edge only where the rail shows it (09:00 – 17:00).")
    expect(await dispatch("day", "refresh", {})).toEqual({})
  })

  test("day-gap is the Sunday the clocks go forward in Madrid: the rail draws seven hours across the shift, and its daemon refuses a move into the hour that does not happen", async () => {
    const draw = dayOf("day-gap") as unknown as { day: { label: string; hours: string[] }; zone: string; blocks: { id: string; spanLabel: string }[] }
    expect(draw.zone).toBe("Europe/Madrid")
    expect(draw.day.label).toBe("Sun 29 Mar")
    expect(draw.day.hours).toEqual(["01:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00"])
    expect(draw.blocks.map((block) => [block.id, block.spanLabel])).toContainEqual(["b-early", "03:30 – 05:00"])
    const dispatch = getVisualClientOptions("day-gap")!.dispatchAction!
    await expect(dispatch("day", "arrange", { id: "b-early", start: 0, end: 1 })).rejects.toThrow("02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes.")
    expect(getVisualState("day-gap-dark").settings?.appearance).toBe("dark")
  })

  test("day-undo is the morning just after Close the loop was moved to 14:00: the corner names the move with Undo; day-undone is the same after ⌘Z, the corner offering Redo", () => {
    type Cornered = { blocks: { id: string; spanLabel: string }[]; corner: { key: string; words: string; press: { action: string; label: string } } }
    const moved = dayOf("day-undo") as unknown as Cornered
    expect(moved.blocks.map((block) => [block.id, block.spanLabel])).toContainEqual(["b-loop", "14:00 – 16:00"])
    expect(moved.corner).toMatchObject({ words: "moved Close the loop to 14:00", press: { action: "undo", label: "Undo" } })
    const undone = dayOf("day-undone") as unknown as Cornered
    expect(undone.blocks.map((block) => [block.id, block.spanLabel])).toContainEqual(["b-loop", "13:00 – 15:00"])
    expect(undone.corner).toMatchObject({ words: "undone · moved Close the loop to 14:00", press: { action: "redo", label: "Redo" } })
    expect(getVisualState("day-undo-dark").settings?.appearance).toBe("dark")
    expect((dayOf("day") as unknown as Cornered).corner.key).toBe("")
  })

  test("day-undo-refused is ⌘Z the calendar refused: the move stands, its row says why, and the corner offers Undo again", () => {
    const draw = dayOf("day-undo-refused") as unknown as { blocks: { id: string; spanLabel: string; headline: string; headlineTone: string }[]; corner: { words: string; reason: string; press: { action: string } } }
    expect(draw.blocks.find((block) => block.id === "b-loop")).toMatchObject({ spanLabel: "14:00 – 16:00", headline: "Not started · Google refused the write.", headlineTone: "warn" })
    expect(draw.corner).toMatchObject({ words: "moved Close the loop to 14:00 · not undone", reason: "Google refused the write.", press: { action: "undo" } })
  })

  test("Later stands under every scene but the first run: a project counting its tickets done, a ticket by its key, an idea parked at a time — each led by Plan, its ⋯ holding Park, Plan with a worker, Open where the source gave a link, and Drop", () => {
    type Latered = { later: { id: string; title: string; chips: string[]; word: string; press: { action: string }; menu: { label: string; href?: string }[] }[] }
    const later = (dayOf("day") as unknown as Latered).later
    expect(later.map((row) => [row.title, row.chips, row.word])).toEqual([
      ["Storage cleanup follow-ups", ["Project · Linear · THE"], "2 of 6"],
      ["Retire Planner", ["THE-4266"], ""],
      ["A richer station layout", [], "parked 09:48"],
    ])
    expect(later.every((row) => row.press.action === "plan")).toBe(true)
    expect(later.map((row) => row.menu.map((item) => item.label))).toEqual([["Park", "Plan with a worker", "Drop"], ["Park", "Plan with a worker", "Open the ticket", "Drop"], ["Park", "Plan with a worker", "File as a ticket", "Drop"]])
    expect(later[1]!.menu[2]!.href).toBe("https://linear.app/the/issue/THE-4266")
    expect(later[2]!.menu[1]).toMatchObject({ action: "planWithWorker", reason: "Start needs a repository." })
    expect((dayOf("day-empty") as unknown as Latered).later).toEqual([])
    expect(getVisualState("day-later-dark").settings?.appearance).toBe("dark")
  })

  test("day-parked is the morning just after Park on the block in progress: it has left the day for Later, stamped 10:12, and the corner names it with Undo", () => {
    type Scene = { blocks: { id: string }[]; later: { id: string; word: string }[]; corner: { words: string; press: { action: string } } }
    const draw = dayOf("day-parked") as unknown as Scene
    expect(draw.blocks.map((block) => block.id)).toEqual(["b-loop"])
    expect(draw.later.at(-1)).toMatchObject({ id: "b-day", word: "1 of 3 · parked 10:12" })
    expect(draw.corner).toMatchObject({ words: "parked Bring the Day station to life at 10:12", press: { action: "undo" } })
  })

  test("day-planned is the morning just after Plan on Retire Planner: a block with an end at the first empty time, the row gone from Later", () => {
    type Scene = { blocks: { id: string; title: string; spanLabel: string; headline: string }[]; later: { title: string }[]; corner: { words: string } }
    const draw = dayOf("day-planned") as unknown as Scene
    expect(draw.blocks.find((block) => block.title === "Retire Planner")).toMatchObject({ spanLabel: "11:30 – 12:30", headline: "Not started" })
    expect(draw.later.map((row) => row.title)).toEqual(["Storage cleanup follow-ups", "A richer station layout"])
    expect(draw.corner.words).toBe("planned Retire Planner 11:30 – 12:30")
  })

  test("day-filing is the morning after File as a ticket on the idea: the row says filing until Backlog answers, and a refused one says why", () => {
    type Scene = { later: { title: string; word: string; headline: string; headlineTone: string }[] }
    const draw = dayOf("day-filing") as unknown as Scene
    expect(draw.later.map((row) => [row.title, row.word, row.headline, row.headlineTone])).toContainEqual(["A richer station layout", "parked 09:48 · filing", "", "none"])
    expect(draw.later.map((row) => [row.title, row.headline, row.headlineTone])).toContainEqual(["Split the retry ladder", "Linear is not answering.", "warn"])
  })

  test("day-repo is the morning with a block named by words: it resolves no repository, so its second line says so in amber, its Start waits on the same words, and its ⋯ offers the managed repositories in place; day-repo-attached is just after Attach", () => {
    type Scene = { blocks: { id: string; headline: string; headlineTone: string; press: { action: string; reason?: string } | null; menu: { label: string; action: string; choice?: { field: string; options: { value: string }[] } }[] }[]; corner: { words: string } }
    const notes = (name: string) => (dayOf(name) as unknown as Scene).blocks.find((block) => block.id === "b-notes")!
    expect(notes("day-repo")).toMatchObject({ headline: "Not started · Start needs a repository", headlineTone: "warn", press: { action: "start", reason: "Start needs a repository." } })
    const attach = notes("day-repo").menu.find((item) => item.action === "attach")!
    expect(attach.label).toBe("Attach a repository")
    expect(attach.choice).toMatchObject({ field: "repository" })
    expect(attach.choice!.options.map((option) => option.value)).toEqual(["monorepo", "ai-sharing", "michiadas", "tend"])
    expect(notes("day-repo-attached")).toMatchObject({ headline: "Not started", headlineTone: "none" })
    expect(notes("day-repo-attached").menu.map((item) => item.label)).not.toContain("Attach a repository")
    expect((dayOf("day-repo-attached") as unknown as Scene).corner.words).toBe("attached tend to Tidy the intake notes")
    expect(getVisualState("day-repo-dark").settings?.appearance).toBe("dark")
  })

  test("A7: Start is live on the morning; day-starting is just after it — the block reads Starting…, Start gone and Delegate waiting; day-start-refused is Workers' refusal on the row with Start back; day-planned-worker is just after Plan with a worker", () => {
    type Scene = { blocks: { id: string; title: string; headline: string; headlineTone: string; press: { action: string; label: string; icon: string; reason?: string } | null; menu: { label: string; action: string; reason?: string }[] }[]; later: { title: string }[] }
    const loop = (name: string) => (dayOf(name) as unknown as Scene).blocks.find((block) => block.id === "b-loop")!
    expect(loop("day").press).toEqual({ action: "start", label: "Start", icon: "bolt" })
    expect(loop("day").menu.find((item) => item.action === "delegate")).toEqual({ label: "Delegate to a worker", action: "delegate" })
    expect(loop("day-starting")).toMatchObject({ headline: "Starting…", headlineTone: "none", press: null })
    expect(loop("day-starting").menu.find((item) => item.action === "delegate")).toMatchObject({ reason: "A worker is already starting for this block." })
    expect(loop("day-start-refused")).toMatchObject({ headline: "Not started · Workers refused: The repository is not managed here: nowhere.", headlineTone: "warn", press: { action: "start" } })
    const planned = dayOf("day-planned-worker") as unknown as Scene
    expect(planned.blocks.find((block) => block.title === "Retire Planner")).toMatchObject({ headline: "Starting…", press: null })
    expect(planned.later.map((row) => row.title)).toEqual(["Storage cleanup follow-ups", "A richer station layout"])
    expect(getVisualState("day-starting-dark").settings?.appearance).toBe("dark")
    expect(getVisualClientOptions("day-starting")?.fetchViewBundle).toBeDefined()
  })

  test("A8: day-back-burner is the morning at 10:40 after Back-burner on Backlog intake at 10:12 — at the foot, off the clock, wearing its word, its age and Bring back, counted apart; day-back-burner-asks lifts a back-burner row that needs Brian", () => {
    type Row = { id: string; span: unknown; standing: string; word: string; age: string; state: string; needsYou: boolean; press: { action: string; label: string; icon: string } | null; menu: { label: string }[]; children: Row[] }
    const workers = (name: string) => (dayOf(name) as unknown as { workers: Row[] }).workers
    const intake = workers("day-back-burner").find((row) => row.id === "intake")!
    expect(dayOf("day-back-burner").day.nowLabel).toBe("10:40")
    expect(intake).toMatchObject({ span: null, standing: "back-burner", word: "back-burner", age: "28m", state: "working", press: { action: "bringBack", label: "Bring back", icon: "arrow_ur" }, children: [] })
    expect(intake.menu.map((item) => item.label)).toEqual(["Open the session", "Open the ticket"])
    expect(workers("day").find((row) => row.id === "intake")!.menu.map((item) => item.label)).toEqual(["Back-burner", "Open the session", "Open the ticket"])
    expect(workers("day-back-burner").filter((row) => row.standing === "back-burner")).toHaveLength(2)
    expect(workers("day-back-burner-asks").find((row) => row.id === "decoder")).toMatchObject({ standing: "back-burner", needsYou: true, state: "needs", word: "needs you", press: { action: "bringBack" } })
    expect(getVisualState("day-back-burner-dark").settings?.appearance).toBe("dark")
    expect(getVisualClientOptions("day-back-burner-asks")?.fetchViewBundle).toBeDefined()
  })

  test("A9: every scene stands the Wrap up band at 16:00; day-wrap-up is the afternoon at 15:40 naming the closure list, day-wrapped just after the press, day-wrap-skipped after Skip tonight", () => {
    type Band = { span: { start: number; end: number }; timeLabel: string; state: string; headline: string; press: { action: string; label: string; icon: string; reason?: string }; menu: { label: string; action: string; reason?: string }[] }
    type Scene = { day: { nowLabel: string }; blocks: { id: string }[]; later: { id: string; title: string }[]; wrapUp: Band; corner: { words: string } }
    const scene = (name: string) => dayOf(name) as unknown as Scene
    expect(scene("day").wrapUp).toMatchObject({ timeLabel: "16:00", state: "resting", headline: "1 to close · 1 on the back burner, 3 days · writes the log", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" } })
    expect(scene("day").wrapUp.span.end - scene("day").wrapUp.span.start).toBe(60 * 60 * 1000)
    expect(scene("day").wrapUp.menu.map((item) => item.label)).toEqual(["Skip tonight", "Change the time", "Open last night's report"])
    expect(scene("day-wrap-up").day.nowLabel).toBe("15:40")
    const wrapped = scene("day-wrapped")
    expect(wrapped.wrapUp).toMatchObject({ state: "settled", headline: "Wrapped up 16:00 · 1 to Later · 1 to the log", press: { reason: "The day is already wrapped up: it ran at 16:00." } })
    expect(wrapped.blocks.map((block) => block.id)).not.toContain("b-loop")
    expect(wrapped.later.map((row) => row.title)).toContain("Close the loop")
    expect(wrapped.corner.words).toBe("wrapped up · 1 to Later · 1 to the log")
    expect(scene("day-wrap-skipped").wrapUp).toMatchObject({ headline: "Skipped tonight · 1 to close · 1 on the back burner, 3 days · writes the log", menu: [{ label: "Skip tonight", reason: "Tonight's Wrap up is already skipped." }, { label: "Change the time" }, { label: "Open last night's report" }] })
    expect(getVisualState("day-wrapped-dark").settings?.appearance).toBe("dark")
    expect(getVisualClientOptions("day-wrap-skipped")?.fetchViewBundle).toBeDefined()
  })

  test("A2a: day-proposed stands a worker's proposed north under Tend's with the ticket it suggests; day-proposed-filing after File the ticket; day-proposed-agreed after ✓", () => {
    type Proposal = { id: string; scope: { name: string }; line: string; facts: string; ticket: { title: string; word: string }; press: { action: string; icon: string }; menu: { label: string; reason?: string }[] }
    const proposals = (name: string) => (dayOf(name) as unknown as { proposals: Proposal[] }).proposals
    expect(proposals("day")).toEqual([])
    expect(proposals("day-proposed")).toMatchObject([{ id: "p-loop", scope: { name: "Tend" }, facts: "proposed 10:40 · Close the loop", ticket: { title: "Answer what came back from the intake review", word: "suggested" }, press: { action: "agreeProposal", icon: "check" } }])
    expect(proposals("day-proposed")[0]!.menu.map((item) => item.label)).toEqual(["Edit", "File the ticket", "Dismiss"])
    expect(proposals("day-proposed-filing")[0]).toMatchObject({ ticket: { word: "filing…" }, menu: [{ label: "Edit" }, { label: "File the ticket", reason: "The ticket is being filed." }, { label: "Dismiss", reason: "The ticket is being filed; wait for Backlog's answer." }] })
    expect(proposals("day-proposed-agreed")).toMatchObject([{ kind: "ticket", line: "Answer what came back from the intake review", press: { action: "fileProposalTicket", icon: "plus" } }])
    expect(dayOf("day-proposed-agreed").norths).toMatchObject([{ line: proposals("day-proposed")[0]!.line, agreedLabel: "agreed 10:45", revision: 2 }])
    expect(getVisualState("day-proposed-dark").settings?.appearance).toBe("dark")
    expect(getVisualClientOptions("day-proposed-agreed")?.fetchViewBundle).toBeDefined()
  })

  test("the AFK review frame shows fixed coffee hours beside a growing actual span", () => {
    const planned = dayOf("day-afk-planned")
    expect(planned.blocks[0]).toMatchObject({ title: "Coffee break", spanLabel: "14:00 – 14:20", press: { action: "back" } })
    expect(planned.doubled).toMatchObject({ title: "Coffee break", span: { start: Date.parse("2026-09-21T17:00:00Z"), end: Date.parse("2026-09-21T17:35:00Z") } })
    expect(getVisualClientOptions("day-afk-planned")?.fetchViewBundle).toBeDefined()
  })

  test("day-empty is the first run: no north, no block, no worker", () => {
    const draw = dayOf("day-empty")
    expect(draw.norths).toEqual([])
    expect(draw.blocks).toEqual([])
    expect(draw.workers).toEqual([])
  })

  test("the Tend north stands over the morning; day-norths stands two scopes' norths side by side, light and dark", () => {
    expect(dayOf("day").norths.map((north) => [north.scope.name, north.line, north.agreedLabel])).toEqual([["Tend", "One working station flow, end to end.", "agreed 09:05"]])
    expect(dayOf("day-norths").norths.map((north) => north.scope.name)).toEqual(["Tend", "ai-sharing"])
    expect(dayOf("day-norths-dark").norths).toHaveLength(2)
    expect(getVisualState("day-norths-dark").settings?.appearance).toBe("dark")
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

  test("the desk-workers states answer the Workers station's file actions from the drawn tree under the Extract Worker's own root, and nothing else", async () => {
    for (const name of ["desk-workers", "desk-workers-dark"]) {
      const options = getVisualClientOptions(name)
      expect(options?.chat).toBeDefined()
      expect(options?.fetchViewBundle).toBeDefined()
      const dispatch = options!.dispatchAction!
      const root = (await dispatch("workers", "filesList", { sessionId: "w-extract", root: "worker:s-extract", path: "" })) as { root: string; entries: { name: string }[] }
      expect(root.root).toBe("worker:s-extract")
      expect(root.entries.map((entry) => entry.name)).toEqual(["apps", "test", "pred-eng", "src"])
      const read = (await dispatch("workers", "filesRead", { sessionId: "w-extract", machine: "local", root: "worker:s-extract", path: "apps/dashboard/lib/notification-center/focus.ts" })) as { text: string }
      expect(read.text.split("\n")[129]).toBe("  if (surface.isFetching(scope)) return false")
      /* A root that is not this Worker's, and another station, are both refused. */
      await expect(dispatch("workers", "filesList", { sessionId: "w-extract", root: "project", path: "" })).rejects.toThrow('The file root "project" is not configured.')
      await expect(dispatch("files", "filesList", { sessionId: "w-extract", root: "worker:s-extract", path: "" })).rejects.toThrow("workers station's actions only")
    }
  })

  test("desk-cards-arrival: the tree moves under the desk on git's first answer a beat after a read of gc-case.ts has failed, and only then is it on disk (DK-12)", async () => {
    const state = getVisualState("desk-cards-arrival")
    const extract = state.snapshot!.stations.find((station) => station.id === "workers")!.sessions.find((session) => session.id === "w-extract")!
    const cards = extract.conversation!.boards!.proof!.shapes.filter((shape) => shape.kind === "file").map((shape) => `${shape.id}:${shape.source.machine}`)
    expect(cards).toEqual(["here1:dev-brian", "here2:dev-brian", "gone1:dev-brian"])
    expect(extract.machine).toBe("dev-brian")
    /* The shipped options carry the moving tree; the clock is the box's. */
    const shipped = getVisualClientOptions("desk-cards-arrival")!.dispatchAction!
    const file = { sessionId: "w-extract", machine: "dev-brian", root: "worker:s-extract", path: "apps/dashboard/lib/notification-center/gc-case.ts" }
    await expect(shipped("workers", "filesRead", file)).rejects.toThrow("ENOENT: no such file or directory")

    /* The same dispatcher on a clock the test holds. */
    let at = 1_000
    const dispatch = arrivingFilesDispatcher({ stationId: "workers", root: { name: "worker:s-extract", label: "monorepo · main" } }, () => at)
    const status = () => dispatch("workers", "filesStatus", { sessionId: "w-extract", root: "worker:s-extract" }) as Promise<{ branch: string; fingerprint: string }>
    /* As first listed, and however long the desk polls: the card names
       something that is not there. */
    expect((await status()).fingerprint).toBe("harness-desk-1")
    at += 60_000
    expect((await status()).fingerprint).toBe("harness-desk-1")
    await expect(dispatch("workers", "filesRead", file)).rejects.toThrow("ENOENT: no such file or directory")
    /* The press missed; git's answers within the beat still show the tree
       as it was — the written-off card stands for the frame — and the
       first one after it is the checkout: a new fingerprint, and the file
       reads. */
    at += ARRIVAL_AFTER_MS - 1
    expect((await status()).fingerprint).toBe("harness-desk-1")
    await expect(dispatch("workers", "filesRead", file)).rejects.toThrow("ENOENT")
    at += 1
    expect(await status()).toMatchObject({ branch: "brian/gc-case-focus", fingerprint: "harness-desk-2" })
    const read = (await dispatch("workers", "filesRead", file)) as { text: string }
    expect(read.text.split("\n").length).toBeGreaterThan(52)
    const listed = (await dispatch("workers", "filesList", { sessionId: "w-extract", root: "worker:s-extract", path: "apps/dashboard/lib/notification-center" })) as { entries: { name: string }[] }
    expect(listed.entries.map((entry) => entry.name)).toContain("gc-case.ts")
    const index = (await dispatch("workers", "filesIndex", { sessionId: "w-extract", root: "worker:s-extract" })) as { paths: string[] }
    expect(index.paths).toContain(file.path)
  })

  /* The save, the conflict, the completion shape and the refused verb: the
     desk-pairing states used to be where these were exercised, and DK-07
     deleted them. The harness's one dispatcher answers for the Worker now,
     so the coverage moves here rather than leaving with the states. */
  test("the Worker desk's dispatcher saves at the expected revision, reports a conflict without overwriting, answers completion and refuses a verb it does not serve", async () => {
    const dispatch = getVisualClientOptions("desk-workers")!.dispatchAction!
    const file = { sessionId: "w-extract", machine: "local", root: "worker:s-extract", path: "test/focus.test.ts" }
    const before = (await dispatch("workers", "filesRead", file)) as { revision: string; text: string }

    /* A save at a revision the file no longer stands at is a conflict that
       hands back the saved copy and writes nothing. */
    const conflict = (await dispatch("workers", "filesSave", { ...file, expectedRevision: "not-the-revision", text: "clobbered\n" })) as {
      kind: string
      saved: { text: string }
    }
    expect(conflict.kind).toBe("conflict")
    expect(conflict.saved.text).toBe(before.text)

    /* At the revision it was read at, the save lands and the revision moves. */
    const saved = (await dispatch("workers", "filesSave", { ...file, expectedRevision: before.revision, text: `${before.text}// touched\n` })) as {
      kind: string
      revision: string
    }
    expect(saved.kind).toBe("saved")
    expect(saved.revision).not.toBe(before.revision)
    expect(((await dispatch("workers", "filesRead", file)) as { text: string }).text.endsWith("// touched\n")).toBe(true)

    /* Completion answers the version it was asked at, with no items — the
       harness serves no language server. */
    expect(await dispatch("workers", "filesComplete", { ...file, version: 7, position: { line: 1, column: 0 } })).toEqual({ version: 7, items: [] })

    /* The cue is the station's own action, not the harness's. */
    await expect(dispatch("workers", "filesReveal", { sessionId: "w-extract", root: "worker:s-extract", path: "test/focus.test.ts" })).rejects.toThrow(
      'not "filesReveal"',
    )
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
      /* All three author kinds, so both themes can be eyeballed at once. */
      expect(
        new Set(whole.messages.map((message) => message.from.kind)),
      ).toEqual(new Set(["user", "agent", "station"]))
      expect(whole.nextRevision).toBe(4)

      const rest = await verbs!.messages("sess-w1", whole.nextRevision)
      expect(rest.messages).toEqual([])
      expect((await verbs!.messages("sess-w3", 0)).messages).toEqual([])
    }
  })

  test("a state with no staged verbs has no options", () => {
    expect(getVisualClientOptions("populated")).toBeUndefined()
  })

  /* UX-09: each failed-view state carries a Workers view the fake daemon
     answers with exactly that failure, and serves every other page's
     built bundle the usual way. */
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
      /* A reload the person can watch: held, never answered. */
      expect(getVisualClientOptions(name)?.reloadStation).toBeDefined()
    }
    for (const name of ["view-crashed", "view-crashed-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).resolves.toContain("props.draw.stacks.length")
    }
    /* Three different hrefs: the loader caches one import per href for the
       app's lifetime, so one href must never mean two failures. */
    expect(new Set(["view-fetch-failed", "view-invalid", "view-crashed"].map((name) => workersView(name)!.href)).size).toBe(3)
  })

  /* UX-09-4: the recovery states stage the five cases the header slot
     promises, each pressed through by the harness (`ui=press:<verb>`). */
  test("the recovery states stage a failure the person's verb really recovers from", async () => {
    const workersOf = (name: string) => getVisualState(name).snapshot?.stations.find((station) => station.id === "workers")
    const bundle = (name: string) => getVisualClientOptions(name)!.fetchViewBundle!

    /* (1) The fetch refuses once; the Retry's fetch is answered another way. */
    for (const name of ["view-fetch-retried", "view-fetch-retried-dark"]) {
      const href = workersOf(name)!.view!.href
      const first = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(first).toBe("The Tend daemon answered 503 for this view bundle. Retry when it is back.")
      const second = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(second).not.toBe(first)
    }
    /* (3) Every draw crashes, and says which draw it was. */
    for (const name of ["view-crashed-again", "view-crashed-again-dark"]) {
      const source = await bundle(name)(workersOf(name)!.view!.href)
      expect(source).toContain("props.draw.stacks.length")
      expect(source).toContain("draw ${draws.count}")
    }
    /* (4) Not a component, with the authored fix waiting as the pending
       version and a daemon whose reload lands it. */
    for (const name of ["view-reload-fixed", "view-reload-fixed-dark"]) {
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toBe("export default 42")
      expect(workersOf(name)!.pendingVersion).toEqual({ fingerprint: "fixture-workers" })
      expect(getVisualClientOptions(name)?.reloadStation).toBeDefined()
    }
    /* (5) The daemon went away behind the crashed view: the same board,
       the same failing bundle, the outage the shell says once. */
    for (const name of ["view-crashed-daemon-lost", "view-crashed-daemon-lost-dark"]) {
      const state = getVisualState(name)
      expect(state.status).toBe("unavailable")
      expect(workersOf(name)!.view).toEqual(workersOf(name.replace("-daemon-lost", ""))!.view)
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toContain("props.draw.stacks.length")
    }
    /* Each recovery is its own href: one href never means two bundles. */
    const hrefs = ["view-fetch-failed", "view-invalid", "view-crashed", "view-fetch-retried", "view-crashed-again", "view-reload-fixed"].map(
      (name) => workersOf(name)!.view!.href,
    )
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })

  /* UX-09-5: the retained last-good case — the built Workers view stands
     with a newer version waiting; the reload the person asks for publishes
     that version as the view, and its bundle is never served, so the
     region keeps the last-good view whole for as long as the replacement
     is crossing. */
  test("the last-good state reloads into a version whose bundle never crosses, over a built view", async () => {
    const workersOf = (name: string) => getVisualState(name).snapshot?.stations.find((station) => station.id === "workers")
    for (const name of ["view-last-good", "view-last-good-dark"]) {
      const before = workersOf(name)!
      expect(before.view).toEqual({ href: "/fixture-views/workers.js", fingerprint: "fixture-workers" })
      expect(before.pendingVersion).toEqual({ fingerprint: HELD_WORKERS_VIEW.fingerprint })

      const options = getVisualClientOptions(name)!
      const client = createVisualTendClient(getVisualState(name), options)
      wireVisualWhiteboard(client)
      const receipt = await options.reloadStation!("workers", HELD_WORKERS_VIEW.fingerprint)
      const after = client.getState()
      const workers = after.status === "ready" ? after.snapshot?.stations.find((station) => station.id === "workers") : undefined
      expect(workers?.view).toEqual(HELD_WORKERS_VIEW)
      expect(workers?.pendingVersion).toBeNull()
      expect(receipt.fingerprint).toBe(HELD_WORKERS_VIEW.fingerprint)

      /* The held bundle has no immediate success or failure. The browser
         probe checks that the previous view stays visible during reload. */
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
