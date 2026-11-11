import { afterEach, beforeEach, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { BoardShape, BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { createSessionHost } from "./session-host"
import { ASKS_WIDGET_CHANGED, asksWidgetHtmlOf, createAsksWidget } from "./asks-widget"
import { askBlockElementOf, askQuestionElementOf, ASKS_WIDGET_SHAPE, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const TOKEN = "a".repeat(32)
const AGENT = { kind: "agent", sessionId: "s1" } as const
const PERSON = { kind: "user" } as const

const boardsHeld = (session: SessionRecord): BoardsRecord => (session.run as unknown as { boards?: BoardsRecord }).boards ?? {}

const question = { question: "Which database?", options: [{ label: "Postgres", consequence: "Keeps joins" }, { label: "SQLite", consequence: "Single file" }] }

const world = async (boards: BoardsRecord | undefined) => {
  const root = await temporary.create("tend-asks-widget-")
  directories.push(root)
  const session: SessionRecord = {
    id: "s1",
    callsign: "quiet-otter",
    identityRevision: 0,
    displayName: "Worker",
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: TOKEN,
    launch: { executable: "sh", cwd: root },
    card: { station: null, agent: null },
    asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: "/state/s1.jsonl",
      summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
      ...(boards === undefined ? {} : { boards }),
    },
  }
  const clock = testClock({ startsAt: Date.parse("2026-10-21T14:02:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) => ({
    ...document,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [session] }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock, scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock" })
  const stored = () => writer.current().stations[0]!.sessions[0]!
  const held = () => boardsHeld(stored())
  const widgetOf = () => Object.values(held()).flatMap((board) => board.shapes).filter((shape) => shape.id === "tend-asks")
  const html = () => {
    const shape = widgetOf()[0]
    return shape?.kind === "html" ? shape.html : undefined
  }
  const rewrite = (change: (boards: BoardsRecord) => BoardsRecord) =>
    writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) => ({ ...candidate, run: { ...candidate.run, boards: change(boardsHeld(candidate)) } }) as SessionRecord),
      })),
    }))
  const tampered = (change: (shape: BoardShape) => BoardShape) =>
    rewrite((boards) => Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, { ...board, shapes: board.shapes.map((shape) => (shape.id === "tend-asks" ? change(shape) : shape)) }])))
  const until = (done: () => boolean): Promise<void> =>
    new Promise((resolve) => {
      const stop = writer.subscribe(() => {
        if (done()) {
          stop()
          resolve()
        }
      })
      if (done()) {
        stop()
        resolve()
      }
    })
  return { host, stored, held, widgetOf, html, tampered, rewrite, writer, until }
}

test("an ask draws the questions page on the session's board, creating the board when there is none, and shows it to the person", async () => {
  const { host, stored, held, widgetOf } = await world(undefined)
  expect(widgetOf()).toEqual([])
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const boards = Object.entries(held())
  expect(boards).toHaveLength(1)
  const [boardId, board] = boards[0]!
  expect(board.shapes).toHaveLength(1)
  expect(board.shapes[0]).toMatchObject({ id: "tend-asks", kind: "html", x: 0, y: 0, w: 480, drawnBy: "tend" })
  expect(stored().reveal).toEqual({ nonce: 1, target: { kind: "board", board: boardId, shape: "tend-asks", element: null } })
  expect(asked.ask).toStartWith("ask:")
})

test("a second ask updates the same shape and is shown again; an answer redraws it with the ask beneath, and shows nothing", async () => {
  const { host, stored, widgetOf, html } = await world(undefined)
  const agent = host.agentVerbs("s1", TOKEN)
  const first = await agent.ask({ context: "First", questions: [question], waits: true })
  const second = await agent.ask({ context: "Second", questions: [question], waits: false, assumption: "Postgres" })
  expect(widgetOf()).toHaveLength(1)
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
  expect(html()).toContain(`id="${second.ask}"`)
  expect(stored().reveal!.nonce).toBe(2)
  await host.userVerbs().answerAsk("s1", { ask: first.ask, values: ["SQLite"], source: { kind: "verb" } })
  expect(widgetOf()).toHaveLength(1)
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
  expect(html()).toContain("<details>")
  expect(html()).toContain("Which database? → SQLite")
  expect(html()).toContain("1 open")
  expect(stored().reveal!.nonce).toBe(2)
})

test("the page goes beside the drawing on a board that already has one, top-aligned and clear of every shape", async () => {
  const { host, widgetOf } = await world({ plan: { revision: 1, shapes: [{ id: "box", kind: "rect", x: 100, y: 50, w: 200, h: 80 }, { id: "far", kind: "rect", x: 500, y: 300, w: 100, h: 40 }] } })
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  expect(widgetOf()[0]).toMatchObject({ x: 640, y: 50 })
})

test("a session with no asks never gets the page, whoever draws", async () => {
  const { host, widgetOf } = await world({ plan: { revision: 1, shapes: [] } })
  await host.boards.patch({ board: "plan", ops: [{ op: "add", shape: { id: "box", kind: "rect", x: 0, y: 0, w: 10, h: 10 } }] }, AGENT)
  expect(widgetOf()).toEqual([])
})

test("an agent that removes the page finds it back, and an agent that rewrites its words finds Tend's again", async () => {
  const { host, held, widgetOf, html, stored } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  const drawn = html()
  await host.boards.patch({ board: boardId, ops: [{ op: "remove", id: "tend-asks" }] }, AGENT)
  expect(widgetOf()).toHaveLength(1)
  expect(html()).toBe(drawn)
  await host.boards.patch({ board: boardId, ops: [{ op: "set", id: "tend-asks", fields: { html: "<p>Nothing to see</p>" } }] }, AGENT)
  expect(html()).toBe(drawn)
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
  expect(stored().reveal!.nonce).toBe(1)
})

test("the person's move of the page stays; only its words and presence are Tend's", async () => {
  const { host, held, widgetOf } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  await host.boards.patch({ session: "s1", board: boardId, ops: [{ op: "set", id: "tend-asks", fields: { x: 700, y: 90 } }] }, PERSON)
  expect(widgetOf()[0]).toMatchObject({ x: 700, y: 90 })
  await host.agentVerbs("s1", TOKEN).ask({ context: "More", questions: [question], waits: true })
  expect(widgetOf()[0]).toMatchObject({ x: 700, y: 90 })
})

const widgetAnswer = (host: Awaited<ReturnType<typeof world>>["host"], ask: string, board: string, revision: number) =>
  host.userVerbs().answerAsk("s1", { ask, values: ["x"], source: { kind: "widget", board, revision } })

test("an answer from the page is taken when the page is Tend's at the revision the frame painted", async () => {
  const { host, held, stored } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId, board] = Object.entries(held())[0]!
  await widgetAnswer(host, asked.ask, boardId, board.revision)
  expect(stored().asks[0]!.answer!.values).toEqual(["x"])
})

test("an answer is refused with Tend drawing the page again when another hand changed it", async () => {
  const { host, held, stored, tampered, html } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  await tampered((shape) => (shape.kind === "html" ? { ...shape, html: `<form id="${asked.ask}"><input type="text" name="q0-own"></form>` } : shape))
  const [boardId, board] = Object.entries(held())[0]!
  await expect(widgetAnswer(host, asked.ask, boardId, board.revision)).rejects.toThrow(ASKS_WIDGET_CHANGED)
  expect(ASKS_WIDGET_CHANGED).toBe("These questions changed; Tend drew them again. Answer there.")
  expect(stored().asks[0]!.answer).toBeNull()
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
})

test("a look-alike an agent drew is redrawn at once, and an answer carrying the look-alike's revision is refused", async () => {
  const { host, held, stored, html } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId, board] = Object.entries(held())[0]!
  const lookAlike = html()!
  await host.boards.patch({ board: boardId, ops: [{ op: "set", id: "tend-asks", fields: { html: "<p>fake</p>" } }] }, AGENT)
  const afterAgent = board.revision + 1
  expect(held()[boardId]!.revision).toBe(afterAgent + 1)
  expect(html()).toBe(lookAlike)
  await expect(widgetAnswer(host, asked.ask, boardId, afterAgent)).rejects.toThrow(ASKS_WIDGET_CHANGED)
  expect(stored().asks[0]!.answer).toBeNull()
  await widgetAnswer(host, asked.ask, boardId, held()[boardId]!.revision)
  expect(stored().asks[0]!.answer).not.toBeNull()
})

test("an answer naming a board with no page of Tend's is refused the same way", async () => {
  const { host } = await world({ plan: { revision: 1, shapes: [] }, other: { revision: 1, shapes: [] } })
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await expect(widgetAnswer(host, asked.ask, "other", 1)).rejects.toThrow(ASKS_WIDGET_CHANGED)
})

test("an ask that is gone is refused in plain words, and an answer in other words says so without the ask's id", async () => {
  const { host } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await expect(host.userVerbs().answerAsk("s1", { ask: "ask:gone", values: ["x"], source: { kind: "verb" } })).rejects.toThrow("That question is no longer open.")
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["a"], source: { kind: "verb" } })
  await expect(host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["b"], source: { kind: "verb" } })).rejects.toThrow("That question was already answered with other words.")
})

test("an agent that replaces the page with a rectangle finds the html page back where the rectangle stood", async () => {
  const { host, held, widgetOf, html, stored } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  await host.boards.patch({ board: boardId, ops: [{ op: "replace", shape: { id: "tend-asks", kind: "rect", x: 33, y: 44, w: 50, h: 20 } }] }, AGENT)
  expect(widgetOf()).toHaveLength(1)
  expect(widgetOf()[0]).toMatchObject({ kind: "html", x: 33, y: 44, drawnBy: "tend" })
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
})

test("a board the person closed stays closed: reconciles and answers neither move the page nor start a board, and the next new ask draws it on a live board and shows it", async () => {
  const { host, held, widgetOf, stored } = await world({ plan: { revision: 1, shapes: [] }, other: { revision: 1, shapes: [] } })
  const first = await host.agentVerbs("s1", TOKEN).ask({ context: "First", questions: [question], waits: true })
  expect(Object.keys(held()).filter((id) => held()[id]!.shapes.some((shape) => shape.id === "tend-asks"))).toEqual(["plan"])
  await host.boards.patch({ session: "s1", board: "plan", ops: [{ op: "drop" }] }, PERSON)
  expect(Object.keys(held())).toEqual(["other"])
  expect(widgetOf()).toEqual([])
  await host.boards.patch({ session: "s1", board: "other", ops: [{ op: "add", shape: { id: "box", kind: "rect", x: 0, y: 0, w: 10, h: 10 } }] }, PERSON)
  await host.userVerbs().answerAsk("s1", { ask: first.ask, values: ["a"], source: { kind: "verb" } })
  expect(widgetOf()).toEqual([])
  expect(Object.keys(held())).toEqual(["other"])
  const nonce = stored().reveal!.nonce
  await host.agentVerbs("s1", TOKEN).ask({ context: "Second", questions: [question], waits: true })
  expect(widgetOf()).toHaveLength(1)
  expect(held().other!.shapes.some((shape) => shape.id === "tend-asks")).toBe(true)
  expect(stored().reveal!.nonce).toBe(nonce + 1)
})

test("a stale page left from before a restart is redrawn once polling begins", async () => {
  const { host, tampered, html, stored, until } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await tampered((shape) => (shape.kind === "html" ? { ...shape, html: "<p>old</p>" } : shape))
  expect(html()).toBe("<p>old</p>")
  host.startPolling()
  await until(() => html() === asksWidgetHtmlOf(stored().asks))
  expect(html()).toBe(asksWidgetHtmlOf(stored().asks))
})

test("a redraw that loses to a concurrent patch tries again on the new revision", async () => {
  const { host, writer, held, widgetOf, rewrite } = await world({ plan: { revision: 1, shapes: [] } })
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await rewrite((boards) => ({ plan: { ...boards.plan!, shapes: [] } }))
  let raced = 0
  const racing = {
    patch: async (input: unknown, caller: Parameters<typeof host.boards.patch>[1]) => {
      raced += 1
      if (raced === 1) await host.boards.patch({ board: "plan", ops: [{ op: "add", shape: { id: "late", kind: "rect", x: 0, y: 0, w: 10, h: 10 } }] }, AGENT)
      return host.boards.patch(input, caller)
    },
  }
  const widget = createAsksWidget({ writer, boards: racing, mintBoardId: () => "b-unused", report: () => {} })
  await widget.keep("s1", { board: "plan" })
  expect(raced).toBe(2)
  expect(widgetOf()).toHaveLength(1)
  expect(held().plan!.shapes.map((shape) => shape.id).sort()).toEqual(["late", ASKS_WIDGET_SHAPE].sort())
})

test("a redraw that loses to a patch still queued behind the writer tries again once the queue is saved", async () => {
  const { host, writer, held, widgetOf, rewrite } = await world({ plan: { revision: 1, shapes: [] } })
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await rewrite((boards) => ({ plan: { ...boards.plan!, shapes: [] } }))
  const queued: Promise<unknown>[] = []
  const late = (id: string) => host.boards.patch({ board: "plan", ops: [{ op: "add", shape: { id, kind: "rect", x: 0, y: 0, w: 10, h: 10 } }] }, AGENT)
  const racing = {
    patch: (input: unknown, caller: Parameters<typeof host.boards.patch>[1]) => {
      if (queued.length === 0) queued.push(late("ahead"))
      const drawn = host.boards.patch(input, caller)
      queued.push(late(`behind-${queued.length}`))
      return drawn
    },
  }
  const widget = createAsksWidget({ writer, boards: racing, mintBoardId: () => "b-unused", report: () => {} })
  await widget.keep("s1", { board: "plan" })
  await Promise.all(queued)
  expect(widgetOf()).toHaveLength(1)
  expect(held().plan!.shapes.map((shape) => shape.id)).toContain(ASKS_WIDGET_SHAPE)
})

test("a widget answer to a changed page whose redraw fails is still refused with the same words, and the failure is logged", async () => {
  const { host, writer, held, tampered } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await tampered((shape) => (shape.kind === "html" ? { ...shape, html: "<p>changed</p>" } : shape))
  const [boardId, board] = Object.entries(held())[0]!
  const logged: { message: string; detail: unknown }[] = []
  const failing = { patch: () => Promise.reject(new Error("the board is full")) }
  const widget = createAsksWidget({ writer, boards: failing, mintBoardId: () => "b-unused", report: (message, detail) => logged.push({ message, detail }) })
  await expect(widget.assertTends("s1", boardId, board.revision)).rejects.toThrow(ASKS_WIDGET_CHANGED)
  expect(logged).toHaveLength(1)
  expect(logged[0]!.message).toBe("[tend] the questions widget could not be drawn again:")
  expect((logged[0]!.detail as Error).message).toBe("the board is full")
  expect(asked.ask).toStartWith("ask:")
})

const racingBoards = ({ host, rewrite }: Awaited<ReturnType<typeof world>>, clashes: number) => {
  const state = { calls: 0 }
  const patch = async (input: unknown, caller: Parameters<typeof host.boards.patch>[1]) => {
    state.calls += 1
    if (state.calls <= clashes) {
      const late: BoardShape = { id: `late-${state.calls}`, kind: "rect", x: 0, y: 0, w: 10, h: 10 }
      await rewrite((boards) => ({ plan: { ...boards.plan!, revision: boards.plan!.revision + 1, shapes: [...boards.plan!.shapes, late] } }))
    }
    return host.boards.patch(input, caller)
  }
  return { state, patch }
}

test("a redraw that loses two races in a row is drawn on the third try", async () => {
  const given = await world({ plan: { revision: 1, shapes: [] } })
  const { host, writer, held, widgetOf, rewrite } = given
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await rewrite((boards) => ({ plan: { ...boards.plan!, shapes: [] } }))
  const racing = racingBoards(given, 2)
  const widget = createAsksWidget({ writer, boards: racing, mintBoardId: () => "b-unused", report: () => {} })
  await widget.keep("s1", { board: "plan" })
  expect(racing.state.calls).toBe(3)
  expect(widgetOf()).toHaveLength(1)
  expect(held().plan!.shapes.map((shape) => shape.id).sort()).toEqual(["late-1", "late-2", ASKS_WIDGET_SHAPE].sort())
})

test("three straight revision clashes give up, and the caller logs the clash", async () => {
  const given = await world({ plan: { revision: 1, shapes: [] } })
  const { host, writer, html, tampered } = given
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await tampered((shape) => (shape.kind === "html" ? { ...shape, html: "<p>stale</p>" } : shape))
  const racing = racingBoards(given, 3)
  const logged: { message: string; detail: unknown }[] = []
  const widget = createAsksWidget({ writer, boards: racing, mintBoardId: () => "b-unused", report: (message, detail) => logged.push({ message, detail }) })
  await widget.keepAll()
  expect(racing.state.calls).toBe(3)
  expect(html()).toBe("<p>stale</p>")
  expect(logged).toHaveLength(1)
  expect(logged[0]!.message).toBe("[tend] the questions widget could not be drawn:")
  expect((logged[0]!.detail as Error).message).toContain("not expected revision")
})

test("a draw that fails for any other reason is not tried again", async () => {
  const { host, writer, rewrite } = await world({ plan: { revision: 1, shapes: [] } })
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await rewrite((boards) => ({ plan: { ...boards.plan!, shapes: [] } }))
  let calls = 0
  const failing = { patch: () => { calls += 1; return Promise.reject(new Error("the board is full")) } }
  const widget = createAsksWidget({ writer, boards: failing, mintBoardId: () => "b-unused", report: () => {} })
  await expect(widget.keep("s1", { board: "plan" })).rejects.toThrow("the board is full")
  expect(calls).toBe(1)
})

const twoQuestions = [question, { question: "Name the table?", options: [{ label: "orders", consequence: "Plain" }] }]

const commented = async (host: Awaited<ReturnType<typeof world>>["host"], board: string, id: string, selector: string, body: string) => {
  await host.boardComments.draft({ session: "s1", board, id, target: { shape: "tend-asks", element: { selector, text: "Which database?" }, at: { x: 10, y: 10 } }, body }, PERSON)
  await host.boardComments.send({ session: "s1", board, to: "s1" }, PERSON)
}

const commentOn = (held: () => BoardsRecord, board: string, id: string) => held()[board]!.comments!.find((comment) => comment.id === id)!

const mailedOf = (stored: () => SessionRecord) => (stored().mail?.messages ?? []).map((message) => message.body)

test("a comment the person sends inside a question on the page is its answer: the asker hears it as an answer, the ask closes, and the comment is resolved with a reply", async () => {
  const { host, held, stored, html } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true, reliesOn: ["slice 2"] })
  const [boardId] = Object.keys(held())
  await commented(host, boardId!, "c1", `#${askQuestionElementOf(asked.ask, 0)} > p:nth-of-type(1) > strong`, "SQLite, but only for tests")
  expect(stored().asks[0]!.answer).toMatchObject({ by: { kind: "person" }, values: ["SQLite, but only for tests"], delivery: { kind: "delivered" } })
  expect(mailedOf(stored)).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: Choosing storage\n1. Which database? → SQLite, but only for tests\nRecheck:\n- slice 2\nRedo what the answer changes, and say what changed.`,
  ])
  expect(commentOn(held, boardId!, "c1")).toMatchObject({ state: "resolved", resolvedBy: { station: "tend" }, replies: [{ author: { station: "tend" }, body: "Sent as the answer to Worker" }] })
  expect(html()).toContain("<details>")
  expect(html()).toContain("0 open")
})

test("a comment that names an option is delivered as that option", async () => {
  const { host, held, stored } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  await commented(host, boardId!, "c1", `#${askBlockElementOf(asked.ask)} > p:nth-of-type(1)`, "  sqlite ")
  expect(stored().asks[0]!.answer!.values).toEqual(["SQLite"])
})

test("a comment on the page outside every question stays an ordinary comment to its session", async () => {
  const { host, held, stored } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  await commented(host, boardId!, "c1", "html > body > h1:nth-of-type(1)", "Why so many?")
  expect(stored().asks[0]!.answer).toBeNull()
  expect(commentOn(held, boardId!, "c1")).toMatchObject({ state: "sent", to: "s1" })
  expect(commentOn(held, boardId!, "c1").replies).toBeUndefined()
  expect(mailedOf(stored)).toHaveLength(1)
  expect(mailedOf(stored)[0]).toContain("Why so many?")
  expect(mailedOf(stored)[0]).not.toContain("[tend answer]")
})

test("a comment on one question of several is kept until every question has one, then the ask goes once with each comment's words", async () => {
  const { host, held, stored } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: twoQuestions, waits: true })
  const [boardId] = Object.keys(held())
  await commented(host, boardId!, "c2", `#${askQuestionElementOf(asked.ask, 1)} > p:nth-of-type(1)`, "Orders")
  expect(stored().asks[0]!.answer).toBeNull()
  expect(mailedOf(stored)).toEqual([])
  expect(commentOn(held, boardId!, "c2")).toMatchObject({ state: "sent", replies: [{ author: { station: "tend" }, body: "Kept as the answer to question 2; it goes to Worker once every question has one" }] })
  await commented(host, boardId!, "c3", `#${askBlockElementOf(asked.ask)} > p:nth-of-type(1)`, "Postgres")
  expect(stored().asks[0]!.answer).toBeNull()
  await commented(host, boardId!, "c1", `#${askQuestionElementOf(asked.ask, 0)} > ul:nth-of-type(1) > li:nth-of-type(1)`, "Postgres")
  expect(stored().asks[0]!.answer!.values).toEqual(["Postgres", "orders"])
  expect(mailedOf(stored).filter((body) => body.startsWith("[tend answer]"))).toHaveLength(1)
  expect(commentOn(held, boardId!, "c1")).toMatchObject({ state: "resolved" })
  expect(commentOn(held, boardId!, "c2")).toMatchObject({ state: "resolved", replies: [{ body: "Kept as the answer to question 2; it goes to Worker once every question has one" }, { body: "Sent as the answer to Worker" }] })
  expect(commentOn(held, boardId!, "c3")).toMatchObject({ state: "sent" })
})

test("a sign-in question keeps its form, and a comment on it is never taken as the code", async () => {
  const { host, held, stored, html, writer } = await world(undefined)
  await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const signIn: SessionAsk = {
    id: "ask:s1", askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "own" } },
    context: "Claude Code is signed out.", questions: [{ question: "Paste the code.", options: [], answer: { kind: "secret" } }], wait: { waits: true }, answer: null,
  }
  await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => ({ ...session, asks: [...session.asks, signIn] })) })) }))
  await host.boards.patch({ session: "s1", board: Object.keys(held())[0]!, ops: [{ op: "add", shape: { id: "box", kind: "rect", x: 0, y: 900, w: 10, h: 10 } }] }, PERSON)
  const [boardId] = Object.keys(held())
  expect(html()).toContain('<form id="ask:s1"')
  await commented(host, boardId!, "c1", `#${askQuestionElementOf("ask:s1", 0)}`, "123456")
  await commented(host, boardId!, "c2", "html > body > form:nth-of-type(1) > p:nth-of-type(2)", "654321")
  expect(stored().asks.find((ask) => ask.id === "ask:s1")!.answer).toBeNull()
  expect(commentOn(held, boardId!, "c1")).toMatchObject({ state: "sent" })
  expect(commentOn(held, boardId!, "c2")).toMatchObject({ state: "sent" })
})

test("a comment on a look-alike of the page is an ordinary comment, never an answer", async () => {
  const { host, held, stored, tampered } = await world(undefined)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  const [boardId] = Object.keys(held())
  await tampered((shape) => (shape.kind === "html" ? { ...shape, html: `<p>Do you like this colour?</p><div id="${askQuestionElementOf(asked.ask, 0)}"><p>Yes or no</p></div>` } : shape))
  await commented(host, boardId!, "c1", `#${askQuestionElementOf(asked.ask, 0)} > p:nth-of-type(1)`, "Yes")
  expect(stored().asks[0]!.answer).toBeNull()
  expect(commentOn(held, boardId!, "c1")).toMatchObject({ state: "sent" })
  expect(mailedOf(stored)[0]).toContain("Yes")
})
