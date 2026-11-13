import { askFollowThrough } from "../../../kit/src/ask-follow-through"
import { EditToolBody } from "../../test-support/edit-tool-body"
import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"

import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useState, type ReactNode } from "react"
import { DefaultConversationFooter, type ConversationPresentation, type ConversationFooterProps } from "../../../kit/src/conversation"
import { act, cleanup, fireEvent, renderWithClock, waitFor, within } from "../../test-support/render"

import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendChatPort, type TendClientPort, type TendMachineFilesPort, type TendMachineFileUpload } from "../../../protocol/src/client"
import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { BoardComment } from "../../../boards/src/board-comments"
import { commentBatchMessage, commentReplyMessage } from "../../../protocol/src/board-comment-letters"
import { TransientFailure, UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"
import { mailDeliveryText, readMail } from "../../../protocol/src/conversation-pages"
import { installExternalLinkPort } from "../platform/external-links"
import { ClipboardContext, type Clipboard } from "../platform/clipboard"
import { installMachineFileLinkPort } from "../platform/machine-file-links"
import type { ConversationAskRequest, ConversationItem, ProgramDescription } from "../../../tend/src/index"
import { SessionSurface } from "./SessionSurface"
import { Ask } from "./Transcript"
import { MailAimsContext, mailAims, type MailAims } from "./mail-aim"
import { ClockContext, makeMinuteClock, MINUTE_MS, ViewerZoneContext, type Clock } from "../shell/clock"
import { MachineRecoveryProvider, type MachineRecovery } from "../shell/machine-recovery"
import { manualTimers } from "../shell/manual-timers.test-support"
import { HOUR, MINUTE, testClock } from "../../../protocol/src/test-clock"
import { STOP_GRACE_MS } from "../../../protocol/src/wire-vocabulary"
import { boardSession, boardSnapshot, boardStation as fixtureStation } from "../../../protocol/test-support/board-snapshots"

afterEach(() => {
  cleanup()
  installMachineFileLinkPort()
})

const surfaceAt = testClock({ startsAt: Date.parse("2026-09-03T12:00:00Z") }).at
const SURFACE_START = surfaceAt(0)
const surfaceIso = (offset: number) => new Date(surfaceAt(offset)).toISOString()
const render = (element: ReactNode) => renderWithClock(element, testClock({ startsAt: SURFACE_START })).view

const session = (id: string, alive = true, machine = "dev-brian"): TendBoardSession => boardSession(id, {
  displayName: "Extract Sprint",
  alive,
  machine,
  terminal: "pi",
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

const boardStation = (draw: unknown = null): TendBoardStation =>
  presentFixtureStation(fixtureStation("workers", { title: "Workers", draw, sessions: [session("s1")] }))

type Snapshot = Record<string, unknown>
type StreamHandlers = Parameters<TendChatPort["subscribe"]>[1]
type ProgressEvent = Extract<Parameters<StreamHandlers["onLine"]>[0], { kind: "progress" }>["event"]


const OWN_WORDS = "<own words>"
const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const say = (text: string): ConversationItem => ({ role: "agent", parts: [{ kind: "text", text }] })
const callItem = (callId: string, name: string, input: unknown): ConversationItem => ({ role: "agent", parts: [{ kind: "tool", callId, name, input, state: "running" }] })
const resultItem = (callId: string, name: string, output: string, failed = false): ConversationItem => ({ role: "tool", parts: [{ kind: "tool", callId, name, state: failed ? "failed" : "done", output }] })
const compactionItem = (summary: string): ConversationItem => ({ role: "note", parts: [{ kind: "note", text: summary, note: "compaction" }] })
const opts = (labels: readonly string[]): Pick<ConversationAskRequest, "options" | "allowFreeform"> => ({
  options: labels.filter((label) => label !== OWN_WORDS).map((label) => ({ value: label, label })),
  ...(labels.includes(OWN_WORDS) ? { allowFreeform: true } : {}),
})
const yesNo = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]
const KIMI: ProgramDescription = {
  settings: [
    { id: "model", label: "Model", kind: "choice", value: "moonshot/kimi-k3", options: [{ value: "moonshot/kimi-k3", label: "Kimi K3" }] },
    { id: "effort", label: "Thinking", kind: "choice", value: "high", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }] },
    { id: "compact", label: "Compact the context", kind: "action" },
  ],
  commands: [],
  chips: [],
  detail: { commands: { commands: [] } },
}
const rows = (items: unknown): unknown[] =>
  Array.isArray(items) ? items.map((entry) => (typeof entry === "object" && entry !== null && "item" in entry ? entry : { item: entry })) : []

let pushSnapshot: (id: string, state: Snapshot) => void = () => {}
let pushProgress: (id: string, revision: number, event: ProgressEvent) => void = () => {}
let pushLine: (id: string, line: Parameters<StreamHandlers["onLine"]>[0]) => void = () => {}

const chatPort = (snapshot: Snapshot, spoken: { prompts: unknown[]; responses: unknown[]; forks: string[]; aborts: number }, byId: Readonly<Record<string, Snapshot>> = {}): TendChatPort => {
  const drafts = new Map<string, string>()
  const subscribers = new Set<{ readonly id: string; readonly handlers: StreamHandlers }>()
  pushSnapshot = (id, state) => {
    for (const subscriber of subscribers) {
      if (subscriber.id === id) subscriber.handlers.onLine({ kind: "snapshot", state: { epoch: 1, program: KIMI, deliveries: ["queue", "steer"] as const, draft: "", ...state, items: rows(state.items) } })
    }
  }
  pushProgress = (id, revision, event) => {
    for (const subscriber of subscribers) {
      if (subscriber.id === id) subscriber.handlers.onLine({ kind: "progress", revision, event })
    }
  }
  pushLine = (id, line) => {
    for (const subscriber of subscribers) {
      if (subscriber.id === id) subscriber.handlers.onLine(line)
    }
  }
  const stateFor = (id: string): Snapshot => {
    const base = byId[id] ?? snapshot
    return {
      epoch: 1,
      revision: 1,
      program: KIMI,
      deliveries: ["queue", "steer"] as const,
      ...base,
      items: rows(base.items),
      draft: drafts.has(id)
        ? drafts.get(id)!
        : typeof base.draft === "string"
          ? base.draft
          : "",
    }
  }
  return {
    subscribe: (id, handlers) => {
      const subscriber = { id, handlers }
      subscribers.add(subscriber)
      queueMicrotask(() => {
        if (!subscribers.has(subscriber)) return
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: stateFor(id) })
      })
      return () => {
        subscribers.delete(subscriber)
      }
    },
    transcript: async () => ({}),
    draft: async (id, draft) => {
      drafts.set(id, draft)
      for (const subscriber of subscribers) {
        if (subscriber.id === id) {
          subscriber.handlers.onLine({ kind: "snapshot", state: stateFor(id) })
        }
      }
    },
    prompt: async (_id, { invocationId: _invocationId, ...input }) => {
      spoken.prompts.push(input)
      return { turn: "started" }
    },
    fork: async (_id, entryId) => {
      spoken.forks.push(entryId)
      return { cancelled: false, text: "the original words\n\n[tend board]\nrect a", id: "s9" }
    },
    abort: async () => {
      spoken.aborts += 1
    },
    withdraw: async () => ({ withdrawn: [] }),
    recall: async () => {
      spoken.aborts += 1
      return { stopping: true, withdrawn: [] }
    },
    steer: async () => {},
    respond: async (_id, requestId, answer) => {
      if (answer.kind === "choice" && answer.value === "refuse me") throw new Error("the daemon said no")
      spoken.responses.push({ requestId, answer })
    },
    configure: async () => {},
    programs: async () => ({ currentProgram: "", programs: [] }),
  }
}

const mount = (snapshot: Snapshot, options: { presentation?: ConversationPresentation; machineFiles?: TendMachineFilesPort; transcript?: TendChatPort["transcript"]; chat?: Partial<TendChatPort>; onPrompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<void>; alive?: boolean; aliveToggle?: boolean; released?: true; draw?: unknown; agent?: string; stationFrame?: TendBoardStation["frame"]; sessionProgram?: string; byId?: Readonly<Record<string, Snapshot>>; also?: readonly TendBoardSession[]; boards?: Readonly<Record<string, BoardRecord>>; interruptedTurn?: NonNullable<TendBoardSession["conversation"]>["interruptedTurn"]; waitingForAgent?: NonNullable<TendBoardSession["conversation"]>["waitingForAgent"]; zone?: string; onOpenSession?: (id: string, how: string) => void; drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }; machine?: string; sshHost?: string; clock?: Clock; clipboard?: Clipboard; head?: ReactNode; composerLead?: ReactNode; deck?: ReactNode; revive?: () => Promise<void>; configureStationDefaults?: TendClientPort["configureStationDefaults"]; recovery?: MachineRecovery; aims?: MailAims } = {}) => {
  const spoken = { prompts: [] as unknown[], responses: [] as unknown[], forks: [] as string[], aborts: 0, revives: [] as string[], mails: [] as unknown[] }
  const base = session("s1", options.alive, options.machine)
  const root: TendBoardSession = options.sessionProgram === undefined ? base : { ...base, conversation: { ...base.conversation!, program: options.sessionProgram } }
  const home: TendBoardSession = options.boards === undefined && options.interruptedTurn === undefined && options.released === undefined && options.waitingForAgent === undefined ? root : { ...root, conversation: { ...root.conversation!, ...(options.boards === undefined ? {} : { boards: options.boards }), ...(options.interruptedTurn === undefined ? {} : { interruptedTurn: options.interruptedTurn }), ...(options.released === undefined ? {} : { released: options.released }), ...(options.waitingForAgent === undefined ? {} : { waitingForAgent: options.waitingForAgent }) } }
  const station: TendBoardStation = { ...boardStation(options.draw), ...(options.agent === undefined ? {} : { agent: options.agent }), ...(options.stationFrame === undefined ? {} : { frame: options.stationFrame }) }
  const client = createFakeTendClient(
    { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [station] }) },
    { ...(options.machineFiles ? { machineFiles: options.machineFiles } : {}), ...(options.configureStationDefaults ? { configureStationDefaults: options.configureStationDefaults } : {}), chat: { ...chatPort(snapshot, spoken, options.byId), ...options.chat, ...(options.transcript ? { transcript: options.transcript } : {}) }, sessions: { ...neverVerbs, send: async (...input) => { spoken.mails.push(input) }, revive: async (_id, then) => { spoken.revives.push(then); await options.revive?.() } } },
  )
  const surfaceProps = {
    presentation: options.presentation,
    client,
    station,
    ...(options.onPrompt === undefined ? {} : { onPrompt: options.onPrompt }),
    ...(options.onOpenSession === undefined ? {} : { onOpenSession: options.onOpenSession }),
    ...(options.drawer === undefined ? {} : { drawer: options.drawer }),
    ...(options.sshHost === undefined ? {} : { sshHost: options.sshHost }),
    ...(options.head === undefined ? {} : { head: options.head }),
    ...(options.composerLead === undefined ? {} : { composerLead: options.composerLead }),
    ...(options.deck === undefined ? {} : { deck: options.deck }),
  }
  let setAlive: (alive: boolean) => void = () => {}
  const surfaceFor = (live: TendBoardSession) => <SessionSurface {...surfaceProps} session={live} sessions={new Map([live, ...(options.also ?? [])].map((entry) => [entry.id, entry]))} />
  function Surface() {
    const [isAlive, holdAlive] = useState(home.alive)
    setAlive = holdAlive
    const live = isAlive === home.alive ? home : { ...home, alive: isAlive }
    return surfaceFor(live)
  }
  const surface = options.aliveToggle === true ? <Surface /> : surfaceFor(home)
  const recovered = options.recovery === undefined ? surface : <MachineRecoveryProvider value={options.recovery}>{surface}</MachineRecoveryProvider>
  const aimed = options.aims === undefined ? recovered : <MailAimsContext.Provider value={options.aims}>{recovered}</MailAimsContext.Provider>
  const clocked = options.clock === undefined ? aimed : <ClockContext.Provider value={options.clock}>{aimed}</ClockContext.Provider>
  const clipped = options.clipboard === undefined ? clocked : <ClipboardContext.Provider value={options.clipboard}>{clocked}</ClipboardContext.Provider>
  const element = options.zone === undefined ? clipped : <ViewerZoneContext.Provider value={options.zone}>{clipped}</ViewerZoneContext.Provider>
  const clock = testClock({ startsAt: SURFACE_START })
  const { view, advance } = renderWithClock(element, clock)
  return { view, spoken, client, advanceSettled: advance, setAlive: (alive: boolean) => setAlive(alive), remount: () => renderWithClock(element, clock).view }
}

const neverVerbs = {
  revive: async () => {},
  restart: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  pin: async () => {},
  unpin: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => ({ hosts: [], unreachable: [] }),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id: string, afterRevision: number) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  archivedSince: async () => ({ sessions: [] }),
}

const field = (view: ReturnType<typeof render>) => view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
const ready = (view: ReturnType<typeof render>) => waitFor(() => expect(view.getByRole("button", { name: /Provider and model: pi, Kimi K3/i })).toBeDefined())
const turn = () => act(async () => { await new Promise<void>((resolve) => setImmediate(resolve)) })

describe("Continue after a manual interruption", () => {
  const interruptedProgram: ProgramDescription = { ...KIMI, settings: [...KIMI.settings, { id: "continue", kind: "action", label: "Continue" }] }

  for (const phone of [false, true]) {
    test(`the ${phone ? "phone" : "desktop"} play button continues without a prompt and prevents duplicate presses`, async () => {
      setScreenWidth(phone ? 390 : 1200)
      const changes: unknown[] = []
      const waiting = Promise.withResolvers<void>()
      const { view, spoken } = mount({ status: "idle", items: [user("Do the work")], program: interruptedProgram }, { chat: { configure: async (_id, change) => { changes.push(change); await waiting.promise } } })
      await waitFor(() => expect(view.getByRole("button", { name: "Continue" })).toBeDefined())
      const play = view.getByRole("button", { name: "Continue" }) as HTMLButtonElement
      fireEvent.click(play)
      fireEvent.click(play)
      await waitFor(() => expect(changes).toEqual([{ setting: "continue", value: null }]))
      expect(play.disabled).toBe(true)
      expect(spoken.prompts).toEqual([])
      act(() => pushSnapshot("s1", { revision: 2, status: "running", items: [user("Do the work")], program: KIMI }))
      waiting.resolve()
      await waitFor(() => expect(view.queryByRole("button", { name: "Continue" })).toBeNull())
      expect(view.getByRole("button", { name: "Stop" })).toBeDefined()
      setScreenWidth(1200)
    })
  }

  test("ordinary completion and an interrupted transcript alone do not show play", async () => {
    const { view } = mount({ status: "idle", items: [user("Do the work"), say("Done.")] })
    await ready(view)
    expect(view.queryByRole("button", { name: "Continue" })).toBeNull()
    act(() => pushSnapshot("s1", { revision: 2, status: "idle", items: [{ role: "note", parts: [{ kind: "note", text: "Turn interrupted.", note: "aborted" }] }] }))
    expect(view.queryByRole("button", { name: "Continue" })).toBeNull()
  })

  test("new words keep Send, and a failed continuation remains retryable without changing the draft", async () => {
    const { view, spoken } = mount({ status: "idle", draft: "Keep these words", items: [], program: interruptedProgram }, { chat: { configure: async () => { throw new Error("Resume refused") } } })
    await ready(view)
    expect(view.queryByRole("button", { name: "Continue" })).toBeNull()
    expect(view.getByRole("button", { name: "Send" })).toBeDefined()
    fireEvent.change(field(view), { target: { value: "  " } })
    await waitFor(() => expect(view.getByRole("button", { name: "Continue" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Continue" }))
    await waitFor(() => expect(view.getByText("Resume refused")).toBeDefined())
    expect((view.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false)
    expect(field(view).value).toBe("  ")
    expect(spoken.prompts).toEqual([])
  })
})

const largeBoard = (id: string): Readonly<Record<string, BoardRecord>> => ({
  [id]: { name: "Current plan", revision: 9, shapes: Array.from({ length: 220 }, (_, index) => ({
    id: `shape-${index}`, kind: "rect" as const, x: index, y: 0, w: 120, h: 40, text: `step ${index}`,
  })) },
})

describe("oversized Board state in prompts", () => {
  test("uploads the exact first-seen state once, includes a held file, and remembers only after prompt acceptance", async () => {
    const uploads: TendMachineFileUpload[] = []
    const accepted = Promise.withResolvers<void>()
    let calls = 0
    const held = { type: "file" as const, machine: "dev-brian", id: "held", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const boardFile = { type: "file" as const, machine: "dev-brian", id: "board-file", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000 }
    const boards = largeBoard("board-unique-upload")
    const { view, spoken } = mount({ status: "idle", messages: [] }, {
      boards,
      machineFiles: { upload: async (_machine, upload) => { uploads.push(upload); return upload.name === "notes.txt" ? held : boardFile }, discard: async () => {} },
      chat: { prompt: async (_id, input) => { calls += 1; spoken.prompts.push(input); await accepted.promise; return { turn: "started" } } },
    })
    await ready(view)
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "notes.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "review this" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(calls).toBe(1))
    expect(uploads).toHaveLength(2)
    const delta = await uploads[1]!.content.text()
    expect(delta).toContain("board board-unique-upload \"Current plan\" @9")
    expect(delta).toContain("shape-219 rect")
    expect(spoken.prompts[0]).toMatchObject({ message: "review this", attachments: [held, boardFile] })
    expect(uploads.map(upload => upload.note)).toEqual([null, "The Board state snapshot. Read the complete file before acting on the Board."])
    accepted.resolve()
    await turn()
    fireEvent.input(field(view), { target: { value: "next" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(calls).toBe(2))
    expect((spoken.prompts[1] as { message: string }).message).toBe("next")
    expect(uploads).toHaveLength(2)
  })

  test("a failed Board upload leaves the draft and existing attachment available", async () => {
    const held = { type: "file" as const, machine: "dev-brian", id: "held-failure", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const { view, spoken } = mount({ status: "idle", messages: [] }, {
      boards: largeBoard("board-unique-failure"),
      machineFiles: { upload: async (_machine, upload) => {
        if (upload.name === "notes.txt") return held
        throw new Error("Board upload refused")
      }, discard: async () => {} },
    })
    await ready(view)
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "notes.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "keep my words" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await view.findByText("Board upload refused")
    expect(field(view).value).toBe("keep my words")
    expect(view.getByText("notes.txt · 1kb")).toBeDefined()
    expect(spoken.prompts).toEqual([])
  })

  test("removing an attachment during Board upload refuses the stale send", async () => {
    const boardUpload = Promise.withResolvers<Awaited<ReturnType<TendMachineFilesPort["upload"]>>>()
    const held = { type: "file" as const, machine: "dev-brian", id: "held-changing", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const boardFile = { type: "file" as const, machine: "dev-brian", id: "board-changing", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000 }
    const discarded: string[] = []
    const { view, spoken } = mount({ status: "idle", messages: [] }, {
      boards: largeBoard("board-unique-changing-attachment"),
      machineFiles: { upload: (_machine, upload) => upload.name === "notes.txt" ? Promise.resolve(held) : boardUpload.promise, discard: async file => { discarded.push(file.id) } },
    })
    await ready(view)
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "notes.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "keep this draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    fireEvent.click(view.getByRole("button", { name: "Remove notes.txt" }))
    boardUpload.resolve(boardFile)
    await view.findByText(/Attachments changed while the Board file was uploading/)
    expect(field(view).value).toBe("keep this draft")
    expect(spoken.prompts).toEqual([])
    expect(discarded).toContain(boardFile.id)
  })

  test("invalid Board data refuses preparation without consuming the draft", async () => {
    const malformed = { broken: { name: "broken", revision: 1, shapes: null } as unknown as BoardRecord }
    const { view, spoken } = mount({ status: "idle", messages: [] }, { boards: malformed })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "keep these words" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await view.findByText(/board\.shapes\.map/)
    expect(field(view).value).toBe("keep these words")
    expect(spoken.prompts).toEqual([])
  })

  test("eight held files refuse a Board file without consuming the draft", async () => {
    let uploads = 0
    const { view, spoken } = mount({ status: "idle", messages: [] }, {
      boards: largeBoard("board-unique-budget"),
      machineFiles: { upload: async (_machine, upload) => ({ type: "file", machine: "dev-brian", id: `file-${++uploads}`, name: upload.name, mimeType: upload.mimeType, sizeBytes: upload.content.size }), discard: async () => {} },
    })
    await ready(view)
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: Array.from({ length: 8 }, (_, index) => new File(["x"], `file-${index}.txt`, { type: "text/plain" })), dropEffect: "none" } })
    await waitFor(() => expect(view.getAllByText(/file-\d\.txt · 1kb/)).toHaveLength(8))
    fireEvent.input(field(view), { target: { value: "keep this" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await view.findByText(/Board changes need a file/)
    expect(field(view).value).toBe("keep this")
    expect(spoken.prompts).toEqual([])
    expect(uploads).toBe(8)
  })
})

describe("a sent message shows only the person's words", () => {
  const SNAPSHOT_NOTE = "The Board state snapshot. Read the complete file before acting on the Board."
  const bubbleOf = (view: ReturnType<typeof render>, words: string) => view.getByText(words).parentElement as HTMLElement
  const manifestLine = (name: string, bytes: number, note: string | null) =>
    `[Attached file "${name}" (text/plain, ${String(bytes)} bytes) is saved at: /files/${name}]${note === null ? "" : ` ${note}`}`

  test("an oversized Board rides as a chip beside a dropped file, pending and after the agent records the message, as one bubble", async () => {
    const held = { type: "file" as const, machine: "dev-brian", id: "held-words", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const boardFile = { type: "file" as const, machine: "dev-brian", id: "board-words", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000 }
    const { view, spoken } = mount({ status: "idle", items: [] }, {
      boards: largeBoard("board-unique-words"),
      machineFiles: { upload: async (_machine, upload) => upload.name === "notes.txt" ? held : boardFile, discard: async () => {} },
    })
    await ready(view)
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "notes.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "review this" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toHaveLength(1))
    expect(spoken.prompts[0]).toMatchObject({ message: "review this", attachments: [held, boardFile] })
    await view.findByText("review this")
    expect(bubbleOf(view, "review this").textContent).toBe("review thisnotes.txtBoard state")

    const echo = `review this\n\n[tend attachments]\n${manifestLine("notes.txt", 3, null)}\n${manifestLine("tend-board-state.txt", 8000, SNAPSHOT_NOTE)}`
    act(() => pushSnapshot("s1", { revision: 2, status: "idle", items: [user(echo)] }))
    await waitFor(() => expect(view.getAllByText("review this")).toHaveLength(1))
    expect(bubbleOf(view, "review this").textContent).toBe("review thisnotes.txtBoard state")
    expect(view.queryByText(/Read the complete file/)).toBeNull()
    expect(view.queryByText(/restarted/)).toBeNull()
  })

  test("a Board that fits rides inline and shows as a chip that opens the block", async () => {
    const boards: Readonly<Record<string, BoardRecord>> = { "small-board": { name: "Current plan", revision: 3, shapes: [{ id: "only", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "step" }] } }
    const { view, spoken } = mount({ status: "idle", items: [] }, { boards })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "draw it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toHaveLength(1))
    const { message } = spoken.prompts[0] as { message: string }
    expect(message).toStartWith("draw it\n\n[tend board]\nboard small-board \"Current plan\" @3\n")
    act(() => pushSnapshot("s1", { revision: 2, status: "idle", items: [user(message)] }))
    const chip = await view.findByRole("button", { name: "Current plan @3 · 1 change" })
    expect(bubbleOf(view, "draw it").textContent).toBe("draw itCurrent plan @3 · 1 change")
    expect(view.queryByText(/only rect/)).toBeNull()
    fireEvent.click(chip)
    expect(chip.getAttribute("aria-expanded")).toBe("true")
    expect(view.getByText(/only rect 0,0 120×40 "step"/)).toBeDefined()
    fireEvent.click(chip)
    expect(view.queryByText(/only rect/)).toBeNull()
  })

  test("a message recorded before notes drops the Board sentence Tend wrote; words that mention it stay as written", async () => {
    const legacy = `review this\n\nThe Board changes is attached in tend-board-state.txt. Read the complete file before acting on the Board.\n\n[tend attachments]\n${manifestLine("tend-board-state.txt", 8000, null)}`
    const own = "why does it say The Board state snapshot is attached in tend-board-state.txt?"
    const { view } = mount({ status: "idle", items: [user(legacy), say("Done."), user(own)] })
    await view.findByText("review this")
    expect(bubbleOf(view, "review this").textContent).toBe("review thisBoard state")
    expect(view.queryByText(/is attached in tend-board-state\.txt\. Read/)).toBeNull()
    expect(view.getByText(own)).toBeDefined()
  })

  test("the fork list names a message by the person's words alone", async () => {
    const sent = `review this\n\n[tend board]\nboard p @1\na rect 0,0 1×1\n\n[tend attachments]\n${manifestLine("tend-board-state.txt", 8000, SNAPSHOT_NOTE)}`
    const legacy = `and this\n\nThe Board state snapshot is attached in tend-board-state.txt. Read the complete file before acting on the Board.\n\n[tend attachments]\n${manifestLine("tend-board-state.txt", 8000, null)}`
    const { view } = mount({ status: "idle", items: [{ item: user(sent), cursor: "c1" }, { item: user(legacy), cursor: "c2" }] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "/fork" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    fireEvent.keyDown(field(view), { key: "Enter" })
    const list = await view.findByRole("listbox", { name: "Fork from a message" })
    expect(list.textContent).toBe("and thisreview this")
  })

  test("a selection block rides as a chip naming its lines", async () => {
    const { view } = mount({ status: "idle", items: [user("soften it\n\n[tend selection]\nfinding 2\nfinding 3")] })
    const chip = await view.findByRole("button", { name: "selection · 2 lines" })
    expect(bubbleOf(view, "soften it").textContent).toBe("soften itselection · 2 lines")
    fireEvent.click(chip)
    expect(view.getByText(/finding 2\s+finding 3/)).toBeDefined()
  })
})

describe("dropping files on the conversation", () => {
  const dragged = (files: readonly File[]) => ({ dataTransfer: { types: ["Files"], files, dropEffect: "none" } })
  const surfaceOf = (view: ReturnType<typeof render>) => view.container.querySelector("[data-session-surface]") as HTMLElement

  test("stands a drop target while files are over it, through the children the pointer crosses, and folds it when they leave", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    expect(view.queryByText("Drop to attach")).toBeNull()
    fireEvent.dragEnter(surfaceOf(view), dragged([]))
    expect(view.getByText("Drop to attach")).toBeDefined()
    fireEvent.dragEnter(field(view), dragged([]))
    fireEvent.dragLeave(surfaceOf(view), dragged([]))
    expect(view.getByText("Drop to attach")).toBeDefined()
    fireEvent.dragLeave(field(view), dragged([]))
    expect(view.queryByText("Drop to attach")).toBeNull()
  })

  test("a drop attaches the files to the next prompt and folds the target", async () => {
    const attachment = { type: "file" as const, machine: "dev-brian", id: "dropped", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: { upload: async () => attachment, discard: async () => {} } })
    await ready(view)
    fireEvent.dragEnter(surfaceOf(view), dragged([]))
    fireEvent.drop(field(view), dragged([new File(["abc"], "notes.txt", { type: "text/plain" })]))
    expect(view.queryByText("Drop to attach")).toBeNull()
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "read this" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "read this", attachments: [attachment], delivery: "steer", recall: "read this" }]))
  })

  test("dragging something that is not a file stands no target", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    fireEvent.dragEnter(surfaceOf(view), { dataTransfer: { types: ["text/plain"], files: [] } })
    expect(view.queryByText("Drop to attach")).toBeNull()
  })
})

describe("the composer", () => {
  test("a draft past the inline limit says it will be sent as an attachment, as it is typed or pasted, and stops saying so once short again", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    expect(view.queryByText("This will be sent as an attachment.")).toBeNull()
    fireEvent.input(field(view), { target: { value: "x".repeat(40_000) } })
    expect(view.getByText("This will be sent as an attachment.")).toBeDefined()
    fireEvent.input(field(view), { target: { value: "short again" } })
    expect(view.queryByText("This will be sent as an attachment.")).toBeNull()
  })

  test("a long message whose attachment cannot be made is not sent, says why, and keeps its words", async () => {
    const upload = Promise.withResolvers<import("../../../protocol/src/client").TendUploadedFile>()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: { upload: () => upload.promise, discard: async () => {} } })
    await ready(view)
    const words = "x".repeat(40_000)
    fireEvent.input(field(view), { target: { value: words } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    upload.reject(new Error("The file upload was refused."))
    await view.findByText(/The file upload was refused\./)
    expect(spoken.prompts).toHaveLength(0)
    expect(field(view).value).toBe(words)
  })

  test("a failed queued message can be deleted without touching transcript history", async () => {
    const { view, spoken } = mount({ status: "running", items: [user("earlier message")] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "queued message" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toHaveLength(1))
    act(() => { pushLine("s1", { kind: "hello", epoch: 2 }); pushSnapshot("s1", { epoch: 2, revision: 1, status: "idle", items: [user("earlier message")] }) })
    fireEvent.click(await view.findByRole("button", { name: "Delete" }))
    expect(view.queryByText("queued message")).toBeNull()
    expect(view.getByText("earlier message")).toBeDefined()
  })

  test("Delete removes a failed message while preserving the next draft and composer focus", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "failed message" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    fireEvent.input(field(view), { target: { value: "keep my next draft" } })
    act(() => { pushLine("s1", { kind: "hello", epoch: 2 }); pushSnapshot("s1", { epoch: 2, revision: 1, status: "idle", messages: [] }) })
    const remove = await view.findByRole("button", { name: "Delete" })
    fireEvent.click(remove)
    expect(view.queryByText("failed message")).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(field(view).value).toBe("keep my next draft")
    expect(document.activeElement).toBe(field(view))
  })

  test("an oversized message is attached first, then sent carrying the attachment", async () => {
    const words = "Detailed message 🪴\n".repeat(2000)
    const uploads: { machine: string; input: Parameters<TendMachineFilesPort["upload"]>[1] }[] = []
    const attached = { type: "file" as const, machine: "dev-brian", id: "long-message", name: "message.txt", mimeType: "text/plain", sizeBytes: new TextEncoder().encode(words).byteLength }
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: { upload: async (machine, input) => { uploads.push({ machine, input }); return attached }, discard: async () => {} } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: words } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(spoken.prompts).toHaveLength(1))
    expect(uploads).toHaveLength(1)
    expect(uploads[0]!.machine).toBe("dev-brian")
    expect(uploads[0]!.input.name).toMatch(/^message-.+\.txt$/)
    expect(uploads[0]!.input.mimeType.startsWith("text/plain")).toBe(true)
    expect(await uploads[0]!.input.content.text()).toBe(words.trim())
    expect(spoken.prompts[0]).toMatchObject({ attachments: [attached] })
    const prompt = spoken.prompts[0] as Parameters<TendChatPort["prompt"]>[1]
    expect(prompt.message).toContain(uploads[0]!.input.name)
    expect(prompt.recall).not.toBe(words.trim())
  })

  test("a transiently failed send stays calm and lands on the transcript's echo, while a newer draft stays editable", async () => {
    const delivery = Promise.withResolvers<void>()
    let sends = 0
    const { view } = mount({ status: "idle", items: [] }, {
      chat: { prompt: async () => { sends += 1; await delivery.promise; return { turn: "started" } } },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "first message" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(document.activeElement).toBe(field(view))
    fireEvent.input(field(view), { target: { value: "my next thought" } })
    delivery.reject(new TransientFailure('The machine "dev-brian" is unreachable.'))
    await waitFor(() => expect(view.getByRole("status", { name: "Sending" })).toBeDefined())
    expect(view.queryByText('The machine "dev-brian" is unreachable.')).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(field(view).value).toBe("my next thought")
    act(() => pushProgress("s1", 2, { kind: "item", item: user("first message") }))
    await waitFor(() => expect(view.queryByRole("status", { name: "Sending" })).toBeNull())
    expect(view.getAllByText("first message")).toHaveLength(1)
    expect(sends).toBe(1)
    expect(field(view).value).toBe("my next thought")
  })

  test("a send the daemon took but a restart may have lost stands as Not delivered; Retry sends the same words under the same id", async () => {
    const inputs: Parameters<TendChatPort["prompt"]>[1][] = []
    const { view } = mount({ status: "idle", messages: [] }, {
      chat: { prompt: async (_id, input) => { inputs.push(input); return { turn: "started" } } },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "first message" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(inputs).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "my next thought" } })
    act(() => { pushLine("s1", { kind: "hello", epoch: 2 }); pushSnapshot("s1", { epoch: 2, revision: 1, status: "idle", messages: [] }) })
    await waitFor(() => expect(view.getByText("Not delivered")).toBeDefined())
    expect(view.getByText("The session restarted before delivery was confirmed.")).toBeDefined()
    const retry = view.getByRole("button", { name: "Retry" })
    retry.focus()
    fireEvent.click(retry)
    await waitFor(() => expect(view.queryByText("Not delivered")).toBeNull())
    expect(inputs).toHaveLength(2)
    expect(inputs[1]).toMatchObject({ message: "first message", invocationId: inputs[0]!.invocationId })
    expect(view.getAllByText("first message")).toHaveLength(1)
    expect(field(view).value).toBe("my next thought")
    expect(document.activeElement).toBe(field(view))
  })

  test("an authored Worker prompt route receives the composer's words and retry identity while newer draft stays put", async () => {
    const routed: Parameters<TendChatPort["prompt"]>[1][] = []
    const { view } = mount({ status: "idle", messages: [] }, {
      onPrompt: async (input) => { routed.push(input) },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "first Worker reply" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(routed).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "keep this draft" } })
    act(() => { pushLine("s1", { kind: "hello", epoch: 2 }); pushSnapshot("s1", { epoch: 2, revision: 1, status: "idle", messages: [] }) })
    await waitFor(() => expect(view.getByText("Not delivered")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(routed).toHaveLength(2))
    expect(routed[0]).toMatchObject({ message: "first Worker reply", invocationId: expect.any(String) })
    expect(routed[1]).toMatchObject({ message: "first Worker reply", invocationId: routed[0]!.invocationId })
    expect(field(view).value).toBe("keep this draft")
  })

  test("Send clears and displays the words together; a delayed draft echo cannot refill the input", async () => {
    const delivery = Promise.withResolvers<void>()
    const saved = Promise.withResolvers<void>()
    const drafts: string[] = []
    const { view, advanceSettled } = mount({ status: "idle", items: [] }, {
      chat: { prompt: async () => { await delivery.promise; return { turn: "started" } }, draft: async (_id, text) => { drafts.push(text); await saved.promise } },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "Please check the tests" } })
    await advanceSettled(350)
    await waitFor(() => expect(drafts).toContain("Please check the tests"))
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(field(view).value).toBe("")
    expect(view.getByText("Please check the tests")).toBeDefined()
    expect(view.getByRole("status", { name: "Sending" })).toBeDefined()
    expect(view.queryByText("Sending…")).toBeNull()
    pushSnapshot("s1", { revision: 2, status: "idle", items: [], draft: "Please check the tests" })
    await turn()
    expect(field(view).value).toBe("")
    expect(view.getByText("Please check the tests")).toBeDefined()
    saved.resolve()
    delivery.resolve()
  })

  test("a late send error never puts confirmed words back into the composer", async () => {
    const delivery = Promise.withResolvers<void>()
    const { view } = mount({ status: "idle", items: [] }, { chat: { prompt: async () => { await delivery.promise; return { turn: "started" } } } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "already sent" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    pushSnapshot("s1", { revision: 2, status: "running", items: [user("already sent")] })
    await waitFor(() => expect(view.getByText("already sent")).toBeDefined())
    delivery.reject(new Error("response timed out"))
    await turn()
    expect(field(view).value).toBe("")
    expect(view.getAllByText("already sent")).toHaveLength(1)
    expect(view.queryByText("response timed out")).toBeNull()
  })

  test("a daemon draft from another device fills a clean composer", async () => {
    const { view } = mount({
      status: "idle",
      items: [],
      draft: "continued elsewhere",
    })

    await waitFor(() => expect(field(view).value).toBe("continued elsewhere"))
  })

  test("an unfinished draft survives leaving and reopening the conversation", async () => {
    const first = mount({ status: "idle", items: [] })
    await ready(first.view)
    fireEvent.input(field(first.view), { target: { value: "keep this thought" } })

    first.view.unmount()
    const reopened = render(
      <SessionSurface
        client={first.client}
        session={session("s1")}
        station={boardStation()}
        sessions={new Map([["s1", session("s1")]])}
      />,
    )

    await waitFor(() => expect(field(reopened).value).toBe("keep this thought"))
  })

  test("Enter sends; ⇧Enter does not; the placeholder is Message…", async () => {
    const { view, spoken } = mount({ status: "idle", items: [] })
    await ready(view)
    const box = field(view)
    expect(box.placeholder).toBe("Message…")
    fireEvent.input(box, { target: { value: "hello" } })
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true })
    expect(spoken.prompts).toEqual([])
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "hello", delivery: "steer", recall: "hello" }]))
    expect(box.value).toBe("")
  })

  test("/model and /effort stay beside the chips (ledger 60): they open the model menu and the thinking popover, never a prompt", async () => {
    const { view, spoken } = mount({ status: "idle", items: [] })
    await ready(view)
    const box = field(view)
    fireEvent.input(box, { target: { value: "/model" } })
    expect(view.getByRole("option", { name: /^\/model/ })).toBeDefined()
    fireEvent.keyDown(box, { key: "Enter" })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("menu", { name: "Model" })).toBeDefined())
    fireEvent.keyDown(box, { key: "Escape" })
    fireEvent.input(box, { target: { value: "/effort" } })
    fireEvent.keyDown(box, { key: "Enter" })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("dialog", { name: "Thinking" })).toBeDefined())
    expect(spoken.prompts).toEqual([])
  })

  test("@ completes another session's callsign from the board: the list narrows as you type, Enter puts @callsign in the draft, Esc closes it", async () => {
    const otter = { ...session("w-otter"), callsign: "amber-otter", identityRevision: 0, displayName: "Fix the registry" }
    const heron = { ...session("w-heron"), callsign: "quiet-heron", identityRevision: 0, displayName: "Docs pass" }
    const { view, spoken } = mount({ status: "idle", items: [] }, { also: [otter, heron] })
    await ready(view)
    const box = field(view)
    fireEvent.input(box, { target: { value: "tell @" } })
    const picker = view.getByRole("listbox", { name: "Sessions" })
    expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["@amber-otterFix the registry", "@quiet-heronDocs pass"])
    fireEvent.input(box, { target: { value: "tell @qu", selectionStart: 8, selectionEnd: 8 } })
    expect(within(view.getByRole("listbox", { name: "Sessions" })).getAllByRole("option").map((option) => option.textContent)).toEqual(["@quiet-heronDocs pass"])
    fireEvent.keyDown(box, { key: "Enter" })
    expect(box.value).toBe("tell @quiet-heron ")
    expect(view.queryByRole("listbox", { name: "Sessions" })).toBeNull()
    expect(spoken.prompts).toEqual([])
    fireEvent.input(box, { target: { value: "tell @quiet-heron and @", selectionStart: 23, selectionEnd: 23 } })
    expect(view.getByRole("listbox", { name: "Sessions" })).toBeDefined()
    fireEvent.keyDown(box, { key: "Escape" })
    expect(view.queryByRole("listbox", { name: "Sessions" })).toBeNull()
  })

  test("the command picker prints which guidance the process registered — honestly none here, never the default", async () => {
    const { view } = mount({ status: "idle", items: [] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "/" } })
    const picker = view.getByRole("listbox", { name: "Commands" })
    await waitFor(() => expect(within(picker).getByTestId("guidance-fact").textContent).toContain("No skill guidance is registered"))
    expect(within(picker).queryByRole("option", { name: /guidance/ })).toBeNull()
  })

  test("Tab queues the draft as a follow-up only while a run is live; idle it does nothing", async () => {
    const live = mount({ status: "running", items: [user("go")] })
    await waitFor(() => expect(live.view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.input(field(live.view), { target: { value: "later" } })
    fireEvent.keyDown(field(live.view), { key: "Tab" })
    await waitFor(() => expect(live.spoken.prompts).toEqual([{ message: "later", delivery: "queue", recall: "later" }]))
    await waitFor(() => expect(live.view.getByText("Queued…")).toBeDefined())
    cleanup()

    const idle = mount({ status: "idle", items: [] })
    await ready(idle.view)
    fireEvent.input(field(idle.view), { target: { value: "now" } })
    fireEvent.keyDown(field(idle.view), { key: "Tab" })
    expect(idle.spoken.prompts).toEqual([])
    expect(field(idle.view).value).toBe("now")
  })

  test("a queued message offers Steer now; pressing it asks the daemon to steer that message", async () => {
    const asked: string[] = []
    const { view } = mount({ status: "running", items: [user("go")], queue: [{ delivery: "queue", message: "later" }, { delivery: "queue", message: "after that" }] }, {
      chat: { steer: async (_id, message) => { asked.push(message) } },
    })
    const steers = await waitFor(() => {
      const found = view.getAllByRole("button", { name: "Steer now" })
      expect(found).toHaveLength(2)
      return found
    })
    fireEvent.click(steers[0]!)
    await waitFor(() => expect(asked).toEqual(["later"]))
  })

  describe("mail between sessions is Tend's, never the person's turn", () => {
    const shown = (view: ReturnType<typeof render>, selector: string) => waitFor(() => {
      const found = view.container.querySelector(selector)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    const BRIEF = "Rebase onto main.\n\nThen run every gate and report back."
    const framed = `[tend mail] Coordination messages.\n\nfrom session called-s2 · via workers/reply · tags workers/brief · message 2\n${BRIEF}`
    const mail = { letters: [{ from: { kind: "session" as const, name: "called-s2" }, mail: { via: "workers/reply", tags: ["workers/brief"], revision: 2 }, content: { kind: "words" as const, body: BRIEF } }] }
    const lead = { ...session("s2"), displayName: "Lead Worker" }

    test("a delivered message is one folded row on the agent's side: who sent it and its first line, no bubble, no edit", async () => {
      const { view } = mount({ status: "idle", items: [{ item: user("go"), cursor: "c1" }, { item: user(framed), cursor: "c2", said: mail }, say("On it.")] }, { also: [lead], onOpenSession: () => {} })
      const row = await shown(view, '[data-turn="said"]')
      expect(row.querySelector('[data-folded-gist]')!.textContent).toBe("Rebase onto main.")
      expect(row.querySelector('[data-session-ref="s2"]')!.textContent).toBe("Lead Worker")
      expect(row.textContent).not.toContain("Then run every gate")
      expect(view.container.textContent).not.toContain("[tend mail]")
      expect(view.getAllByRole("button", { name: "Edit message" })).toHaveLength(1)
    })

    test("opening the row shows the whole message and how it came; closing folds it again", async () => {
      const { view } = mount({ status: "idle", items: [{ item: user(framed), cursor: "c2", said: mail }] }, { also: [lead], onOpenSession: () => {} })
      const row = await shown(view, '[data-turn="said"]')
      const toggle = row.querySelector('[aria-expanded]') as HTMLElement
      fireEvent.click(toggle)
      expect(row.querySelector("[data-folded-body]")!.textContent).toContain("Then run every gate and report back.")
      expect(row.querySelector("[data-said-provenance]")!.textContent).toBe("via workers/reply · workers/brief · message 2")
      fireEvent.click(toggle)
      expect(row.querySelector("[data-folded-body]")).toBeNull()
    })

    test("a transcript aimed at a message brings that letter into view, open, and spends the aim", async () => {
      const scrolled: string[] = []
      const scrollIntoView = HTMLElement.prototype.scrollIntoView
      HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { scrolled.push(this.dataset.mailRevision ?? "") }
      try {
        const earlier = { letters: [{ ...mail.letters[0]!, mail: { ...mail.letters[0]!.mail, revision: 1 }, content: { kind: "words" as const, body: "Earlier words." } }] }
        const aims = mailAims()
        aims.aimAt("s1", 2)
        const { view } = mount({ status: "idle", items: [{ item: user("[tend mail] earlier"), cursor: "c1", said: earlier }, { item: user(framed), cursor: "c2", said: mail }, say("On it.")] }, { also: [lead], onOpenSession: () => {}, aims })
        const row = await shown(view, '[data-mail-revision="2"]')
        await waitFor(() => expect(scrolled).toEqual(["2"]))
        expect(row.querySelector("[data-folded-body]")!.textContent).toContain("Then run every gate and report back.")
        expect(view.container.querySelector('[data-mail-revision="1"] [data-folded-body]')).toBeNull()
        expect(aims.aimOf("s1")).toBeNull()
      } finally {
        HTMLElement.prototype.scrollIntoView = scrollIntoView
      }
    })

    test("an aim at a letter the transcript never shows is spent once there is nothing earlier, and nothing opens", async () => {
      const aims = mailAims()
      aims.aimAt("s1", 9)
      const { view } = mount({ status: "idle", items: [{ item: user(framed), cursor: "c2", said: mail }] }, { also: [lead], onOpenSession: () => {}, aims })
      await shown(view, '[data-mail-revision="2"]')
      await waitFor(() => expect(aims.aimOf("s1")).toBeNull())
      expect(view.container.querySelector("[data-folded-body]")).toBeNull()
    })

    test("the sender opens its own session and leaves the row folded", async () => {
      const opened: string[] = []
      const { view } = mount({ status: "idle", items: [{ item: user(framed), cursor: "c2", said: mail }] }, { also: [lead], onOpenSession: (id) => { opened.push(id) } })
      const chip = await shown(view, '[data-turn="said"] [data-session-ref="s2"]')
      fireEvent.click(chip)
      expect(opened).toEqual(["s2"])
      expect(view.container.querySelector("[data-folded-body]")).toBeNull()
    })

    test("a station's mail sent on a press reads as the station on that press, its presser as a party, and its provenance does not say the press again", async () => {
      const squash = "Squash #3902: rebase it onto origin/main."
      const pressed = (by: { kind: "user" } | { kind: "session"; name: string }) => ({ letters: [{
        from: { kind: "press" as const, stationId: "prs", title: "Pull Requests", action: "Squash", by },
        mail: { via: null, tags: ["prs/brief"], revision: 3 },
        content: { kind: "words" as const, body: squash },
      }] })
      const yours = mount({ status: "idle", items: [{ item: user(squash), cursor: "c1", said: pressed({ kind: "user" }) }] }, { also: [lead], onOpenSession: () => {} })
      const row = await shown(yours.view, '[data-turn="said"]')
      expect(row.querySelector("[data-said-party]")!.textContent).toBe("Pull Requests · Squash by you")
      fireEvent.click(row.querySelector('[aria-expanded]') as HTMLElement)
      expect(row.querySelector("[data-said-provenance]")!.textContent).toBe("prs/brief · message 3")
      yours.view.unmount()

      const opened: string[] = []
      const theirs = mount({ status: "idle", items: [{ item: user(squash), cursor: "c1", said: pressed({ kind: "session", name: "called-s2" }) }] }, { also: [lead], onOpenSession: (id) => { opened.push(id) } })
      const agentRow = await shown(theirs.view, '[data-turn="said"]')
      expect(agentRow.querySelector("[data-said-party]")!.textContent).toBe("Pull Requests · Squash by Lead Worker")
      fireEvent.click(agentRow.querySelector('[data-said-party] [data-session-ref="s2"]') as HTMLElement)
      expect(opened).toEqual(["s2"])
    })

    test("mail waiting for the turn to end reads waiting and offers Steer now, which steers its whole text", async () => {
      const asked: string[] = []
      const { view } = mount({ status: "running", items: [user("go")], queue: [{ delivery: "queue", message: framed, said: mail }] }, { also: [lead], onOpenSession: () => {}, chat: { steer: async (_id, message) => { asked.push(message) } } })
      const row = await shown(view, '[data-turn="said"]')
      expect(row.textContent).toContain("waiting")
      expect(view.queryByText("Queued…")).toBeNull()
      fireEvent.click(view.getByRole("button", { name: "Steer now" }))
      await waitFor(() => expect(asked).toEqual([framed]))
    })

    test("mail already steered into the program's own queue offers no Steer now", async () => {
      const { view } = mount({ status: "running", items: [user("go")], queue: [{ delivery: "steer", message: framed, said: mail }] }, { also: [lead], onOpenSession: () => {} })
      await shown(view, '[data-turn="said"]')
      expect(view.queryByRole("button", { name: "Steer now" })).toBeNull()
    })

    test("the renderer reads no framing of its own: words that only look like mail are the person's turn", async () => {
      const { view } = mount({ status: "idle", items: [{ item: user(framed), cursor: "c2" }] }, { also: [lead], onOpenSession: () => {} })
      await waitFor(() => expect(view.getByRole("button", { name: "Edit message" })).toBeDefined())
      expect(view.container.querySelector('[data-turn="said"]')).toBeNull()
    })

    test("a prompt a station spoke is one folded row from that station, named by its title: no bubble, no edit, no fork", async () => {
      const brief = "Fix PR #12 at head 4f3a.\nUse the pr-fix-agent skill."
      const said = { letters: [{ from: { kind: "station" as const, stationId: "prs", title: "Pull Requests" }, mail: null, content: { kind: "words" as const, body: brief } }] }
      const { view } = mount({ status: "idle", items: [{ item: user(brief), cursor: "c1", said }, say("On it.")] })
      const row = await shown(view, '[data-turn="said"]')
      expect(row.textContent).toContain("Message from")
      expect(row.textContent).toContain("Pull Requests")
      expect(row.textContent).not.toContain("prs")
      expect(row.querySelector('[data-folded-gist]')!.textContent).toBe("Fix PR #12 at head 4f3a.")
      expect(view.queryByRole("button", { name: "Edit message" })).toBeNull()
      expect(view.container.querySelector('[data-turn="user"]')).toBeNull()
    })

    describe("board comments the person sent, as the daemon writes and reads them", () => {
      const board: BoardRecord = { name: "Roles page", revision: 9, shapes: [{ id: "doc", kind: "html", x: 0, y: 0, w: 10, h: 10, html: "" }] }
      const comments: BoardComment[] = [
        { id: "bc-1", target: { shape: "doc", element: { selector: "#save", text: "Save" }, at: { x: 1, y: 1 } }, author: "user", body: "Make this the primary action.", state: "sent", revision: 7, createdAt: "2026-10-14T00:00:00.000Z" },
        { id: "bc-2", target: { shape: "doc", at: { x: 2, y: 2 } }, author: "user", body: "Too much padding.", state: "sent", revision: 8, createdAt: "2026-10-14T00:00:00.000Z" },
      ]
      const delivered = (body: string) => {
        const text = mailDeliveryText([{ header: { from: { kind: "user" }, via: null, tags: [], revision: 5 }, body }])
        return { item: user(text), cursor: "c1", said: readMail(text, { station: (stationId) => stationId, action: (_stationId, action) => action })! }
      }

      test("a batch folds to the board and how many, never a message from the person; opened, each shows where it points and its words", async () => {
        const { view } = mount({ status: "idle", items: [delivered(commentBatchMessage({ owner: { session: "s1" }, boardId: "review", board, comments }))] })
        const row = await shown(view, '[data-turn="said"]')
        expect(row.textContent).toContain("2 comments on")
        expect(row.textContent).toContain("Roles page")
        expect(row.textContent).not.toContain("Message from")
        expect(row.querySelector('[data-folded-gist]')!.textContent).toBe("Make this the primary action.")
        fireEvent.click(within(row).getByText("Roles page"))
        expect([...row.querySelectorAll("[data-comment-place]")].map(place => place.textContent)).toEqual(["Save", "doc"])
        expect(row.querySelector("[data-folded-body]")!.textContent).toContain("Too much padding.")
        expect(view.container.textContent).not.toContain("[tend")
      })

      test("a reply under a comment folds to the board it is on, never a message from the person", async () => {
        const { view } = mount({ status: "idle", items: [delivered(commentReplyMessage({ owner: { session: "s1" }, boardId: "review", board, comment: comments[0]!, body: "Keep it green." }))] })
        const row = await shown(view, '[data-turn="said"]')
        expect(row.textContent).toContain("Reply on")
        expect(row.textContent).not.toContain("Message from")
        expect(row.querySelector('[data-folded-gist]')!.textContent).toBe("Keep it green.")
        expect(view.container.textContent).not.toContain("[tend")
      })
    })

    test("a message this session sent reads as one row to the session it went to", async () => {
      const { view } = mount({ status: "idle", items: [callItem("t1", "mcp__tend__sessions_send", { id: "called-s2", body: "Merged.\nMore detail.", delivery: "queue" }), resultItem("t1", "mcp__tend__sessions_send", "{\"delivery\":\"queue\"}")] }, { also: [lead], onOpenSession: () => {} })
      const gist = await shown(view, "[data-folded-gist]")
      expect(gist.textContent).toBe("Merged.")
      expect(gist.parentElement!.textContent).toContain("Message to")
      expect(gist.parentElement!.querySelector('[data-session-ref="s2"]')).not.toBeNull()
    })
  })

  test("a program that cannot steer offers no Steer on its queued messages", async () => {
    const { view } = mount({ status: "running", items: [user("go")], deliveries: [], queue: [{ delivery: "queue", message: "later" }] })
    await waitFor(() => expect(view.getByText("Queued…")).toBeDefined())
    expect(view.queryByRole("button", { name: "Steer with this message" })).toBeNull()
  })

  test("stopping with queued messages and an empty draft takes them all back into the composer, files and all, in one recall", async () => {
    const picture = { type: "file" as const, machine: "local", id: "queued-picture", name: "shot.png", mimeType: "image/png", sizeBytes: 4 }
    const order: string[] = []
    const { view } = mount({ status: "running", items: [user("go")], queue: [
      { delivery: "steer", message: "look here" }, { delivery: "queue", message: "first spoken" }, { delivery: "queue", message: "second" },
    ] }, { chat: {
      recall: async () => {
        order.push("recall")
        return { stopping: true, withdrawn: [
          { message: "look here", recall: null, attachments: [] },
          { message: "first spoken", recall: "first typed", attachments: [] },
          { message: "second", recall: null, attachments: [picture] },
        ] }
      },
      withdraw: async () => { order.push("withdraw"); return { withdrawn: [] } },
      abort: async () => { order.push("abort") },
    } })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(field(view).value).toBe("look here\n\nfirst typed\n\nsecond"))
    expect(order).toEqual(["recall"])
    await view.findByText(/shot\.png/)
    expect(view.queryByText(/run next/)).toBeNull()
  })

  test("stopping returns the person's own queued words while an agent's queued mail stays in the queue", async () => {
    let recalls = 0
    const { view } = mount({ status: "running", items: [user("go")], queue: [{ delivery: "queue", message: "mine" }, { delivery: "queue", message: "from an agent" }] }, {
      chat: { recall: async () => { recalls += 1; return { stopping: true, withdrawn: [{ message: "mine", recall: "mine", attachments: [] }] } } },
    })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(recalls).toBe(1))
    await waitFor(() => expect(field(view).value).toBe("mine"))
    act(() => pushSnapshot("s1", { revision: 9, status: "idle", items: [user("go")], queue: [{ delivery: "queue", message: "from an agent" }] }))
    await waitFor(() => expect(view.getByText("from an agent")).toBeDefined())
    expect(field(view).value).toBe("mine")
  })

  test("stopping after the answer began only stops, and the conversation keeps the message", async () => {
    const { view, spoken } = mount({ status: "running", items: [user("go"), say("Working on it")], draft: "" })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(spoken.aborts).toBe(1))
    expect(field(view).value).toBe("")
    expect(view.getByText("go")).toBeDefined()
    expect(view.queryByRole("button", { name: "Restore" })).toBeNull()
  })

  test("a resting session with words on their way shows Stop, not Send", async () => {
    const { view } = mount({ status: "idle", items: [] }, { alive: false, chat: { prompt: () => new Promise(() => {}) } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "sent too early" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
  })

  test("Stop on a message not yet delivered takes its entry out of the conversation and fills the empty draft with its words and files", async () => {
    const picture = { type: "file" as const, machine: "local", id: "early-picture", name: "early.png", mimeType: "image/png", sizeBytes: 4 }
    const { view } = mount({ status: "idle", items: [] }, { alive: false, chat: {
      prompt: () => new Promise(() => {}),
      recall: async () => ({ stopping: true, withdrawn: [{ message: "sent too early", recall: "sent too early", attachments: [picture] }] }),
    } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "sent too early" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(view.getByText("sent too early")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(field(view).value).toBe("sent too early"))
    expect(view.queryAllByText("sent too early").filter(shown => shown.tagName !== "TEXTAREA")).toEqual([])
    await view.findByText(/early\.png/)
    await waitFor(() => expect(view.getByRole("button", { name: "Send" })).toBeDefined())
  })

  test("Stop with words already in the draft keeps the draft and offers the taken-back message as one-press Restore", async () => {
    const { view } = mount({ status: "running", items: [user("the early one")], draft: "a newer thought" }, { chat: {
      recall: async () => ({ stopping: true, withdrawn: [{ message: "the early one", recall: "the early one", attachments: [] }] }),
    } })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    const restore = await view.findByRole("button", { name: "Restore" })
    expect(field(view).value).toBe("a newer thought")
    fireEvent.click(restore)
    await waitFor(() => expect(field(view).value).toBe("the early one\n\na newer thought"))
    expect(view.queryByRole("button", { name: "Restore" })).toBeNull()
  })

  test("Esc aborts a live run from the composer; the stop mark stands in for send", async () => {
    const { view, spoken } = mount({ status: "running", items: [] })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.keyDown(field(view), { key: "Escape" })
    await waitFor(() => expect(spoken.aborts).toBe(1))
  })

  test("↑ / ↓ walk the sent words the daemon keeps from the draft's very start / end, and past the newest the draft comes back", async () => {
    const { view } = mount({ status: "idle", items: [], sent: ["first", "second"] })
    await ready(view)
    const caretAt = (at: "start" | "end") => {
      const at_ = at === "start" ? 0 : field(view).value.length
      field(view).setSelectionRange(at_, at_)
    }
    fireEvent.input(field(view), { target: { value: "half typed" } })
    caretAt("end")
    fireEvent.keyDown(field(view), { key: "ArrowUp" })
    expect(field(view).value).toBe("half typed")
    caretAt("start")
    fireEvent.keyDown(field(view), { key: "ArrowUp" })
    await waitFor(() => expect(field(view).value).toBe("second"))
    expect(field(view).selectionStart).toBe(0)
    fireEvent.keyDown(field(view), { key: "ArrowUp" })
    await waitFor(() => expect(field(view).value).toBe("first"))
    caretAt("end")
    fireEvent.keyDown(field(view), { key: "ArrowDown" })
    await waitFor(() => expect(field(view).value).toBe("second"))
    expect(field(view).selectionStart).toBe("second".length)
    fireEvent.keyDown(field(view), { key: "ArrowDown" })
    await waitFor(() => expect(field(view).value).toBe("half typed"))
  })

  test("a send hands the daemon the words as typed, apart from what Tend attached", async () => {
    const { view, spoken } = mount({ status: "idle", items: [] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "look at this" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toHaveLength(1))
    expect(spoken.prompts[0]).toMatchObject({ recall: "look at this" })
  })
})

describe("an ask as option cards", () => {
  const ask = {
    status: "idle",
    items: [say("Pick one.")],
    pendingRequests: [{ requestId: "r1", kind: "select", ...opts(["Emit only — ~1 day", "Emit + deliver — ~3 days"]), lean: "Emit only — ~1 day" }],
  }

  test("the card is the answer; the chosen card keeps its ring and the other fades; the placeholder says so", async () => {
    const { view, spoken } = mount(ask)
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    expect(field(view).placeholder).toBe("Answer, or steer…")
    expect(view.getByText("lean")).toBeDefined()
    fireEvent.click(view.getAllByRole("radio")[1]!)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", answer: { kind: "choice", value: "Emit + deliver — ~3 days" } }]))
    await waitFor(() => expect(view.getAllByRole("radio")[1]!.getAttribute("aria-checked")).toBe("true"))
    expect(view.getAllByRole("radio")[0]!.className).toContain("opacity-60")
    expect(field(view).placeholder).toBe("Message…")
  })

  test("a refused answer leaves the ask open and toasts", async () => {
    const { view, spoken } = mount({ ...ask, pendingRequests: [{ requestId: "r2", kind: "select", ...opts(["refuse me", "other"]) }] })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("the daemon said no"))
    expect(spoken.responses).toEqual([])
    expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("false")
  })

  test("the ask says Sending… with its controls disabled, and speaks once, until the daemon acknowledges", async () => {
    const ack = Promise.withResolvers<void>()
    const responses: unknown[] = []
    const { view } = mount(ask, {
      chat: { respond: async (_id, requestId, answer) => { responses.push({ requestId, answer }); await ack.promise } },
    })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(view.getByText("Sending…")).toBeDefined())
    expect(view.getByRole("radiogroup").getAttribute("aria-busy")).toBe("true")
    fireEvent.click(view.getAllByRole("radio")[1]!)
    fireEvent.keyDown(view.getByRole("radiogroup"), { key: "ArrowDown" })
    expect(responses).toHaveLength(1)
    ack.resolve()
    await waitFor(() => expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("true"))
    expect(view.queryByText("Sending…")).toBeNull()
  })

  test("a refused answer keeps the ask and its controls, and a retry can answer", async () => {
    let attempts = 0
    const { view } = mount(ask, {
      chat: { respond: async () => { attempts += 1; if (attempts === 1) throw new Error("the daemon said no") } },
    })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("the daemon said no"))
    expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("false")
    expect(view.queryByText("Sending…")).toBeNull()
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(attempts).toBe(2))
    await waitFor(() => expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("true"))
  })

  test("↓ walks the cards and a letter jumps; ↵ answers the focused card", async () => {
    const { view, spoken } = mount(ask)
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    const group = view.getByRole("radiogroup")
    fireEvent.keyDown(group, { key: "ArrowDown" })
    fireEvent.keyDown(group, { key: "ArrowDown" })
    await waitFor(() => expect(document.activeElement).toBe(view.getAllByRole("radio")[1]))
    fireEvent.keyDown(group, { key: "a" })
    await waitFor(() => expect(document.activeElement).toBe(view.getAllByRole("radio")[0]))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" })
    fireEvent.click(document.activeElement as HTMLElement)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", answer: { kind: "choice", value: "Emit only — ~1 day" } }]))
  })
})

describe("words typed while a questions ask is open", () => {
  const two = {
    requestId: "g1",
    kind: "questions" as const,
    questions: [
      { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard" }] },
      { id: "why", kind: "text" as const, title: "Why?" },
    ],
  }
  const lone = { requestId: "g2", kind: "questions" as const, questions: [{ id: "why", kind: "text" as const, title: "Why?" }] }

  test("Send cancels an ask that takes no words, then steers the message", async () => {
    const { view, spoken } = mount({ status: "running", items: [say("Ask both.")], pendingRequests: [two] })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.input(field(view), { target: { value: "never mind, do this instead" } })
    expect(view.getByRole("button", { name: "Stop" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "never mind, do this instead", delivery: "steer", recall: "never mind, do this instead" }]))
    expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "cancelled" } }])
  })

  test("Send answers a one-question text ask instead of cancelling it", async () => {
    const { view, spoken } = mount({ status: "running", items: [say("Ask.")], pendingRequests: [lone] })
    await waitFor(() => expect(view.getByRole("group", { name: "Why?" })).toBeDefined())
    fireEvent.input(field(view), { target: { value: "because" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g2", answer: { kind: "answers", answers: [{ questionId: "why", answer: { kind: "text", text: "because" } }] } }]))
    expect(spoken.prompts).toEqual([])
  })
})

describe("a questions ask answers each question separately", () => {
  const group = {
    requestId: "g1",
    kind: "questions" as const,
    questions: [
      { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard" }, { value: "shared", label: "Shared" }] },
      { id: "why", kind: "text" as const, title: "Why?", placeholder: "Because" },
    ],
  }
  const asking = { status: "idle", items: [say("Ask both.")], pendingRequests: [group] }

  test("one section per question, none selected by default, and Submit sends every association once", async () => {
    const { view, spoken } = mount(asking)
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    expect(view.getByRole("group", { name: "Which scope?" })).toBeDefined()
    expect(view.getByRole("group", { name: "Why?" })).toBeDefined()
    const submit = view.getByRole("button", { name: "Submit" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    expect((view.getByRole("radio", { name: "Dashboard" }) as HTMLInputElement).checked).toBe(false)
    expect((view.getByRole("radio", { name: "Shared" }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(view.getByRole("radio", { name: "Shared" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "because the ticket says so" } })
    await waitFor(() => expect((view.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because the ticket says so" } },
    ] } }]))
    expect(spoken.prompts).toEqual([])
  })

  test("Sending… disables every control and speaks once until the daemon acknowledges", async () => {
    const ack = Promise.withResolvers<void>()
    const responses: unknown[] = []
    const { view } = mount(asking, {
      chat: { respond: async (_id, requestId, answer) => { responses.push({ requestId, answer }); await ack.promise } },
    })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: "Dashboard" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "because" } })
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(view.getByText("Sending…")).toBeDefined())
    expect(view.getByRole("group", { name: "Answer 2 questions" }).getAttribute("aria-busy")).toBe("true")
    expect((view.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(true)
    expect((view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    expect(responses).toHaveLength(1)
    ack.resolve()
    await waitFor(() => expect(view.queryByText("Sending…")).toBeNull())
  })

  test("a refusal keeps every entry and toasts; a retry answers with them intact", async () => {
    let attempts = 0
    const { view, spoken } = mount(asking, {
      chat: { respond: async (_id, requestId, answer) => { attempts += 1; if (attempts === 1) throw new Error("the daemon said no"); spoken.responses.push({ requestId, answer }) } },
    })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: "Shared" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "kept" } })
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(view.getByText("the daemon said no")).toBeDefined())
    expect(spoken.responses).toEqual([])
    expect((view.getByRole("radio", { name: "Shared" }) as HTMLInputElement).checked).toBe(true)
    expect((view.getByRole("textbox", { name: "Why?" }) as HTMLInputElement).value).toBe("kept")
    await waitFor(() => expect((view.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(attempts).toBe(2))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "kept" } },
    ] } }]))
  })

  test("Cancel is its own answer — the whole group, never a leaf", async () => {
    const { view, spoken } = mount(asking)
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "cancelled" } }]))
  })

  test("a new epoch starts the group clean: nothing from the old child answers", async () => {
    const { view } = mount(asking)
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: "Shared" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "old epoch" } })
    act(() => pushSnapshot("s1", { epoch: 2, status: "idle", revision: 4, items: [], pendingRequests: [group] }))
    await waitFor(() => expect((view.getByRole("radio", { name: "Shared" }) as HTMLInputElement).checked).toBe(false))
    expect((view.getByRole("textbox", { name: "Why?" }) as HTMLInputElement).value).toBe("")
    expect((view.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("on the phone a group ask's rows and presses take the touch treatment: a 44px row, the kit's 36px press", async () => {
    const group = {
      requestId: "t1",
      kind: "questions" as const,
      questions: [
        { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard" }, { value: "shared", label: "Shared" }] },
        { id: "lanes", kind: "select" as const, title: "Which lanes?", multiple: true, options: [{ value: "a", label: "A" }] },
        { id: "code", kind: "secret" as const, title: "Paste the code", open: "https://accounts.example.test/auth" },
      ],
    }
    setScreenWidth(390)
    try {
      const { view } = mount({ status: "idle", items: [], pendingRequests: [group] })
      await waitFor(() => expect(view.getByRole("group", { name: "Answer 3 questions" })).toBeDefined())
      for (const name of ["Shared", "A"]) {
        const row = view.getByRole(name === "A" ? "checkbox" : "radio", { name }).closest("label")!
        expect(row.className).toContain("phone:min-h-11")
      }
      for (const name of ["Submit", "Cancel", "Open sign-in page"]) {
        const press = view.getByRole("button", { name })
        expect(press.className).toContain("phone:h-9")
        expect(press.className).toContain("phone:px-[14px]")
      }
    } finally {
      setScreenWidth(1440)
    }
  })

  test("a secret question stays masked and its words never print in a notice", async () => {
    const secret = {
      requestId: "g2",
      kind: "questions" as const,
      questions: [
        { id: "code", kind: "secret" as const, title: "Paste the code" },
      ],
    }
    const { view, spoken } = mount({ status: "idle", items: [], pendingRequests: [secret] })
    await waitFor(() => expect(view.getByRole("group", { name: "Paste the code" })).toBeDefined())
    const field = view.getByLabelText("Paste the code") as HTMLInputElement
    expect(field.type).toBe("password")
    fireEvent.input(field, { target: { value: "4/0AX-secret-code" } })
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g2", answer: { kind: "answers", answers: [
      { questionId: "code", answer: { kind: "text", text: "4/0AX-secret-code" } },
    ] } }]))
    expect(view.queryByText(/4\/0AX-secret-code/)).toBeNull()
  })

  test("two groups that reuse a question id keep independent radios: choosing in one never unchecks the other", async () => {
    const twin = (requestId: string) => ({
      requestId,
      kind: "questions" as const,
      questions: [
        { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard" }, { value: "shared", label: "Shared" }] },
        { id: "why", kind: "text" as const, title: "Why?" },
      ],
    })
    const { view } = mount({ status: "idle", items: [say("Ask both.")], pendingRequests: [twin("g1"), twin("g2")] })
    await waitFor(() => expect(view.getAllByRole("group", { name: "Answer 2 questions" })).toHaveLength(2))
    const shared = view.getAllByRole("radio", { name: "Shared" }) as HTMLInputElement[]
    const dashboard = view.getAllByRole("radio", { name: "Dashboard" }) as HTMLInputElement[]
    expect(shared).toHaveLength(2)
    fireEvent.click(shared[0]!)
    expect(shared[0]!.checked).toBe(true)
    expect(shared[1]!.checked).toBe(false)
    expect(dashboard[1]!.checked).toBe(false)
    fireEvent.click(shared[1]!)
    expect(shared[0]!.checked).toBe(true)
    expect(shared[1]!.checked).toBe(true)
  })

  test("a select that takes several also takes the person's own words: typing replaces the picks, picking replaces the words", async () => {
    const multi = { requestId: "m1", kind: "select" as const, title: "Lanes", multiple: true, allowFreeform: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] }
    const first = mount({ status: "idle", items: [], pendingRequests: [multi] })
    await waitFor(() => expect(first.view.getByRole("group", { name: "Answer" })).toBeDefined())
    const words = first.view.getByLabelText("Lanes — your own words") as HTMLInputElement
    fireEvent.click(first.view.getByRole("checkbox", { name: "A" }))
    fireEvent.input(words, { target: { value: "none of these" } })
    expect((first.view.getByRole("checkbox", { name: "A" }) as HTMLInputElement).checked).toBe(false)
    expect(words.value).toBe("none of these")
    fireEvent.click(first.view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(first.spoken.responses).toEqual([{ requestId: "m1", answer: { kind: "text", text: "none of these" } }]))

    const second = mount({ status: "idle", items: [], pendingRequests: [multi] })
    await waitFor(() => expect(second.view.getByRole("group", { name: "Answer" })).toBeDefined())
    const words2 = second.view.getByLabelText("Lanes — your own words") as HTMLInputElement
    fireEvent.input(words2, { target: { value: "draft words" } })
    fireEvent.click(second.view.getByRole("checkbox", { name: "A" }))
    expect(words2.value).toBe("")
    fireEvent.click(second.view.getByRole("checkbox", { name: "B" }))
    fireEvent.click(second.view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(second.spoken.responses).toEqual([{ requestId: "m1", answer: { kind: "choices", values: ["a", "b"] } }]))
  })

  test("a group secret's sign-in page opens only on its own press, and its field stays masked", async () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    try {
      const address = "https://accounts.example.test/o/oauth2/auth?client_id=x"
      const secret = { requestId: "g2", kind: "questions" as const, questions: [
        { id: "code", kind: "secret" as const, title: "Paste the code", open: address },
      ] }
      const { view, spoken } = mount({ status: "idle", items: [], pendingRequests: [secret] })
      await waitFor(() => expect(view.getByRole("group", { name: "Paste the code" })).toBeDefined())
      expect(opened).toEqual([])
      const field = view.getByLabelText("Paste the code") as HTMLInputElement
      expect(field.type).toBe("password")
      fireEvent.click(view.getByRole("button", { name: "Open sign-in page" }))
      expect(opened).toEqual([address])
      fireEvent.input(field, { target: { value: "4/0AX-group-secret" } })
      fireEvent.click(view.getByRole("button", { name: "Submit" }))
      await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g2", answer: { kind: "answers", answers: [
        { questionId: "code", answer: { kind: "text", text: "4/0AX-group-secret" } },
      ] } }]))
      expect(view.queryByText(/4\/0AX-group-secret/)).toBeNull()
    } finally {
      installExternalLinkPort()
    }
  })

  test("duplicate option labels keep their distinct exact values and their own descriptions beside them", async () => {
    const twins = { requestId: "t1", kind: "questions" as const, questions: [
      { id: "pick", kind: "select" as const, title: "Pick one", options: [
        { value: "first", label: "Same label", description: "the first" },
        { value: "second", label: "Same label", description: "the second" },
      ] },
    ] }
    const { view, spoken } = mount({ status: "idle", items: [], pendingRequests: [twins] })
    await waitFor(() => expect(view.getByRole("group", { name: "Pick one" })).toBeDefined())
    const same = view.getAllByRole("radio", { name: /Same label/ }) as HTMLInputElement[]
    expect(same.map((radio) => radio.value)).toEqual(["first", "second"])
    expect(view.getByText("the first")).toBeDefined()
    expect(view.getByText("the second")).toBeDefined()
    fireEvent.click(same[1]!)
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "t1", answer: { kind: "answers", answers: [
      { questionId: "pick", answer: { kind: "choice", value: "second" } },
    ] } }]))
  })

  test("a group's own top-level station prints before its questions, and a distinct leaf keeps its name", async () => {
    const contexted = {
      requestId: "g3",
      kind: "questions" as const,
      title: "Set the lanes",
      message: "Pick where the work lands.",
      questions: [
        { id: "region", kind: "select" as const, title: "Region", options: [{ value: "us", label: "US" }] },
      ],
    }
    const { view } = mount({ status: "idle", items: [], pendingRequests: [contexted] })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer" })).toBeDefined())
    const words = view.getByText("Set the lanes")
    expect(view.getByText("Pick where the work lands.")).toBeDefined()
    const region = view.getByRole("group", { name: "Region" })
    expect(words.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("a group's top-level title carried inside its message prints once", async () => {
    const contexted = {
      requestId: "g4",
      kind: "questions" as const,
      title: "Set the lanes",
      message: "Set the lanes\n\nPick where the work lands.",
      questions: [
        { id: "region", kind: "select" as const, title: "Region", options: [{ value: "us", label: "US" }] },
      ],
    }
    const { view } = mount({ status: "idle", items: [], pendingRequests: [contexted] })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer" })).toBeDefined())
    expect(view.getAllByText("Set the lanes")).toHaveLength(1)
    expect(view.getByText(/Pick where the work lands\./)).toBeDefined()
  })

  test("a projected single multiselect prints its station once, keeping the question as its own name", async () => {
    const multi = { requestId: "m2", kind: "select" as const, title: "Lanes", message: "Choose every lane.", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] }
    const { view } = mount({ status: "idle", items: [], pendingRequests: [multi] })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer" })).toBeDefined())
    expect(view.getAllByText("Lanes")).toHaveLength(1)
    expect(view.getAllByText("Choose every lane.")).toHaveLength(1)
    expect(view.getByRole("group", { name: "Lanes" })).toBeDefined()
  })

  test("an acknowledged grouped Submit cannot edit or speak again when a delayed pending snapshot replays it", async () => {
    const { view, spoken } = mount(asking)
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: "Shared" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "because" } })
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(view.queryByRole("group", { name: "Answer 2 questions" })).toBeNull())
    act(() => pushSnapshot("s1", { status: "idle", revision: 4, items: asking.items, pendingRequests: [group] }))
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    expect(view.queryByText("Sending…")).toBeNull()
    expect(view.getByRole("group", { name: "Answer 2 questions" }).getAttribute("aria-busy")).toBeNull()
    const submit = view.getByRole("button", { name: "Submit" }) as HTMLButtonElement
    const cancel = view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement
    expect(cancel.disabled).toBe(true)
    expect(submit.disabled).toBe(true)
    expect((view.getByRole("group", { name: "Which scope?" }) as HTMLFieldSetElement).disabled).toBe(true)
    fireEvent.click(view.getByRole("radio", { name: "Dashboard" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "late edit" } })
    expect((view.getByRole("radio", { name: "Dashboard" }) as HTMLInputElement).checked).toBe(false)
    expect((view.getByRole("textbox", { name: "Why?" }) as HTMLTextAreaElement).value).toBe("")
    fireEvent.click(submit)
    fireEvent.click(cancel)
    expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
    ] } }])
  })

  test("an acknowledged grouped Cancel cannot speak again when a delayed pending snapshot replays it", async () => {
    const { view, spoken } = mount(asking)
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: "Shared" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "kept" } })
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "cancelled" } }]))
    await waitFor(() => expect(view.queryByRole("group", { name: "Answer 2 questions" })).toBeNull())
    act(() => pushSnapshot("s1", { status: "idle", revision: 4, items: asking.items, pendingRequests: [group] }))
    await waitFor(() => expect(view.getByRole("group", { name: "Answer 2 questions" })).toBeDefined())
    expect(view.queryByText("Sending…")).toBeNull()
    expect(view.getByRole("group", { name: "Answer 2 questions" }).getAttribute("aria-busy")).toBeNull()
    const submit = view.getByRole("button", { name: "Submit" }) as HTMLButtonElement
    const cancel = view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement
    expect(cancel.disabled).toBe(true)
    expect(submit.disabled).toBe(true)
    expect((view.getByRole("group", { name: "Which scope?" }) as HTMLFieldSetElement).disabled).toBe(true)
    fireEvent.click(view.getByRole("radio", { name: "Dashboard" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "late edit" } })
    expect((view.getByRole("radio", { name: "Dashboard" }) as HTMLInputElement).checked).toBe(false)
    expect((view.getByRole("textbox", { name: "Why?" }) as HTMLTextAreaElement).value).toBe("")
    fireEvent.click(cancel)
    fireEvent.click(submit)
    expect(spoken.responses).toEqual([{ requestId: "g1", answer: { kind: "cancelled" } }])
  })

  test("an acknowledged single multiselect cannot edit or speak again when a delayed pending snapshot replays it", async () => {
    const multi = { requestId: "m2", kind: "select" as const, title: "Lanes", message: "Choose every lane.", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] }
    const items = [say("Pick lanes.")]
    const { view, spoken } = mount({ status: "idle", items, pendingRequests: [multi] })
    await waitFor(() => expect(view.getByRole("group", { name: "Answer" })).toBeDefined())
    fireEvent.click(view.getByRole("checkbox", { name: "A" }))
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "m2", answer: { kind: "choices", values: ["a"] } }]))
    await waitFor(() => expect(view.queryByRole("group", { name: "Answer" })).toBeNull())
    act(() => pushSnapshot("s1", { status: "idle", revision: 4, items, pendingRequests: [multi] }))
    await waitFor(() => expect(view.getByRole("group", { name: "Answer" })).toBeDefined())
    expect(view.queryByText("Sending…")).toBeNull()
    expect(view.getByRole("group", { name: "Answer" }).getAttribute("aria-busy")).toBeNull()
    const submit = view.getByRole("button", { name: "Submit" }) as HTMLButtonElement
    const cancel = view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement
    expect(cancel.disabled).toBe(true)
    expect(submit.disabled).toBe(true)
    fireEvent.click(view.getByRole("checkbox", { name: "A" }))
    fireEvent.click(view.getByRole("checkbox", { name: "B" }))
    expect((view.getByRole("checkbox", { name: "A" }) as HTMLInputElement).checked).toBe(false)
    expect((view.getByRole("checkbox", { name: "B" }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(submit)
    fireEvent.click(cancel)
    expect(spoken.responses).toEqual([{ requestId: "m2", answer: { kind: "choices", values: ["a"] } }])
  })

  test("an acknowledged group is inert where its drafts live: a late edit and a press cannot change or speak", () => {
    const answers: unknown[] = []
    const view = render(<Ask request={group} answered={null} onAnswer={async (_requestId, answer, letter) => { answers.push({ answer, letter }) }} />)
    expect(view.getByRole("group", { name: "Answer 2 questions" }).getAttribute("aria-busy")).toBeNull()
    const submit = view.getByRole("button", { name: "Submit" }) as HTMLButtonElement
    const cancel = view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    expect(cancel.disabled).toBe(true)
    fireEvent.click(view.getByRole("radio", { name: "Dashboard" }))
    fireEvent.input(view.getByRole("textbox", { name: "Why?" }), { target: { value: "late words" } })
    expect((view.getByRole("radio", { name: "Dashboard" }) as HTMLInputElement).checked).toBe(false)
    expect((view.getByRole("textbox", { name: "Why?" }) as HTMLTextAreaElement).value).toBe("")
    fireEvent.click(submit)
    fireEvent.click(cancel)
    expect(answers).toEqual([])
  })
})

test("Stop shows its intent immediately while the provider acknowledgement is held", async () => {
  const acknowledgement = Promise.withResolvers<void>()
  let aborts = 0
  const { view } = mount({ status: "running", items: [] }, { chat: { recall: async () => { aborts += 1; await acknowledgement.promise; return { stopping: true, withdrawn: [] } } } })
  await ready(view)
  const stop = view.getByRole("button", { name: "Stop" })
  fireEvent.click(stop)
  fireEvent.click(stop)
  expect(aborts).toBe(1)
  expect(view.getByText("Stopping…")).toBeDefined()
  expect(field(view).disabled).toBe(false)
  fireEvent.input(field(view), { target: { value: "typing while stopping" } })
  expect(field(view).value).toBe("typing while stopping")
  acknowledgement.resolve()
  await waitFor(() => expect(view.queryByText("Stopping…")).toBeNull())
})

test("Stopping… clears as soon as the stop is answered, and a turn still running after the grace reads Still stopping… until it ends", async () => {
  const { view, advanceSettled } = mount({ status: "running", items: [user("go")] }, { chat: { recall: async () => ({ stopping: true, withdrawn: [] }) } })
  await ready(view)
  fireEvent.click(view.getByRole("button", { name: "Stop" }))
  await waitFor(() => expect(view.queryByText("Stopping…")).toBeNull())
  expect(view.queryByText("Still stopping…")).toBeNull()
  await advanceSettled(STOP_GRACE_MS)
  expect(view.getByText("Still stopping…")).toBeDefined()
  act(() => pushSnapshot("s1", { revision: 9, status: "idle", items: [user("go")] }))
  await waitFor(() => expect(view.queryByText("Still stopping…")).toBeNull())
})

describe("the transcript", () => {
  test("a conversation that started over opens on its fresh conversation under a plain divider, the earlier one a press above", async () => {
    const restarted: ConversationItem = { role: "note", parts: [{ kind: "note", text: "Started over", note: "restart" }] }
    const { view } = mount({ status: "idle", items: [user("before the restart"), say("the old reply"), restarted, user("after the restart")] })
    await waitFor(() => expect(view.getByText("after the restart")).toBeDefined())
    expect(view.getByText("started over")).toBeDefined()
    expect(view.queryByText("before the restart")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: /show 2 earlier/ }))
    await waitFor(() => expect(view.getByText("before the restart")).toBeDefined())
    expect(view.getByText("the old reply")).toBeDefined()
  })

  test("a resting session keeps its transcript, its Revive press AND its composer; a send stands at once under one loader and goes as one prompt that wakes it", async () => {
    const delivery = Promise.withResolvers<void>()
    const { view, spoken } = mount({ status: "idle", items: [user("earlier words")] }, { alive: false, chat: { prompt: async (_id, { invocationId: _invocationId, ...input }) => { spoken.prompts.push(input); await delivery.promise; return { turn: "started" } } } })
    await waitFor(() => expect(view.getByRole("button", { name: /Revive/ })).toBeDefined())
    fireEvent.input(field(view), { target: { value: "one more thing" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(view.getByText("one more thing")).toBeDefined()
    expect(field(view).value).toBe("")
    expect(view.queryByRole("button", { name: /Revive/ })).toBeNull()
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "one more thing", delivery: "steer", recall: "one more thing" }]))
    expect(spoken.revives).toEqual([])
    delivery.resolve()
  })

  test("a bare Revive press wakes the session to continue its interrupted turn", async () => {
    const { view, spoken } = mount({ status: "idle", items: [user("earlier words")] }, { alive: false })
    const press = await waitFor(() => view.getByRole("button", { name: /Revive/ }))
    fireEvent.click(press)
    await waitFor(() => expect(spoken.revives).toEqual(["continue"]))
    expect(spoken.prompts).toEqual([])
  })

  test("a conversation the daemon released reads as idle: no Revive press, and the next words wake it", async () => {
    const { view, spoken } = mount({ status: "idle", items: [] }, { alive: false, released: true })
    await waitFor(() => expect(field(view)).toBeDefined())
    expect(view.queryByRole("button", { name: "Revive" })).toBeNull()
    fireEvent.input(field(view), { target: { value: "back to it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "back to it", delivery: "steer", recall: "back to it" }]))
    expect(spoken.revives).toEqual([])
  })

  test("a resting session never reads as an exit: its transcript port re-seeds the rows and a send goes once, as the prompt that wakes it", async () => {
    const { view, spoken, setAlive } = mount({ status: "idle", items: [] }, {
      aliveToggle: true,
      released: true,
      transcript: async () => ({
        held: false, epoch: 1, revision: 2, status: "exited", exit: null, program: KIMI,
        items: [{ item: user("A") }, { item: user("B") }, { item: user("C") }],
      }),
    })
    await waitFor(() => expect(field(view)).toBeDefined())
    act(() => pushSnapshot("s1", { revision: 2, status: "exited", exit: null, items: [] }))
    act(() => setAlive(false))
    await waitFor(() => expect(view.getByText("A")).toBeDefined())
    expect(view.getByText("C")).toBeDefined()
    expect(view.queryByText(/The agent exited/)).toBeNull()
    expect(view.queryByRole("button", { name: "Revive" })).toBeNull()
    fireEvent.input(field(view), { target: { value: "back to it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "back to it", delivery: "steer", recall: "back to it" }]))
    expect(spoken.revives).toEqual([])
  })

  test("a non-null exit on a session the board calls resting shows no exit banner", async () => {
    const { view } = mount({ status: "idle", items: [] }, { alive: false, released: true, transcript: () => new Promise(() => {}) })
    await waitFor(() => expect(field(view)).toBeDefined())
    act(() => pushSnapshot("s1", { revision: 2, status: "exited", exit: { code: null }, items: [] }))
    expect(view.queryByText(/The agent exited/)).toBeNull()
    expect(view.queryByRole("button", { name: "Revive" })).toBeNull()
  })

  test("a real exit while the session still reads alive shows the exit banner", async () => {
    const { view } = mount({ status: "idle", items: [] }, {})
    await waitFor(() => expect(field(view)).toBeDefined())
    act(() => pushSnapshot("s1", { revision: 2, status: "exited", exit: { code: 1, reason: "boom" }, items: [] }))
    await waitFor(() => expect(view.getByText(/The agent exited \(1\) boom/)).toBeDefined())
  })

  test("a wake that keeps failing stays calm under the loader while it retries under one id, and offers Retry only once delivery has durably failed", async () => {
    const inputs: Parameters<TendChatPort["prompt"]>[1][] = []
    const { view, advanceSettled } = mount({ status: "idle", items: [] }, { alive: false, chat: { prompt: async (_id, input) => { inputs.push(input); throw new TransientFailure("the machine is unreachable") } } })
    await waitFor(() => expect(view.getByRole("button", { name: /Revive/ })).toBeDefined())
    fireEvent.input(field(view), { target: { value: "one more thing" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(inputs).toHaveLength(1))
    expect(view.getByText("one more thing")).toBeDefined()
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(view.queryByText("the machine is unreachable")).toBeNull()
    await act(() => advanceSettled(UNREACHABLE_AFTER_MS + 30_000))
    await waitFor(() => expect(view.getByRole("button", { name: "Retry" })).toBeDefined())
    expect(view.getByText("the machine is unreachable")).toBeDefined()
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(0)
    expect(new Set(inputs.map(input => input.invocationId)).size).toBe(1)
    expect(inputs.length).toBeGreaterThan(1)
    expect(field(view).value).toBe("")
  })

  test("editing restores the message immediately, keeps typing usable, and sends one rewind despite repeated presses", async () => {
    const answer = Promise.withResolvers<void>()
    const changes: unknown[] = []
    const opened: string[] = []
    const { view, spoken } = mount({ status: "idle", items: [
      { item: user("before"), cursor: "p0" }, say("earlier reply"),
      { item: user("the original words"), cursor: "e1" }, say("later reply"),
    ] }, { onOpenSession: id => opened.push(id), chat: {
      configure: async (_id, change) => { changes.push(change); await answer.promise }, draft: async () => {},
    } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "my old draft" } })
    const edit = view.getAllByRole("button", { name: "Edit message" })[1]!
    fireEvent.click(edit)
    fireEvent.click(edit)
    expect(field(view).value).toBe("the original words")
    expect(view.queryByText("later reply")).toBeNull()
    expect(view.getByText("before")).toBeDefined()
    expect(changes).toEqual([{ setting: "fork", value: "e1" }])
    expect(spoken.forks).toEqual([])
    fireEvent.input(field(view), { target: { value: "edited while preparing" } })
    expect(field(view).value).toBe("edited while preparing")
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "the original words", items: [{ item: user("before"), cursor: "p0" }, say("earlier reply")] }))
    answer.resolve()
    await waitFor(() => expect(view.queryByText("Restoring earlier message…")).toBeNull())
    expect(field(view).value).toBe("edited while preparing")
    expect(opened).toEqual([])
  })

  test("a send while editing waits for the rewind and then reaches the same conversation", async () => {
    const answer = Promise.withResolvers<void>()
    const { view, spoken } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
      configure: async () => answer.promise, draft: async () => {},
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.input(field(view), { target: { value: "new version" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(spoken.prompts).toEqual([])
    expect(field(view).value).toBe("")
    expect(view.getByText("new version")).toBeDefined()
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    answer.resolve()
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "new version", delivery: "steer", recall: "new version" }]))
    expect(spoken.forks).toEqual([])
    expect(view.queryByText("future reply")).toBeNull()
  })

  for (const order of ["the edited history arrives before the edit is answered", "the edit is answered before the edited history arrives"] as const) {
    test(`an edit and a send in the same tick never show the history after the edit point, and the send stays in view throughout (${order})`, async () => {
      const answer = Promise.withResolvers<void>()
      const { view, spoken } = mount({ status: "idle", items: [{ item: user("before"), cursor: "p0" }, say("earlier reply"), { item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
        configure: async () => answer.promise, draft: async () => {},
      } })
      await ready(view)
      const seen: string[] = []
      const look = () => {
        seen.push(view.queryByText("future reply") === null ? "edited" : "ORIGINAL")
        seen.push(view.queryByText("new version") === null ? "LOST" : "sent")
      }
      fireEvent.click(view.getAllByRole("button", { name: "Edit message" })[1]!)
      fireEvent.input(field(view), { target: { value: "new version" } })
      fireEvent.click(view.getByRole("button", { name: "Send" }))
      look()
      const edited = { epoch: 2, revision: 1, status: "idle", draft: "original", items: [{ item: user("before"), cursor: "p0" }, say("earlier reply")] }
      const historyArrives = () => act(() => { pushLine("s1", { kind: "hello", epoch: 2 }); pushSnapshot("s1", edited) })
      if (order === "the edited history arrives before the edit is answered") historyArrives()
      look()
      answer.resolve()
      await turn(); look()
      if (order === "the edit is answered before the edited history arrives") { historyArrives(); look() }
      await waitFor(() => expect(spoken.prompts).toEqual([{ message: "new version", delivery: "steer", recall: "new version" }]))
      look()
      act(() => pushSnapshot("s1", { ...edited, revision: 3, status: "running", draft: "", items: [...edited.items, user("new version")] }))
      look()
      expect(seen.filter(mark => mark === "ORIGINAL" || mark === "LOST")).toEqual([])
      expect(view.getAllByText("new version")).toHaveLength(1)
      expect(spoken.forks).toEqual([])
    })
  }

  test("a message edit works without navigation and never creates a fork session", async () => {
    const changes: unknown[] = []
    const { view, spoken } = mount({ status: "idle", items: [{ item: user("the original words"), cursor: "e1" }, say("ok")] }, { chat: {
      configure: async (_id, change) => { changes.push(change); pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "the original words", items: [] }) },
      draft: async () => {},
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    await waitFor(() => expect(view.queryByText("Restoring earlier message…")).toBeNull())
    expect(changes).toEqual([{ setting: "fork", value: "e1" }])
    expect(field(view).value).toBe("the original words")
    expect(spoken.forks).toEqual([])
  })

  test("a refused edit restores the source history and old draft", async () => {
    const { view, spoken } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
      configure: async () => { throw new Error("The rewind was refused.") },
    } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "my old draft" } })
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    await waitFor(() => expect(view.getByText("future reply")).toBeDefined())
    expect(field(view).value).toBe("my old draft")
    expect(spoken.forks).toEqual([])
  })

  test("a refused edit returns words sent while waiting to the input without sending them on the old history", async () => {
    const answer = Promise.withResolvers<void>()
    const { view, spoken } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
      configure: () => answer.promise, draft: async () => {},
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.input(field(view), { target: { value: "keep this edit" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    answer.reject(new Error("The rewind was refused."))
    await waitFor(() => expect(field(view).value).toBe("keep this edit"))
    expect(view.getByText("future reply")).toBeDefined()
    expect(spoken.prompts).toEqual([])
  })

  test("leaving the view while a message edit prepares preserves the typed draft on the same session", async () => {
    const answer = Promise.withResolvers<void>()
    const saved: unknown[] = []
    const { view } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }] }, { chat: {
      configure: () => answer.promise, draft: async (id, words) => { saved.push([id, words]) },
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.input(field(view), { target: { value: "edited before leaving" } })
    view.unmount()
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    answer.resolve()
    await waitFor(() => expect(saved).toContainEqual(["s1", "edited before leaving"]))
  })

  test("returning before a rewind answers keeps newer typing in the same pending edit", async () => {
    const answer = Promise.withResolvers<void>()
    const saved: unknown[] = []
    const { view, remount, advanceSettled } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
      configure: () => answer.promise, draft: async (id, words) => { saved.push([id, words]) },
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.input(field(view), { target: { value: "before leaving" } })
    view.unmount()
    const reopened = remount()
    await ready(reopened)
    expect(field(reopened).value).toBe("before leaving")
    fireEvent.input(field(reopened), { target: { value: "newer after returning" } })
    expect(field(reopened).value).toBe("newer after returning")
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    answer.resolve()
    await waitFor(() => expect(reopened.queryByText("Restoring earlier message…")).toBeNull())
    await advanceSettled(350)
    expect(field(reopened).value).toBe("newer after returning")
    expect(saved.at(-1)).toEqual(["s1", "newer after returning"])
  })

  test("returning before a rewind answers still holds an explicit send until the new history arrives", async () => {
    const answer = Promise.withResolvers<void>()
    const { view, spoken, remount } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, { chat: {
      configure: () => answer.promise, draft: async () => {},
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    view.unmount()
    const reopened = remount()
    await ready(reopened)
    fireEvent.input(field(reopened), { target: { value: "send after returning" } })
    fireEvent.click(reopened.getByRole("button", { name: "Send" }))
    expect(spoken.prompts).toEqual([])
    expect(field(reopened).value).toBe("")
    answer.resolve()
    await turn()
    expect(spoken.prompts).toEqual([])
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "send after returning", delivery: "steer", recall: "send after returning" }]))
    expect(spoken.forks).toEqual([])
  })

  test("a refused rewind restores queued attachments with their words", async () => {
    const answer = Promise.withResolvers<void>()
    const attached = { type: "file" as const, machine: "dev-brian", id: "edit-file", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }
    const { view, spoken } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, {
      machineFiles: { upload: async () => attached, discard: async () => {} },
      chat: { configure: () => answer.promise, draft: async () => {} },
    })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "notes.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("notes.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "keep the attached edit" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    answer.reject(new Error("The rewind was refused."))
    await waitFor(() => expect(field(view).value).toBe("keep the attached edit"))
    expect(view.getByText("notes.txt · 1kb")).toBeDefined()
    expect(spoken.prompts).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "keep the attached edit", delivery: "steer", recall: "keep the attached edit", attachments: [attached] }]))
  })

  test("leaving during a rewind keeps every queued message, in order behind the failed first one, and its retry identity after the machine stays away past the window", async () => {
    const answer = Promise.withResolvers<void>()
    const inputs: Parameters<TendChatPort["prompt"]>[1][] = []
    const { view, remount, advanceSettled } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }] }, { chat: {
      configure: () => answer.promise, draft: async () => {},
      prompt: async (_id, input) => { inputs.push(input); if (input.message === "first held message" && inputs.filter(sent => sent.message === input.message).length <= 12) throw new TransientFailure("delivery unavailable"); return { turn: "started" } },
    } })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    for (const words of ["first held message", "second held message"]) {
      fireEvent.input(field(view), { target: { value: words } })
      fireEvent.keyDown(field(view), { key: "Enter" })
    }
    view.unmount()
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    answer.resolve()
    await turn()
    await advanceSettled(UNREACHABLE_AFTER_MS + 1_100)
    const reopened = remount()
    await ready(reopened)
    await waitFor(() => expect(reopened.getByText("delivery unavailable")).toBeDefined())
    expect(reopened.getByText("first held message")).toBeDefined()
    expect(reopened.getByText("second held message")).toBeDefined()
    const firstAttempts = inputs.filter(input => input.message === "first held message")
    expect(firstAttempts).toHaveLength(12)
    expect(new Set(firstAttempts.map(input => input.invocationId)).size).toBe(1)
    expect(inputs.filter(input => input.message === "second held message")).toHaveLength(0)
    fireEvent.click(reopened.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(inputs.filter(input => input.message === "second held message")).toHaveLength(1))
    expect(inputs.filter(input => input.message === "first held message").map(input => input.invocationId)).toHaveLength(13)
    expect(inputs.at(-2)!.invocationId).toBe(firstAttempts[0]!.invocationId)
    expect(inputs.map(input => input.message).slice(-2)).toEqual(["first held message", "second held message"])
  })

  test("a detached rewind delivers its queued input through the authored action with ordinary retry identity", async () => {
    const answer = Promise.withResolvers<void>()
    const routed: Parameters<TendChatPort["prompt"]>[1][] = []
    const attached = { type: "file" as const, machine: "dev-brian", id: "authored-edit-file", name: "worker.txt", mimeType: "text/plain", sizeBytes: 3 }
    const { view, spoken, advanceSettled } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }] }, {
      machineFiles: { upload: async () => attached, discard: async () => {} },
      onPrompt: async input => { routed.push(input); if (routed.length === 1) throw new TransientFailure("action answer lost") },
      chat: { configure: () => answer.promise, draft: async () => {} },
    })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "worker.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("worker.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "reply to my worker" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    view.unmount()
    act(() => pushSnapshot("s1", { epoch: 2, revision: 2, status: "idle", draft: "original", items: [] }))
    await act(async () => answer.resolve())
    await advanceSettled(1_100)
    expect(spoken.prompts).toEqual([])
    expect(routed).toHaveLength(2)
    expect(routed[0]).toMatchObject({ message: "reply to my worker", recall: "reply to my worker", attachments: [attached] })
    expect(routed[1]).toEqual(routed[0])
  })

  test("a rewind refused after leaving keeps attachment recovery until its next view", async () => {
    const answer = Promise.withResolvers<void>()
    const attached = { type: "file" as const, machine: "dev-brian", id: "refused-detached-edit-file", name: "keep.txt", mimeType: "text/plain", sizeBytes: 3 }
    const { view, spoken, remount } = mount({ status: "idle", items: [{ item: user("original"), cursor: "e1" }, say("future reply")] }, {
      machineFiles: { upload: async () => attached, discard: async () => {} },
      chat: { configure: () => answer.promise, draft: async () => {} },
    })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Edit message" }))
    fireEvent.drop(field(view), { dataTransfer: { types: ["Files"], files: [new File(["abc"], "keep.txt", { type: "text/plain" })], dropEffect: "none" } })
    await view.findByText("keep.txt · 1kb")
    fireEvent.input(field(view), { target: { value: "restore after returning" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    view.unmount()
    await act(async () => answer.reject(new Error("The rewind was refused.")))
    const reopened = remount()
    await ready(reopened)
    expect(field(reopened).value).toBe("restore after returning")
    expect(reopened.getByText("keep.txt · 1kb")).toBeDefined()
    expect(spoken.prompts).toEqual([])
    fireEvent.click(reopened.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "restore after returning", delivery: "steer", recall: "restore after returning", attachments: [attached] }]))
  })

  test("a delegated child prints as a card at the transcript's end: state chip, goal, age, last line; the click opens it like a row", async () => {
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
        { slot: "d", sessionId: "c2", supervisor: "s1", goal: "scope THE-4335", state: "running", createdAt: surfaceIso(-41 * MINUTE) },
      ],
    }
    const opened: string[] = []
    const { view } = mount(
      {
        status: "running",
        items: [
          user("split the work"),
          callItem("t1", "tend", { command: "actions.workers.delegate", input: { goal: "rank the boxes" } }),
          resultItem("t1", "tend", JSON.stringify({ slot: "c" })),
          say("Delegated."),
        ],
      },
      {
        draw,
        also: [
          { ...session("c1"), displayName: "rank the boxes", subtitle: "Ranked separately", conversation: { ...session("c1").conversation!, programLabel: "Pi", status: "running", model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "ranking by project now" } },
          { ...session("c2"), displayName: "scope THE-4335", conversation: { ...session("c2").conversation!, status: "idle", pendingRequests: 1, asks: { waiting: 0, open: 0 }, model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "MCP: 0/3 servers", question: "two scopes for THE-4335 — which one?" } },
        ],
        onOpenSession: (id, how) => opened.push(`${id}:${how}`),
      },
    )
    const card = await waitFor(() => view.container.querySelector("[data-subagent='rank the boxes']") as HTMLElement)
    expect(card.querySelector("[data-state-chip]")).toBeNull()
    expect(card.querySelector("[data-state='working']")).not.toBeNull()
    expect(within(card).getByText("rank the boxes")).toBeDefined()
    expect(within(card).getByText("Ranked separately")).toBeDefined()
    expect(within(card).getByText("Kimi K3")).toBeDefined()
    expect(within(card).getByText("xhigh")).toBeDefined()
    expect(within(card).getByRole("img", { name: "Pi" })).toBeDefined()
    expect(card.querySelector("[data-subagent-metadata] svg[data-program-mark='pi']")).not.toBeNull()
    expect(within(card).getByText("14m")).toBeDefined()
    expect(card.querySelector("[data-last]")?.textContent).toBe("ranking by project now")
    expect(card.querySelector("[data-last]")?.className).not.toContain("font-hand")
    const asking = view.container.querySelector("[data-subagent='scope THE-4335']") as HTMLElement
    expect(asking.querySelector("[data-state-chip='needs']")?.textContent).toBe("needs you")
    expect(asking.querySelector("[data-last]")?.textContent).toBe("two scopes for THE-4335 — which one?")
    expect(within(card).queryByRole("textbox")).toBeNull()
    fireEvent.click(card)
    fireEvent.click(card, { metaKey: true })
    fireEvent.click(within(card).getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["c1:replace", "c1:tab", "c1:beside"])
    const delegated = await view.findByText("Delegated.")
    expect(delegated.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("widgets stand BESIDE a standing deck in one strip, to its LEFT, not under it; without a deck they keep their own place", async () => {
    const draw = { workers: [
      { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
      { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
    ] }
    const widgets = [{ key: "tasks", placement: "aboveEditor", lines: ["Tasks (1 pending)", "◉ active Slice 3"] }]
    const { view } = mount(
      { status: "running", messages: [{ role: "user", content: "split the work" }], widgets },
      { draw, also: [{ ...session("c1"), displayName: "rank the boxes", conversation: { ...session("c1").conversation!, status: "running" } }] },
    )
    const widgetOf = (root: HTMLElement) => waitFor(() => {
      const found = root.querySelector("[data-conversation-widget='tasks']")
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    const widget = await widgetOf(view.container)
    const deck = view.container.querySelector("[data-subagent-deck]") as HTMLElement
    const strip = deck.closest("[data-strip-row]") as HTMLElement
    expect(strip).not.toBeNull()
    expect(strip.contains(widget)).toBe(true)
    expect(widget.compareDocumentPosition(deck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const leaf = view.container.querySelector("[data-tail-loader]") as HTMLElement
    expect(strip.compareDocumentPosition(leaf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const alone = mount({ status: "running", messages: [{ role: "user", content: "solo" }], widgets })
    const soloWidget = await widgetOf(alone.view.container)
    expect(alone.view.container.querySelector("[data-subagent-deck]")).toBeNull()
    expect(soloWidget).toBeDefined()
  })

  test("a deck handed in stands where the workers deck would, in place of it; handed nothing to show, no deck stands at all", async () => {
    const draw = { workers: [
      { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
      { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
    ] }
    const also = [{ ...session("c1"), displayName: "rank the boxes", conversation: { ...session("c1").conversation!, status: "running" as const } }]
    const { view } = mount({ status: "running", items: [user("split the work")] }, { draw, also, deck: <div data-own-deck="">Tendies it started</div> })
    const own = await waitFor(() => view.container.querySelector("[data-own-deck]") as HTMLElement)
    expect(view.container.querySelector("[data-subagent-deck]")).toBeNull()
    expect((view.container.querySelector("[data-transcript]") as HTMLElement).contains(own)).toBe(false)
    expect(own.compareDocumentPosition(view.container.querySelector("[data-composer]") as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const none = mount({ status: "running", items: [user("split the work")] }, { draw, also, deck: null })
    await waitFor(() => expect(none.view.container.querySelector("[data-composer]")).not.toBeNull())
    expect(none.view.container.querySelector("[data-subagent-deck]")).toBeNull()
  })

  test("the deck is PINNED over the composer, out of the scroll, leaving the live leaf anchored directly over the composer", async () => {
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
      ],
    }
    const { view } = mount(
      { status: "running", items: [user("split the work")] },
      {
        draw,
        also: [{ ...session("c1"), displayName: "rank the boxes", conversation: { ...session("c1").conversation!, status: "running" } }],
      },
    )
    const deck = await waitFor(() => view.container.querySelector("[data-subagent-deck]") as HTMLElement)
    const transcript = view.container.querySelector("[data-transcript]") as HTMLElement
    expect(transcript.contains(deck)).toBe(false)
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(transcript.compareDocumentPosition(deck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(deck.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const leaf = await waitFor(() => {
      const found = view.container.querySelector("[data-tail-loader]")
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(deck.contains(leaf)).toBe(false)
    expect(deck.compareDocumentPosition(leaf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(leaf.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)

    fireEvent.input(field(view), { target: { value: "then rank them" } })
    fireEvent.keyDown(field(view), { key: "Tab" })
    const queued = await waitFor(() => {
      const row = view.container.querySelector("[data-queued]")
      expect(row).not.toBeNull()
      return row as HTMLElement
    })
    expect(transcript.contains(queued)).toBe(true)
    expect(queued.compareDocumentPosition(deck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    expect(view.container.querySelector("[data-subagent='rank the boxes']")).not.toBeNull()
    fireEvent.click(within(deck).getByRole("button", { name: "Workers" }))
    expect(view.container.querySelector("[data-subagent='rank the boxes']")).toBeNull()
    expect(deck.querySelector("[data-deck-glance]")?.textContent).toBe("1 working")
    expect(view.container.querySelector("[data-tail-loader]")).toBe(leaf)
    fireEvent.click(within(deck).getByRole("button", { name: "Workers" }))
    expect(view.container.querySelector("[data-subagent='rank the boxes']")).not.toBeNull()
  })

  test("the fold is one standing preference: a second pane folds with the first, and it holds across conversations", async () => {
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
      ],
    }
    const options = { draw, also: [{ ...session("c1"), displayName: "rank the boxes" }] }
    const first = mount({ status: "idle", items: [] }, options)
    const second = mount({ status: "idle", items: [] }, options)
    await waitFor(() => expect(first.view.container.querySelectorAll("[data-subagent-deck]").length).toBe(1))
    const deckOf = (view: typeof first.view) => view.container.querySelector("[data-subagent-deck]") as HTMLElement
    expect(second.view.container.querySelector("[data-subagent]")).not.toBeNull()

    fireEvent.click(within(deckOf(first.view)).getByRole("button", { name: "Workers" }))
    expect(first.view.container.querySelector("[data-subagent]")).toBeNull()
    expect(second.view.container.querySelector("[data-subagent]")).toBeNull()
    fireEvent.click(within(deckOf(second.view)).getByRole("button", { name: "Workers" }))
    expect(first.view.container.querySelector("[data-subagent]")).not.toBeNull()
    expect(second.view.container.querySelector("[data-subagent]")).not.toBeNull()
  })

  test("with no children the live leaf keeps the strip to itself", async () => {
    const { view } = mount({ status: "running", items: [user("go")] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).not.toBeNull())
    expect(view.container.querySelector("[data-subagent-deck]")).toBeNull()
  })

  test("a child card's age moves with the shell's minute clock", async () => {
    const timers = manualTimers({ startsAt: SURFACE_START })
    const clock = makeMinuteClock({ timers: timers.timers, read: timers.now, period: MINUTE_MS })
    const { view } = mount(
      { status: "running", items: [say("Delegated.")] },
      {
        clock,
        draw: {
          workers: [
            { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
            { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
          ],
        },
        also: [{ ...session("c1"), displayName: "rank the boxes" }],
      },
    )
    const card = await waitFor(() => view.container.querySelector("[data-subagent='rank the boxes']") as HTMLElement)
    expect(within(card).getByText("14m")).toBeDefined()
    await act(async () => {
      await timers.next()
    })
    expect(within(card).getByText("15m")).toBeDefined()
  })
})

describe("the sheet's chat drawer (page 3 M5, ledger 257)", () => {
  test("its touch handle hides the whole chat on a downward drag without also toggling", () => {
    let hidden = 0
    let toggled = 0
    const { view } = mount({ status: "idle", revision: 1, items: [] }, { drawer: { open: false, onToggle: () => { toggled++ }, onHide: () => { hidden++ } } })
    const handle = view.getByRole("button", { name: "Open the transcript" })
    fireEvent.pointerDown(handle, { button: 0, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 170, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    fireEvent.click(handle)
    expect(hidden).toBe(1)
    expect(toggled).toBe(0)
    fireEvent.click(handle)
    expect(toggled).toBe(1)
  })

  test("closed, it counts what arrived since — never the transcript it opened on; open, it counts nothing", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [user("first")] }, { drawer: { open: false, onToggle: () => {} } })
    await waitFor(() => expect(view.getByRole("button", { name: "Open the transcript" })).toBeDefined())
    await waitFor(() => expect(view.getByText("first")).toBeDefined())
    expect(view.queryByText(/new$/)).toBeNull()
    pushSnapshot("s1", { status: "idle", revision: 2, items: [user("first"), say("second")] })
    await waitFor(() => expect(view.getByText("1 new")).toBeDefined())
    cleanup()
    const open = mount({ status: "idle", revision: 1, items: [user("first")] }, { drawer: { open: true, onToggle: () => {} } })
    await waitFor(() => expect(open.view.getByRole("button", { name: "Close the transcript" })).toBeDefined())
    pushSnapshot("s1", { status: "idle", revision: 2, items: [user("first"), user("again")] })
    await waitFor(() => expect(open.view.getByText("again")).toBeDefined())
    expect(open.view.queryByText(/new$/)).toBeNull()
  })

  test("the drawer's composer is the pill alone — no print line (ledger 245)", async () => {
    setScreenWidth(390)
    try {
      const { view } = mount({ status: "idle", items: [] }, { drawer: { open: false, onToggle: () => {} } })
      await waitFor(() => expect(view.getByRole("textbox", { name: "Message" })).toBeDefined())
      expect(view.container.querySelector("[data-phone-composer]")).not.toBeNull()
      expect(view.container.querySelector("[data-print-line]")).toBeNull()
    } finally {
      setScreenWidth(1440)
    }
  })
})

describe("a conversation waiting for an agent says when one is free again", () => {
  test("a budget that resets at 00:00 UTC reads free again at 21:00 for a person in Buenos Aires", async () => {
    const { view } = mount({ status: "idle", items: [user("spend it")] }, { waitingForAgent: { until: "2026-09-04T00:00:00.000Z" }, zone: "America/Argentina/Buenos_Aires" })
    await waitFor(() => expect(view.getByText("Waiting for an agent: free again at 21:00")).toBeDefined())
  })

  test("with no time it says a probe or a sign-in decides", async () => {
    const probed = mount({ status: "idle", items: [user("spend it")] }, { waitingForAgent: { until: null } })
    await waitFor(() => expect(probed.view.getByText("Waiting for an agent: checking until it answers")).toBeDefined())
    cleanup()
    const signedOut = mount({ status: "idle", items: [user("spend it")] }, { waitingForAgent: { until: null, waitsFor: "sign-in" } })
    await waitFor(() => expect(signedOut.view.getByText("Waiting for an agent: until you sign in")).toBeDefined())
  })
})

describe("a resting session (h8, ledger 255)", () => {
  test("an interrupted turn says the agent picks it up when back or answers the person first, and the view sends no prompt of its own", async () => {
    const { view, spoken } = mount({ status: "idle", items: [user("sleep")] }, {
      interruptedTurn: { kind: "shutdown", epoch: 1, observedAt: surfaceIso(0) },
    })
    await waitFor(() => expect(view.getByText("Tend stopped during this turn. The agent picks it up when it is back, or answers you first if you write.")).toBeDefined())
    expect(spoken.prompts).toEqual([])
  })

  test("an empty durable record resolves the skeleton to the empty transcript with Revive; the composer stands under it (B4.b)", async () => {
    const { view } = mount({ status: "idle", items: [] }, { alive: false })
    await waitFor(() => expect(view.getByRole("button", { name: "Revive" })).toBeDefined())
    await waitFor(() => expect(view.container.querySelector("[aria-label='Loading']")).toBeNull())
    expect(view.container.querySelector("textarea")).not.toBeNull()
  })
})

describe("option cards, live (ledger 269)", () => {
  const asking = (id: string, question: string, options: string[]) => ({
    status: "running",
    revision: 3,
    items: [callItem(`call-${id}`, "ask_user", { question, options })],
    pendingRequests: [{ requestId: id, kind: "select", title: question, message: `${question}\n\nContext:\nfor the proof`, ...opts(options) }],
  })

  test("freeform selection preserves the draft until the displayed input is explicitly answered", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["Emit only", "Emit + deliver", OWN_WORDS]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    expect(view.queryByRole("radio", { name: /custom response/ })).toBeNull()
    expect(field(view).placeholder).toBe("Answer, or steer…")
    fireEvent.input(field(view), { target: { value: "neither — split it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", answer: { kind: "text", text: "neither — split it" } }]))
    expect(field(view).value).toBe("neither — split it")
    pushSnapshot("s1", { status: "running", revision: 4, items: asking("r1", "Which scope?", []).items, pendingRequests: [{ requestId: "r1-text", kind: "text", message: "Which scope?" }] })
    await waitFor(() => expect(view.getByText(/Answering: Which scope/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("neither — split it")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(2))
    expect(spoken.responses[1]).toEqual({ requestId: "r1-text", answer: { kind: "text", text: "neither — split it" } })
    expect(field(view).value).toBe("")
  })

  test("an unrelated input cannot consume a retained or newer draft on arrival", async () => {
    const { view, spoken } = mount(asking("custom-select", "Scope", ["One", OWN_WORDS]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "first draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "newer draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(spoken.prompts).toEqual([])
    expect(spoken.responses).toHaveLength(1)
    act(() => pushSnapshot("s1", { revision: 4, status: "running", draft: "newer draft", pendingRequests: [{ requestId: "unrelated", kind: "text", title: "Unrelated question" }] }))
    await waitFor(() => expect(view.getByText(/Answering: Unrelated question/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("newer draft")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses[1]).toEqual({ requestId: "unrelated", answer: { kind: "text", text: "newer draft" } }))
  })

  test("a late custom-selection refusal cannot overwrite a newer draft", async () => {
    let refuse!: (error: Error) => void
    const { view } = mount(asking("late-select", "Scope", ["One", OWN_WORDS]), { chat: { respond: () => new Promise<void>((_, reject) => { refuse = reject }) } })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "first draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(refuse).toBeDefined())
    fireEvent.input(field(view), { target: { value: "newer after request" } })
    await act(async () => { refuse(new Error("selection refused")); await Promise.resolve() })
    expect(field(view).value).toBe("newer after request")
  })

  test("reopening the surface with a retained draft and input never submits automatically", async () => {
    const { view, spoken } = mount({ epoch: 2, revision: 1, status: "running", draft: "retained after reconnect", pendingRequests: [{ requestId: "input-new-epoch", kind: "text", title: "Review after reconnect" }] })
    await waitFor(() => expect(field(view).value).toBe("retained after reconnect"))
    expect(view.getByText(/Answering: Review after reconnect/)).toBeDefined()
    expect(spoken.responses).toEqual([])
    expect(spoken.prompts).toEqual([])
  })

  test("Google's address arriving before Allow is acknowledged still opens on this computer", async () => {
    askFollowThrough.addressToFollow("s1", { requestId: "consume-older-grant", open: "https://unused.test" })
    const opened: string[] = []
    installExternalLinkPort({ open: async href => { opened.push(href) } })
    let acknowledge!: () => void
    const address = "https://accounts.google.com/o/oauth2/auth?client_id=race"
    const confirm = { requestId: "gcloud-race-allow", kind: "permission", options: yesNo, title: "Sign in to gcloud?" }
    try {
      const { view } = mount({ status: "idle", revision: 2, items: [], pendingRequests: [confirm] }, {
        chat: { respond: () => new Promise<void>(resolve => { acknowledge = resolve }) },
      })
      await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
      fireEvent.click(view.getByRole("radio", { name: /Yes/ }))
      act(() => pushSnapshot("s1", { status: "idle", revision: 3, items: [], pendingRequests: [{ requestId: "gcloud-race-code", kind: "secret", title: "Paste the Google authorization code", open: address }] }))
      await waitFor(() => expect(view.container.querySelector("input[type=password]")).not.toBeNull())
      expect(opened).toEqual([])
      await act(async () => acknowledge())
      await waitFor(() => expect(opened).toEqual([address]))
    } finally {
      installExternalLinkPort()
    }
  })

  test("a secret ask: Allow here opens the address the next ask carries, its masked field answers, the composer never does", async () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    try {
      const address = "https://accounts.google.com/o/oauth2/auth?client_id=x"
      const secret = { requestId: "gcloud-code", kind: "secret", title: "Paste the Google authorization code", open: address }
      const confirm = { requestId: "gcloud-allow", kind: "permission", options: yesNo, title: "Sign in to gcloud?", message: "Reason: read the staging bucket" }
      const { view, spoken } = mount({ status: "idle", revision: 2, items: [], pendingRequests: [confirm] })
      await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
      fireEvent.click(view.getByRole("radio", { name: /Yes/ }))
      await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "gcloud-allow", answer: { kind: "choice", value: "yes" } }]))
      act(() => pushSnapshot("s1", { status: "idle", revision: 3, items: [], pendingRequests: [{ ...secret, requestId: "gcloud-code-2" }] }))
      await waitFor(() => expect(opened).toEqual([address]))
      const code = view.container.querySelector("input[type=password]") as HTMLInputElement
      expect(code.getAttribute("aria-label")).toBe("Paste the Google authorization code")
      expect(view.queryByText(/Answering:/)).toBeNull()
      fireEvent.input(code, { target: { value: "4/0AX-secret" } })
      fireEvent.keyDown(code, { key: "Enter" })
      await waitFor(() => expect(spoken.responses[1]).toEqual({ requestId: "gcloud-code-2", answer: { kind: "text", text: "4/0AX-secret" } }))
      await waitFor(() => expect(view.container.querySelector("input[type=password]")).toBeNull())
      act(() => pushSnapshot("s1", { status: "idle", revision: 4, items: [], pendingRequests: [{ ...secret, requestId: "gcloud-code-2" }] }))
      expect(opened).toEqual([address])
    } finally {
      installExternalLinkPort()
    }
  })

  test("a secret ask carrying an address shows a sign-in link with the page's host, opens it on press, and never puts the address in a draft or a log", async () => {
    askFollowThrough.addressToFollow("s1", { requestId: "consume-older-link-grant", open: "https://unused.test" })
    const opened: string[] = []
    const drafts: string[] = []
    const logged: unknown[] = []
    const errors = console.error
    const logs = console.log
    console.error = (...parts: unknown[]) => { logged.push(parts) }
    console.log = (...parts: unknown[]) => { logged.push(parts) }
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    try {
      const address = "https://accounts.google.com/o/oauth2/auth?x"
      const secret = { requestId: "gcloud-link", kind: "secret", title: "Paste the Google authorization code", open: address }
      const { view } = mount({ status: "idle", revision: 2, items: [], pendingRequests: [secret] }, { chat: { draft: async (_id, text) => { drafts.push(text) } } })
      await waitFor(() => expect(view.getByRole("button", { name: "Open sign-in page" })).toBeDefined())
      expect(opened).toEqual([])
      expect(view.getByText("accounts.google.com")).toBeDefined()
      fireEvent.click(view.getByRole("button", { name: "Open sign-in page" }))
      expect(opened).toEqual([address])
      const code = view.container.querySelector("input[type=password]") as HTMLInputElement
      fireEvent.input(code, { target: { value: "4/0AX" } })
      expect(drafts.some((draft) => draft.includes(address))).toBe(false)
      expect(JSON.stringify(logged)).not.toContain("oauth2")
    } finally {
      console.error = errors
      console.log = logs
      installExternalLinkPort()
    }
  })

  test("a cache warning without an asking tool keeps its transcript position as later messages arrive", async () => {
    const items = [user("continue")]
    const request = { requestId: "cache-cold", kind: "select", message: "Cache cold (2h58m idle)", ...opts(["Send anyway", "Compact, then send", "Cancel"]) }
    const { view } = mount({ status: "idle", revision: 1, items, pendingRequests: [request] })
    await waitFor(() => expect(view.container.querySelector("[data-ask='cache-cold']")).not.toBeNull())
    const ask = view.container.querySelector("[data-ask='cache-cold']")!
    expect(view.container.querySelector("[data-transcript]")!.contains(ask)).toBe(true)
    expect(view.container.querySelector("[data-composer-column]")!.contains(ask)).toBe(false)
    const preceding = ask.previousElementSibling
    pushSnapshot("s1", { status: "idle", revision: 2, items: [...items, say("Later output")], pendingRequests: [request] })
    await waitFor(() => expect(view.getByText("Later output")).toBeDefined())
    expect(ask.previousElementSibling).toBe(preceding)
    expect(ask.nextElementSibling?.textContent).toContain("Later output")
  })

  test("a freeform answer leaves ONE ask on the page: the cards stay whole, none ringed, and the follow-up input never prints as a second ask (ledger 285 #21)", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["Emit only", "Emit + deliver", OWN_WORDS]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.input(field(view), { target: { value: "neither — split it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    pushSnapshot("s1", { status: "running", revision: 4, items: asking("r1", "Which scope?", []).items, pendingRequests: [{ requestId: "r1-text", kind: "text", message: "Which scope?" }] })
    await waitFor(() => expect(view.getByText(/Answering: Which scope/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("neither — split it")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(2))
    pushSnapshot("s1", { status: "running", revision: 5, items: asking("r1", "Which scope?", []).items, pendingRequests: [] })
    await waitFor(() => expect(view.container.querySelector("[data-ask='r1-text']")).toBeNull())
    expect(view.getAllByRole("radiogroup")).toHaveLength(1)
    expect(view.queryByText("input")).toBeNull()
    const cards = view.getAllByRole("radio")
    expect(cards).toHaveLength(2)
    expect(cards.every((card) => !card.className.includes("opacity-60"))).toBe(true)
    expect(cards.every((card) => card.getAttribute("aria-checked") === "false")).toBe(true)
    fireEvent.click(cards[0]!)
    expect(spoken.responses).toHaveLength(2)
  })

  test("with the transcript focused ↓ and a letter reach the cards, and ↵ answers the one they land on (ledger 285 #22)", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["Emit only", "Emit + deliver"]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    const transcript = view.container.querySelector("[data-transcript]") as HTMLElement
    transcript.focus()
    expect(document.activeElement).toBe(transcript)
    fireEvent.keyDown(transcript, { key: "ArrowDown" })
    await waitFor(() => expect(document.activeElement).toBe(view.getAllByRole("radio")[0]))
    transcript.focus()
    expect(fireEvent.keyDown(transcript, { key: "b" })).toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(view.getAllByRole("radio")[1]))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" })
    fireEvent.click(document.activeElement as HTMLElement)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", answer: { kind: "choice", value: "Emit + deliver" } }]))
    transcript.focus()
    expect(fireEvent.keyDown(transcript, { key: "a" })).toBe(true)
  })

  test("the ask renders once, in place under the turn whose tool asked it — never pinned; an aborted ask leaves with its request and the cards bind to the live one", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["A first", "B second"]))
    await waitFor(() => expect(view.getAllByRole("radiogroup")).toHaveLength(1))
    const ask = view.container.querySelector("[data-ask='r1']") as HTMLElement
    expect(ask.previousElementSibling?.getAttribute("data-turn")).toBe("agent")
    expect(view.getAllByText("Which scope?")).toHaveLength(1)

    pushSnapshot("s1", {
      status: "running",
      revision: 5,
      items: [
        callItem("call-r1", "ask_user", { question: "Which scope?", ...opts(["A first", "B second"]) }),
        resultItem("call-r1", "ask_user", "Request aborted", true),
        callItem("call-r2", "ask_user", { question: "Which scope?", ...opts(["A first", "B second"]) }),
      ],
      pendingRequests: [{ requestId: "r2", kind: "select", message: "Which scope?", ...opts(["A first", "B second"]) }],
    })
    await waitFor(() => expect(view.container.querySelector("[data-ask='r2']")).not.toBeNull())
    expect(view.container.querySelector("[data-ask='r1']")).toBeNull()
    expect(view.getAllByRole("radiogroup")).toHaveLength(1)
    fireEvent.click(view.getAllByRole("radio")[1]!)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r2", answer: { kind: "choice", value: "B second" } }]))
    expect((view.container.querySelector("[data-ask='r2']") as HTMLElement).previousElementSibling?.getAttribute("data-turn")).toBe("agent")
  })

  test("a new epoch clears the sending state, and a stale completion cannot ring the next epoch's ask", async () => {
    const ack = Promise.withResolvers<void>()
    const { view } = mount(asking("r1", "Which scope?", ["One", "Two"]), { chat: { respond: () => ack.promise } })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(view.getByText("Sending…")).toBeDefined())
    act(() => pushSnapshot("s1", { epoch: 2, status: "idle", revision: 4, items: [], pendingRequests: [{ requestId: "r1", kind: "select", title: "Which scope?", ...opts(["One", "Two"]) }] }))
    await waitFor(() => expect(view.queryByText("Sending…")).toBeNull())
    await act(async () => { ack.resolve(); await Promise.resolve() })
    expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("false")
  })

  test("a composer answer is guarded while it is in flight: a second submit never speaks again", async () => {
    const ack = Promise.withResolvers<void>()
    const responses: unknown[] = []
    const { view } = mount({ status: "idle", items: [], pendingRequests: [{ requestId: "t1", kind: "text", title: "Your words" }] }, {
      chat: { respond: async (_id, requestId, answer) => { responses.push({ requestId, answer }); await ack.promise } },
    })
    await waitFor(() => expect(view.getByText(/Answering: Your words/)).toBeDefined())
    fireEvent.input(field(view), { target: { value: "first words" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(responses).toHaveLength(1))
    await waitFor(() => expect(view.getByText("Sending…")).toBeDefined())
    fireEvent.input(field(view), { target: { value: "second words" } })
    await waitFor(() => expect(field(view).value).toBe("second words"))
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(responses).toHaveLength(1)
    ack.resolve()
  })
})

describe("the composer's one live-work indicator", () => {
  test("the program's busy word prints on the leaf, never as an error", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [] })
    await ready(view)
    act(() => pushProgress("s1", 2, { kind: "status", status: "running", busy: "compacting" }))
    await waitFor(() => expect(view.getByRole("status", { name: "compacting" })).toBeDefined())
    expect(view.getByText("Compacting…")).toBeDefined()
    expect(view.container.querySelector(".text-red")).toBeNull()
  })
  test("an answered cache choice does not move to the composer when compaction replaces its host entry", async () => {
    const request = { requestId: "cache-history", kind: "select", title: "Cache cold", ...opts(["Send anyway", "Compact, then send", "Cancel"]) }
    const { view, spoken } = mount({ status: "idle", revision: 1, items: [{ item: say("Previous answer"), cursor: "previous-answer" }], pendingRequests: [request] })
    await waitFor(() => expect(view.getByRole("radio", { name: /Compact, then send/ })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: /Compact, then send/ }))
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    pushSnapshot("s1", { status: "idle", revision: 2, items: [compactionItem("Earlier context"), { item: user("Continue"), cursor: "new-request" }], pendingRequests: [] })
    await waitFor(() => expect(view.queryByRole("radio", { name: /Compact, then send/ })).toBeNull())
    expect(view.getByText("Continue")).toBeDefined()
  })

  test("a head folds away to give the chat its room, and unfolds again", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [user("go")] }, { head: <div data-strip="">pr status</div> })
    await ready(view)
    const fold = view.getByRole("button", { name: "Hide the details above the chat" })
    expect(fold.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(fold)
    expect(view.container.querySelector("[data-strip]")).toBeNull()
    const unfold = view.getByRole("button", { name: "Show the details above the chat" })
    expect(unfold.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(unfold)
    expect(view.container.querySelector("[data-strip]")).not.toBeNull()
  })

  test("a head stands between the header and the transcript, outside its scroll, and is not drawn unless lent", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [user("go")] }, { head: <div data-strip="">monitor · pr-checks · ok</div> })
    await ready(view)
    const strip = view.container.querySelector("[data-strip]")!
    const transcript = view.container.querySelector("[data-transcript]")!
    expect(view.container.querySelector("[data-conversation-head]")!.contains(strip)).toBe(true)
    expect(transcript.contains(strip)).toBe(false)
    expect(strip.compareDocumentPosition(transcript) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(strip.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const bare = mount({ status: "idle", revision: 1, items: [] })
    expect(bare.view.container.querySelector("[data-conversation-head]")).toBeNull()
    cleanup()
    const closed = mount({ status: "idle", revision: 1, items: [] }, { head: <div data-strip="">monitor</div>, drawer: { open: false, onToggle: () => {} } })
    await waitFor(() => expect(closed.view.getByRole("button", { name: "Open the transcript" })).toBeDefined())
    expect(closed.view.container.querySelector("[data-conversation-head]")!.className).toContain("hidden")
    cleanup()
    const opened = mount({ status: "idle", revision: 1, items: [] }, { head: <div data-strip="">monitor</div>, drawer: { open: true, onToggle: () => {} } })
    await waitFor(() => expect(opened.view.getByRole("button", { name: "Close the transcript" })).toBeDefined())
    expect(opened.view.container.querySelector("[data-conversation-head]")!.className).not.toContain("hidden")
  })

  test("a composer lead stands in the composer's column, directly above the field and outside the transcript", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [user("go")] }, { composerLead: <div data-lead="">focus.ts · lines 1–2</div> })
    await ready(view)
    const lead = view.container.querySelector("[data-lead]")!
    const column = view.container.querySelector("[data-composer-column]")!
    expect(column.contains(lead)).toBe(true)
    expect(view.container.querySelector("[data-transcript]")!.contains(lead)).toBe(false)
    expect(lead.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const bare = mount({ status: "idle", revision: 1, items: [] })
    expect(bare.view.container.querySelector("[data-composer-lead]")).toBeNull()
    expect(view.container.querySelector("[data-composer-lead]")!.className).not.toContain("px-3")
    setScreenWidth(390)
    try {
      const phone = mount({ status: "idle", revision: 1, items: [] }, { composerLead: <div data-lead="">focus.ts</div> })
      await ready(phone.view)
      expect(phone.view.container.querySelector("[data-composer-lead]")!.className).toContain("px-3")
    } finally {
      setScreenWidth(1440)
    }
  })

  test("keeps one leaf above the input outside the scrolling transcript through streamed output", async () => {
    const { view } = mount({ status: "running", revision: 1, items: [user("go")] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).not.toBeNull())
    const transcript = view.container.querySelector("[data-transcript]") as HTMLElement
    const loader = view.container.querySelector("[data-tail-loader]")!
    const composer = view.container.querySelector("[data-composer-column]")!
    expect(transcript.contains(loader)).toBe(false)
    expect(composer.contains(loader)).toBe(true)
    expect(loader.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(transcript.textContent).not.toMatch(/\bworking\b/)
    expect(view.container.querySelector("[data-print-line]")?.textContent).not.toMatch(/\bworking\b/)

    pushProgress("s1", 2, { kind: "delta", delta: { part: 0, op: "append", text: "partway" } })
    await waitFor(() => expect(view.getByText("partway")).toBeDefined())
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)
    expect(view.container.querySelector("[data-tail-loader]")).toBe(loader)

    pushSnapshot("s1", { status: "idle", revision: 3, items: [user("go"), say("done")] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).toBeNull())
    expect((view.container.querySelector("[data-transcript]") as HTMLElement).textContent).not.toMatch(/\bworking\b/)
  })

  test("a chat on a machine that is reconnecting says it may be behind, with no running leaf and no dropped-connection banner", async () => {
    const { view } = mount(
      { status: "running", revision: 1, items: [user("go")] },
      { stationFrame: { kind: "reconnecting", detail: "dev-brian is reconnecting" } },
    )
    await waitFor(() => expect(view.getByText("go")).toBeDefined())
    expect(view.getByRole("status").textContent).toContain("Reconnecting to dev-brian. This chat may be behind.")
    expect(view.queryByText(/connection dropped/)).toBeNull()
    expect(view.container.querySelector("[data-tail-loader]")).toBeNull()
    expect(view.queryByText("Floating downstream")).toBeNull()
  })

  test("a chat on a machine that needs sign-in says it stopped updating and offers the sign-in", async () => {
    let signIns = 0
    const { view } = mount(
      { status: "idle", revision: 1, items: [user("go")] },
      { stationFrame: { kind: "machine-sign-in", detail: "dev-brian needs you to sign in again." }, recovery: { signIn: async () => { signIns += 1 }, retry: async () => {} } },
    )
    await waitFor(() => expect(view.getByText("go")).toBeDefined())
    expect(view.getByRole("alert").textContent).toContain("dev-brian needs you to sign in. This chat stopped updating.")
    fireEvent.click(view.getByRole("button", { name: "Sign in" }))
    expect(signIns).toBe(1)
  })

  test("a chat on an unreachable machine says it stopped updating and redials on Retry", async () => {
    let retries = 0
    const { view } = mount(
      { status: "idle", revision: 1, items: [user("go")] },
      { stationFrame: { kind: "machine-unreachable", detail: "dev-brian is unreachable." }, recovery: { signIn: null, retry: async () => { retries += 1 } } },
    )
    await waitFor(() => expect(view.getByText("go")).toBeDefined())
    expect(view.getByRole("alert").textContent).toContain("dev-brian is unreachable. This chat stopped updating.")
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    expect(retries).toBe(1)
  })

  test("on a phone a chat on a signed-out machine says so and offers no press it cannot honour", async () => {
    const { view } = mount(
      { status: "idle", revision: 1, items: [user("go")] },
      { stationFrame: { kind: "machine-sign-in", detail: "dev-brian needs you to sign in again." }, recovery: { signIn: null, retry: null } },
    )
    await waitFor(() => expect(view.getByText("go")).toBeDefined())
    expect(view.getByRole("alert").textContent).toContain("dev-brian needs you to sign in. This chat stopped updating.")
    expect(view.queryByRole("button", { name: "Sign in" })).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
  })

  test("a chat whose machine came back carries no machine banner", async () => {
    const { view } = mount({ status: "idle", revision: 1, items: [user("go")] })
    await waitFor(() => expect(view.getByText("go")).toBeDefined())
    expect(view.queryByText(/stopped updating|may be behind/)).toBeNull()
  })
})

describe("links from the conversation's machine", () => {
  test("keeps the declared SSH host with a remote agent's file link", async () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({
      open: async (target) => {
        opened.push(target)
      },
    })
    const { view } = mount(
      {
        status: "idle",
        items: [say("[worker](/home/brian/tend/src/worker.ts:42)")],
      },
      { machine: "brian@10.0.0.7", sshHost: "dev-brian" },
    )

    await waitFor(() => expect(view.getByRole("link", { name: "worker" })).toBeDefined())
    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(false)
    expect(opened).toEqual([{ machine: "brian@10.0.0.7", sshHost: "dev-brian", path: "/home/brian/tend/src/worker.ts", line: 42 }])
  })

  test("a refused open prints on the surface instead of the console", async () => {
    const errors = console.error
    console.error = () => {}
    installMachineFileLinkPort({
      open: () => Promise.reject(new Error("Tend could not open this file link.")),
    })
    const { view } = mount(
      {
        status: "idle",
        items: [say("[worker](/home/brian/tend/src/worker.ts:42)")],
      },
      { machine: "dev-brian", sshHost: "dev-brian" },
    )

    await waitFor(() => expect(view.getByRole("link", { name: "worker" })).toBeDefined())
    fireEvent.click(view.getByRole("link", { name: "worker" }))
    await waitFor(() =>
      expect(view.getByRole("status").textContent).toContain("Tend could not open this file link."),
    )
    console.error = errors
  })

  test("a bare web link leaves the file port alone", async () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({
      open: async (target) => {
        opened.push(target)
      },
    })
    const { view } = mount({
      status: "idle",
      items: [say("[docs](https://tend.dev/docs)")],
    })

    await waitFor(() => expect(view.getByRole("link", { name: "docs" })).toBeDefined())
    fireEvent.click(view.getByRole("link", { name: "docs" }))
    expect(opened).toEqual([])
  })
})

test("an ask the program times out shows its time left, shrinking from when it was asked", async () => {
  const request = { requestId: "cache-timed", kind: "select", message: "Cache cold", timeoutMs: 30_000, expiresAt: surfaceIso(20_000), ...opts(["Send anyway", "Compact, then send", "Cancel"]) }
  const { view } = mount({ status: "idle", revision: 1, items: [], pendingRequests: [request] })
  const bar = await waitFor(() => view.getByRole("progressbar", { name: "Time left to answer" }))
  expect(bar.getAttribute("aria-valuemax")).toBe("30000")
  expect(bar.getAttribute("aria-valuenow")).toBe("20000")
})

test("Compact, then send keeps the composer available for additional queued messages", async () => {
  const request = { requestId: "cache-queue", kind: "select", message: "Cache cold", ...opts(["Send anyway", "Compact, then send", "Cancel"]) }
  const { view, spoken } = mount({ status: "idle", revision: 1, items: [], pendingRequests: [request] })
  await waitFor(() => expect(view.getByRole("radio", { name: /Compact, then send/ })).toBeDefined())
  fireEvent.click(view.getByRole("radio", { name: /Compact, then send/ }))
  await waitFor(() => expect(spoken.responses).toHaveLength(1))
  pushProgress("s1", 2, { kind: "status", status: "running", busy: "compacting" })
  await waitFor(() => expect(view.getByRole("status", { name: "compacting" })).toBeDefined())
  for (const words of ["additional one", "additional two"]) {
    fireEvent.input(field(view), { target: { value: words } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(field(view).value).toBe("")
  }
  await waitFor(() => expect(view.getByText("additional two")).toBeDefined())
  expect(spoken.prompts).toEqual([])
  pushSnapshot("s1", { status: "running", revision: 3, items: [user("original")], pendingRequests: [] })
  await waitFor(() => expect(spoken.prompts).toEqual([
    { message: "additional one", delivery: "steer", recall: "additional one" },
    { message: "additional two", delivery: "steer", recall: "additional two" },
  ]))
})

const paged = (start: number, end: number, mode = "recent") => ({
  status: "idle", revision: 1, items: Array.from({ length: end - start }, (_, n) => ({ item: user(`history-${start+n}`), cursor: `e${start+n}` })),
  page: { timeline: { sessionId: "s1", incarnation: "test", epoch: 1, generation: 1 }, mode, start, end, total: 30, before: start ? "older-cursor" : null, after: end < 30 ? "newer-cursor" : null, continuedTurn: false, entries: Array.from({ length: end-start }, (_, n) => ({ key: `k${start+n}`, entryId: `e${start+n}`, order: start+n, version: "1" })) },
})

test("the earlier button reads an actual older page and prepends its messages", async () => {
  const queries: unknown[] = []
  const { view } = mount(paged(20,30), { transcript: async (_id, query) => { queries.push(query); const older = paged(0,20,"older"); return { ...older, held: true } } })
  fireEvent.click(await view.findByRole("button", { name: "Load earlier messages" }))
  await view.findByText("history-0")
  expect(queries).toEqual([{ read: "older", cursor: "older-cursor" }])
  expect(view.getByText("history-29")).toBeDefined()
})

test("a transcript aimed at a message on an older page reads earlier pages until the letter is drawn, then opens it", async () => {
  const letter = { letters: [{ from: { kind: "session" as const, name: "called-s2" }, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words" as const, body: "The payload moved to ISO dates." } }] }
  const older = paged(0, 20, "older")
  const queries: unknown[] = []
  const aims = mailAims()
  aims.aimAt("s1", 4)
  const { view } = mount(paged(20, 30), { aims, transcript: async (_id, query) => {
    queries.push(query)
    return { ...older, items: older.items.map((entry, at) => (at === 3 ? { ...entry, said: letter } : entry)), held: true }
  } })
  await waitFor(() => expect(view.container.querySelector('[data-mail-revision="4"] [data-folded-body]')?.textContent).toContain("The payload moved to ISO dates."))
  expect(queries).toEqual([{ read: "older", cursor: "older-cursor" }])
  expect(aims.aimOf("s1")).toBeNull()
})

test("a deferred draft is explicit and cannot be edited as a truncated draft", async () => {
  const snapshot = paged(20,30)
  const { view } = mount({ ...snapshot, draft: "", page: { ...snapshot.page, details: [{ field: "draft", content: { id: "draft-ref", byteLength: 200000 } }] } })
  await view.findByRole("button", { name: "Open draft" })
  expect(view.queryByRole("textbox", { name: "Message" })).toBeNull()
  expect(view.getByText(/Conversation controls are unavailable/)).toBeDefined()
})

test("a head-first assistant turn comes back whole on its own, as the turn", async () => {
  const snapshot = paged(20,21)
  const whole = JSON.stringify({ role: "agent", parts: [{ kind: "thinking", text: "long deliberation" }, { kind: "text", text: "The head of the answer.\n\nAnd the rest of the answer." }] })
  const shown = { item: { role: "agent", parts: [{ kind: "thinking", text: "long" }, { kind: "text", text: "The head of the answer." }] }, cursor: "e20", preview: { omitted: { bytes: 4096, lines: 2 } } }
  const queries: unknown[] = []
  const { view } = mount(
    { ...snapshot, items: [shown], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength: Buffer.byteLength(whole) } }] } },
    { transcript: async (_id, query) => { queries.push(query); return { kind: "content", contentId: "entry-ref", offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole), data: btoa(whole) } } },
  )
  await view.findByText("And the rest of the answer.")
  expect(queries).toEqual([{ read: "content", contentId: "entry-ref", offset: 0 }])
  expect(view.queryByRole("button", { name: /show the rest/ })).toBeNull()
  expect(view.queryByRole("button", { name: "Show the rest of this entry" })).toBeNull()
  expect(view.queryByRole("dialog")).toBeNull()
})

test("Copy on a block cut short in a head-first turn writes the whole block, read before it lands on the clipboard", async () => {
  const snapshot = paged(20,21)
  const whole = JSON.stringify({ role: "agent", parts: [{ kind: "text", text: "Paste this:\n\n```sql\nselect id\n  from cases\n where poc = true;\n```" }] })
  const shown = { item: { role: "agent", parts: [{ kind: "text", text: "Paste this:\n\n```sql\nselect id\n  fr" }] }, cursor: "e20", preview: { omitted: { bytes: 4096, lines: 2 } } }
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const written: string[] = []
  const { view } = mount(
    { ...snapshot, items: [shown], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength: Buffer.byteLength(whole) } }] } },
    {
      clipboard: { write: async (text) => { written.push(await text) } },
      transcript: async () => { await held; return { kind: "content", contentId: "entry-ref", offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole), data: btoa(whole) } },
    },
  )
  fireEvent.click(await view.findByRole("button", { name: "Copy" }))
  release()
  await view.findByText("Copied sql")
  expect(written).toEqual(["select id\n  from cases\n where poc = true;"])
})

test("Copy on a block whose clipboard refuses says so in the chat", async () => {
  const snapshot = paged(20,21)
  const { view } = mount(
    { ...snapshot, items: [{ item: { role: "agent", parts: [{ kind: "text", text: "```sh\nbun test\n```" }] }, cursor: "e20" }] },
    { clipboard: { write: async () => { throw new Error("NotAllowedError") } } },
  )
  fireEvent.click(await view.findByRole("button", { name: "Copy" }))
  await view.findByText("The clipboard refused")
})

test("a head-first entry that is no turn comes back whole too, never as JSON", async () => {
  const snapshot = paged(20,21)
  const whole = JSON.stringify(compactionItem("Everything so far, in full."))
  const { view } = mount(
    { ...snapshot, items: [{ item: compactionItem("Everything so far"), cursor: "e20", preview: { omitted: { bytes: 20, lines: 0 } } }], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength: Buffer.byteLength(whole) } }] } },
    { transcript: async () => ({ kind: "content", contentId: "entry-ref", offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole), data: btoa(whole) }) },
  )
  expect(view.queryByRole("button", { name: "Show the rest of this entry" })).toBeNull()
  fireEvent.click(await view.findByText("compacted context"))
  expect(view.queryByRole("button", { name: /show the rest/ })).toBeNull()
  await view.findByText(/Everything so far, in full\./)
  expect(view.queryByRole("dialog")).toBeNull()
})

test("an entry past the renderer's budget opens exactly in the bounded content viewer", async () => {
  const snapshot = paged(20,21); const byteLength = 9 * 1024 * 1024; const segment = "x".repeat(65536)
  const { view } = mount(
    { ...snapshot, items: [{ item: compactionItem("A summary"), cursor: "e20", preview: { omitted: { bytes: byteLength, lines: 0 } } }], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength } }] } },
    { transcript: async () => ({ kind: "content", contentId: "entry-ref", offset: 0, nextOffset: 65536, byteLength, data: btoa(segment) }) },
  )
  fireEvent.click(await view.findByRole("button", { name: "open the full content" }))
  const dialog = await view.findByRole("dialog", { name: "Full conversation content" })
  await within(dialog).findByText(segment)
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }))
  expect(view.queryByRole("dialog", { name: "Full conversation content" })).toBeNull()
})

test("prepending preserves the first visible row offset across the loading render", async () => {
  let resolve!: (answer: unknown) => void
  const { view } = mount(paged(20,30), { transcript: () => new Promise(answer => { resolve = answer }) })
  await view.findByRole("button", { name: "Load earlier messages" })
  const scroller = view.container.querySelector("[data-transcript]") as HTMLElement
  const row = view.container.querySelector('[data-entry-key="k20"]') as HTMLElement
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: 200 }) as DOMRect
  row.getBoundingClientRect = () => {
    const rowTop = (view.container.querySelector('[data-entry-key="k0"]') ? 220 : 20) - (scroller.scrollTop - 100)
    return { top: rowTop, bottom: rowTop + 30 } as DOMRect
  }
  scroller.scrollTop = 100
  fireEvent.click(view.getByRole("button", { name: "Load earlier messages" }))
  await view.findByRole("button", { name: "Loading earlier…" })
  const older = paged(0,20,"older"); resolve({ ...older, held: true })
  await view.findByText("history-0")
  await waitFor(() => expect(scroller.scrollTop).toBe(300))
})

test("a deep history window can return to the newest messages and keep following them", async () => {
  let incoming!: Parameters<TendChatPort["subscribe"]>[1]
  let olderStart = 400
  const recent = paged(600,610)
  const { view } = mount(recent, { chat: {
    subscribe: (_id, handlers) => { incoming = handlers; handlers.onLine({ kind: "hello", epoch: 1 }); handlers.onLine({ kind: "snapshot", state: recent }); return () => {} },
  }, transcript: async () => {
    const older = paged(olderStart, olderStart + 200, "older"); olderStart -= 200
    return { ...older, held: true }
  } })
  fireEvent.click(await view.findByRole("button", { name: "Load earlier messages" }))
  await view.findByText("history-400")
  fireEvent.click(view.getByRole("button", { name: "Load earlier messages" }))
  await view.findByText("history-200")
  expect(view.queryByText("history-609")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Jump to latest" }))
  await view.findByText("history-609")
  incoming.onLine({ kind: "snapshot", state: { ...paged(601,611), revision: 2 } })
  await view.findByText("history-610")
})


describe("authored conversation parts", () => {
  test("parts change during work without replacing the editor, draft, ask or subscription", async () => {
    const spoken = { prompts: [] as unknown[], responses: [] as unknown[], forks: [] as string[], aborts: 0 }
    const port = chatPort({ revision: 1, status: "running", items: [say("Standing transcript")], draft: "Unsent words", pendingRequests: [{ requestId: "ask-composition", kind: "text", title: "Your answer" }] }, spoken)
    let subscriptions = 0
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) }, { chat: { ...port, subscribe: (...args) => { subscriptions++; return port.subscribe(...args) } } })
    const props = { client, session: session("composition"), station: boardStation(), sessions: new Map<string, TendBoardSession>() }
    let seen: ConversationFooterProps | undefined
    const CustomFooter = (facts: ConversationFooterProps) => { seen = facts; return <div>Authored footer<DefaultConversationFooter {...facts} /></div> }
    const parts: ConversationPresentation = { ToolBody: ({ tool }) => <p>Selected tool {tool.toolName}</p>, Footer: CustomFooter, Activity: ({ status, word }) => <p>Authored {word ?? status}</p> }
    const view = render(<SessionSurface {...props} />)
    await waitFor(() => expect(field(view).value).toBe("Unsent words"))
    const editor = field(view)
    act(() => pushProgress("composition", 2, { kind: "delta", delta: { part: 0, op: "append", text: "Live prelude" } }))
    act(() => pushProgress("composition", 3, { kind: "delta", delta: { part: 1, op: "open", body: { kind: "tool", callId: "composition-tool", name: "literal_tool", input: { value: "original" }, state: "running" } } }))
    view.rerender(<SessionSurface {...props} presentation={parts} />)
    await waitFor(() => expect(view.getByText("Selected tool literal_tool")).toBeDefined())
    expect(field(view)).toBe(editor)
    expect(editor.value).toBe("Unsent words")
    expect(view.getByText("Authored running")).toBeDefined()
    expect(view.getByText("Standing transcript")).toBeDefined()
    expect(subscriptions).toBe(1)
    expect(seen?.modelValue).toBe("moonshot/kimi-k3")
    expect(seen?.effort).toBe("high")
    act(() => pushProgress("composition", 4, { kind: "delta", delta: { part: 0, op: "append", text: "Still streaming through custom parts" } }))
    await waitFor(() => expect(view.getByText(/Still streaming through custom parts/)).toBeDefined())
    expect(field(view)).toBe(editor)
    act(() => pushSnapshot("composition", { revision: 5, status: "running", busy: "compacting", draft: "Unsent words", items: [say("Standing transcript")], widgets: [{ key: "opaque", placement: "aboveEditor", lines: ["Standing widget"] }], pendingRequests: [{ requestId: "ask-composition", kind: "text", title: "Your answer" }] }))
    await waitFor(() => expect(view.getByText("Authored compacting")).toBeDefined())
    expect(view.getByText("Standing widget")).toBeDefined()
    expect(field(view)).toBe(editor)
    view.rerender(<SessionSurface {...props} presentation={{ Footer: null, Activity: null }} />)
    expect(view.queryByText("Authored footer")).toBeNull()
    expect(editor.value).toBe("Unsent words")
    fireEvent.keyDown(editor, { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "ask-composition", answer: { kind: "text", text: "Unsent words" } }]))
    expect(spoken.prompts).toEqual([])
    expect(subscriptions).toBe(1)
  })

  test("initial loading remains until the first snapshot, and widgets surround the same editable composer", async () => {
    let handlers: StreamHandlers | undefined
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) }, { chat: { ...chatPort({}, { prompts: [], responses: [], forks: [], aborts: 0 }), subscribe: (_id, next) => { handlers = next; queueMicrotask(() => next.onLine({ kind: "hello", epoch: 1 })); return () => {} } } })
    const view = render(<SessionSurface client={client} session={session("first-page")} station={boardStation()} sessions={new Map()} presentation={{ InitialLoading: () => <p role="status">Authored first page</p> }} />)
    await waitFor(() => expect(view.getByText("Authored first page")).toBeDefined())
    const editor = field(view)
    act(() => handlers!.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: "", items: [], program: KIMI, widgets: [{ key: "", placement: "aboveEditor", lines: ["Upper opaque widget"] }, { key: "lower", placement: "belowEditor", lines: ["Lower opaque widget"] }] } }))
    await waitFor(() => expect(view.queryByText("Authored first page")).toBeNull())
    expect(field(view)).toBe(editor)
    const upper = view.getByText("Upper opaque widget"), lower = view.getByText("Lower opaque widget")
    expect(upper.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(editor.compareDocumentPosition(lower) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    fireEvent.input(editor, { target: { value: "Still editable" } })
    expect(editor.value).toBe("Still editable")
    act(() => handlers!.onLine({ kind: "hello", epoch: 2 }))
    await waitFor(() => expect(view.queryByText("Upper opaque widget")).toBeNull())
    expect(view.queryByText("Lower opaque widget")).toBeNull()
  })
})

const reviewMount = (snapshot: Snapshot, options: Parameters<typeof mount>[1] = {}) => mount(snapshot, { ...options, presentation: { ToolBody: EditToolBody } })
const reviewDiff = { status: "running", items: [callItem("edit-review", "edit", { path: "a.ts", oldText: "old", newText: "new" }), resultItem("edit-review", "edit", "edited")] }
const addReviewNote = (view: ReturnType<typeof render>, note: string) => {
  if (view.queryAllByRole("button", { name: /Annotate line/ }).length === 0) fireEvent.click(view.getByRole("button", { name: /edit edit-review/ }))
  fireEvent.click(view.getAllByRole("button", { name: /Annotate line/ })[0]!)
  fireEvent.input(view.getByRole("textbox", { name: "Annotation" }), { target: { value: note } })
  fireEvent.click(view.getByRole("button", { name: "Add note" }))
}

describe("diff notes in ordinary chat", () => {
  test("collects and transfers once into the latest draft, then waits for explicit send", async () => {
    const { view, spoken } = reviewMount({ ...reviewDiff, draft: "Existing words" })
    await ready(view)
    addReviewNote(view, "First note")
    addReviewNote(view, "Second note")
    addReviewNote(view, "First note")
    expect(view.getAllByRole("button", { name: /Remove note/ })).toHaveLength(2)
    fireEvent.input(field(view), { target: { value: "Latest words" } })
    const transfer = view.getByRole("button", { name: "Add notes to draft" })
    fireEvent.click(transfer)
    fireEvent.click(transfer)
    expect(field(view).value.startsWith("Latest words\n\n")).toBe(true)
    expect(field(view).value.match(/First note/g)).toHaveLength(1)
    expect(field(view).value).toContain("Second note")
    expect(spoken.prompts).toEqual([])
    expect(spoken.mails).toEqual([])
    const words = field(view).value
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: words, delivery: "steer", recall: words }]))
  })

  test("remove and discard leave the existing draft untouched", async () => {
    const { view } = reviewMount({ ...reviewDiff, draft: "Keep me" })
    await ready(view)
    addReviewNote(view, "First")
    addReviewNote(view, "Second")
    fireEvent.click(view.getAllByRole("button", { name: /Remove note/ })[0]!)
    expect(view.getAllByRole("button", { name: /Remove note/ })).toHaveLength(1)
    fireEvent.click(view.getByRole("button", { name: "Discard notes" }))
    expect(field(view).value).toBe("Keep me")
    expect(view.queryByRole("button", { name: "Add notes to draft" })).toBeNull()
  })

  test("UTF-8 overflow preserves both collection and draft", async () => {
    const words = "é".repeat(8190)
    const { view } = reviewMount({ ...reviewDiff, draft: words })
    await ready(view)
    addReviewNote(view, "Keep this note")
    fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
    expect(field(view).value).toBe(words)
    expect(view.getByRole("button", { name: "Add notes to draft" })).toBeDefined()
    expect(view.getByText(/16 KiB/)).toBeDefined()
  })
})

for (const request of [{ requestId: "note-ask", kind: "text", message: "Your answer?" }, { requestId: "note-ask", kind: "select", ...opts(["A", OWN_WORDS]) }]) {
  test(`notes wait while a ${request.kind} ask owns the composer`, async () => {
    const { view, spoken } = reviewMount({ ...reviewDiff, pendingRequests: [request] })
    await ready(view)
    addReviewNote(view, "Wait for answer")
    expect((view.getByRole("button", { name: "Add notes to draft" }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.getByText(/Answer the current question/)).toBeDefined()
    expect(spoken.prompts).toEqual([])
    act(() => pushSnapshot("s1", { ...reviewDiff, revision: 2, pendingRequests: [] }))
    await waitFor(() => expect((view.getByRole("button", { name: "Add notes to draft" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
    expect(field(view).value).toContain("Wait for answer")
  })
}

test("an ask arriving after transfer neither submits nor clears the note; explicit answer uses existing routing", async () => {
  const { view, spoken } = reviewMount(reviewDiff)
  await ready(view)
  addReviewNote(view, "Review first")
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  const words = field(view).value
  act(() => pushSnapshot("s1", { ...reviewDiff, revision: 2, pendingRequests: [{ requestId: "late", kind: "text", message: "Answer?" }] }))
  await view.findByText("Answer?")
  expect(field(view).value).toBe(words)
  expect(spoken.prompts).toEqual([])
  expect(spoken.responses).toEqual([])
  fireEvent.keyDown(field(view), { key: "Enter" })
  await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "late", answer: { kind: "text", text: words } }]))
  expect(spoken.prompts).toEqual([])
})

test("pending notes cannot transfer into another session", async () => {
  const { view, client } = reviewMount(reviewDiff, { byId: { s2: { ...reviewDiff, draft: "Other draft" } } })
  await ready(view)
  addReviewNote(view, "Only s1")
  const surface = (id: string) => <SessionSurface presentation={{ ToolBody: EditToolBody }} client={client} session={session(id)} station={boardStation()} sessions={new Map([[id, session(id)]])} />
  view.rerender(surface("s2"))
  await waitFor(() => expect(field(view).value).toBe("Other draft"))
  expect(view.queryByRole("button", { name: "Add notes to draft" })).toBeNull()
  view.rerender(surface("s1"))
  await ready(view)
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  expect(field(view).value).toContain("Only s1")
  expect(field(view).value).not.toContain("Other draft")
})

test("deferred draft keeps pending notes until the full draft is available", async () => {
  const { view } = reviewMount(reviewDiff)
  await ready(view)
  addReviewNote(view, "Keep queued")
  const page = paged(0,2).page
  act(() => pushSnapshot("s1", { ...reviewDiff, revision: 2, page: { ...page, total: 2, after: null, details: [{ field: "draft", content: { id: "draft-ref", byteLength: 200000 } }] } }))
  await waitFor(() => expect((view.getByRole("button", { name: "Add notes to draft" }) as HTMLButtonElement).disabled).toBe(true))
  expect(view.queryByRole("textbox", { name: "Message" })).toBeNull()
  act(() => pushSnapshot("s1", { ...reviewDiff, revision: 3, draft: "Full draft" }))
  await waitFor(() => expect(field(view).value).toBe("Full draft"))
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  expect(field(view).value).toContain("Keep queued")
  expect(field(view).value.startsWith("Full draft")).toBe(true)
})

test("review transfer preserves an attachment through ordinary explicit prompt delivery", async () => {
  const attachment = { type: "file" as const, machine: "dev-brian", id: "attached", name: "station.txt", mimeType: "text/plain", sizeBytes: 3 }
  const { view, spoken } = reviewMount(reviewDiff, { machineFiles: { upload: async () => attachment, discard: async () => {} } })
  await ready(view)
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(["abc"], "station.txt", { type: "text/plain" })] } })
  await view.findByText("station.txt · 1kb")
  addReviewNote(view, "Read with attached station")
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  expect(view.getByText("station.txt · 1kb")).toBeDefined()
  const words = field(view).value
  act(() => pushSnapshot("s1", { ...reviewDiff, status: "idle", revision: 2 }))
  await waitFor(() => expect(view.queryByRole("button", { name: "Stop" })).toBeNull())
  fireEvent.keyDown(field(view), { key: "Enter" })
  await waitFor(() => expect(spoken.prompts).toEqual([{ message: words, attachments: [attachment], delivery: "steer", recall: words }]))

})


test("pending notes wait across explicit freeform handoff until Use as message releases the composer", async () => {
  const request = { requestId: "custom-review", kind: "select", title: "Choose", ...opts(["A", OWN_WORDS]) }
  const { view, spoken } = reviewMount({ ...reviewDiff, draft: "My answer", pendingRequests: [request] })
  await ready(view)
  addReviewNote(view, "Keep review separate")
  fireEvent.keyDown(field(view), { key: "Enter" })
  await waitFor(() => expect(spoken.responses).toHaveLength(1))
  act(() => pushSnapshot("s1", { ...reviewDiff, revision: 2, draft: "My answer", pendingRequests: [] }))
  const release = await view.findByRole("button", { name: "Use as message" })
  await waitFor(() => expect((release as HTMLButtonElement).disabled).toBe(false))
  expect((view.getByRole("button", { name: "Add notes to draft" }) as HTMLButtonElement).disabled).toBe(true)
  expect(field(view).value).toBe("My answer")
  expect(spoken.prompts).toEqual([])
  expect(spoken.responses).toHaveLength(1)
  fireEvent.click(release)
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  expect(field(view).value).toContain("My answer\n\n")
  expect(field(view).value).toContain("Keep review separate")
  expect(spoken.prompts).toEqual([])
})

test("the provider chooser refuses switching while an ask is pending", async () => {
  const request = { requestId: "pending-provider", kind: "select", title: "Which provider?", ...opts(["A", "B"]) }
  const { view } = mount({ status: "idle", items: [], pendingRequests: [request] })
  await ready(view)
  await waitFor(() => expect((view.getByRole("button", { name: /Provider and model: pi/ }) as HTMLButtonElement).disabled).toBe(true))
  const chooser = view.getByRole("button", { name: /Provider and model: pi/ }) as HTMLButtonElement
  const reason = document.getElementById(chooser.getAttribute("aria-describedby") ?? "")
  expect(reason?.textContent).toBe("Answer request first")
  expect(reason?.classList.contains("sr-only")).toBe(true)
})

test("the provider chooser stays enabled without a pending ask", async () => {
  const { view } = mount({ status: "idle", items: [], pendingRequests: [] })
  await ready(view)
  await waitFor(() => expect(view.getByRole("button", { name: /Provider and model: pi/ }).getAttribute("aria-disabled")).toBeNull())
})

describe("a provider's own requests are the person's to answer (C7)", () => {
  test("a URL elicitation is a permission card with an Open link press: the page opens only on the press, never on arrival, and a card answers with its exact value", async () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    try {
      const address = "https://auth.example.test/device?code=ABCD"
      const request = {
        requestId: "elicit-url",
        kind: "permission",
        title: "auth-server asks",
        message: `Sign in to continue.\n\n${address}`,
        open: address,
        options: [
          { value: "accept", label: "I've completed it", description: "Tell the server the page is done." },
          { value: "decline", label: "Decline" },
        ],
      }
      const { view, spoken } = mount({ status: "running", revision: 2, items: [], pendingRequests: [request] })
      await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
      expect(view.getByText("auth-server asks")).toBeDefined()
      expect(opened).toEqual([])
      fireEvent.click(view.getByRole("button", { name: "Open link" }))
      expect(opened).toEqual([address])
      fireEvent.click(view.getByRole("radio", { name: /I've completed it/ }))
      await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "elicit-url", answer: { kind: "choice", value: "accept" } }]))
      expect(opened).toEqual([address])
    } finally {
      installExternalLinkPort()
    }
  })

  test("a permission without an address carries no Open link press", async () => {
    const request = { requestId: "plain", kind: "permission", title: "Run rm -rf build?", options: yesNo }
    const { view } = mount({ status: "running", items: [], pendingRequests: [request] })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    expect(view.queryByRole("button", { name: "Open link" })).toBeNull()
  })

  test("a program's permissions request draws its grants as cards, each with its own words, and answers with the exact scope", async () => {
    const request = {
      requestId: "perm-1",
      kind: "permission",
      title: "Grant more permissions",
      message: "Network access on\nWrite: /home/brian/work\n\nTo fetch the dependency index.\n\nIn /home/brian/work",
      options: [
        { value: "turn", label: "Allow for this turn" },
        { value: "session", label: "Allow for this session", description: "The program keeps these permissions for the rest of the session." },
        { value: "deny", label: "Deny" },
      ],
    }
    const { view, spoken } = mount({ status: "running", revision: 2, items: [], pendingRequests: [request] })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(3))
    expect(view.getByText("The program keeps these permissions for the rest of the session.")).toBeDefined()
    expect(view.getByText(/To fetch the dependency index/)).toBeDefined()
    fireEvent.click(view.getByRole("radio", { name: /Allow for this session/ }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "perm-1", answer: { kind: "choice", value: "session" } }]))
  })

  test("a form elicitation is a group answered field by field, with the exact option values and the person's own words", async () => {
    const request = {
      requestId: "elicit-form",
      kind: "questions" as const,
      title: "deploy-server asks",
      message: "Confirm the deployment.",
      questions: [
        { id: "environment", kind: "select" as const, title: "Environment", options: [{ value: "staging", label: "Staging" }, { value: "production", label: "Production" }] },
        { id: "confirm", kind: "select" as const, title: "Proceed?", options: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] },
        { id: "note", kind: "text" as const, title: "Release note" },
      ],
    }
    const { view, spoken } = mount({ status: "running", revision: 2, items: [], pendingRequests: [request] })
    await waitFor(() => expect(view.getByRole("group", { name: "Environment" })).toBeDefined())
    expect(view.getByText("Confirm the deployment.")).toBeDefined()
    fireEvent.click(view.getByRole("radio", { name: "Production" }))
    fireEvent.click(view.getByRole("radio", { name: "Yes" }))
    fireEvent.input(view.getByLabelText("Release note"), { target: { value: "ships the fix" } })
    fireEvent.click(view.getByRole("button", { name: "Submit" }))
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "elicit-form", answer: { kind: "answers", answers: [
      { questionId: "environment", answer: { kind: "choice", value: "production" } },
      { questionId: "confirm", answer: { kind: "choice", value: "true" } },
      { questionId: "note", answer: { kind: "text", text: "ships the fix" } },
    ] } }]))
  })
})

describe("a program's settings wear its own labels (A21)", () => {
  const NEXT_TURN: ProgramDescription = {
    settings: [
      { id: "model", label: "Model (next turn)", kind: "choice", value: "openai/gpt-5", options: [{ value: "openai/gpt-5", label: "gpt-5" }, { value: "openai/gpt-5-mini", label: "gpt-5-mini" }] },
      { id: "effort", label: "Reasoning (next turn)", kind: "choice", value: "medium", options: [{ value: "low", label: "low" }, { value: "medium", label: "medium" }] },
      { id: "serviceTier", label: "Service tier (next turn)", kind: "text", value: "flex" },
      { id: "permissionMode", label: "Approvals (next turn)", kind: "choice", value: "on-request", options: [{ value: "on-request", label: "on-request" }, { value: "never", label: "never" }] },
      { id: "compact", label: "Compact the context", kind: "action" },
    ],
    commands: [],
    chips: [],
  }

  test("the composer keeps one provider and thinking control without a print-line menu", async () => {
    const { view } = mount({ status: "idle", items: [], program: NEXT_TURN, statusLine: "thinking about the index" })
    await waitFor(() => expect(view.getByRole("button", { name: /Provider and model: .*gpt-5/ })).toBeDefined())
    expect(view.getAllByRole("button", { name: /Provider and model:/ })).toHaveLength(1)
    expect(view.getAllByRole("button", { name: "medium" })).toHaveLength(1)
    expect(view.queryByRole("button", { name: "Print line" })).toBeNull()
    expect(view.queryByRole("menu", { name: "More" })).toBeNull()
  })

  test("the model menu and the thinking popover wear the program's labels as their names", async () => {
    const { view } = mount({ status: "idle", items: [], program: NEXT_TURN })
    fireEvent.click(await view.findByRole("button", { name: /Provider and model: .*gpt-5/ }))
    await waitFor(() => expect(view.getByRole("menu", { name: "Model (next turn)" })).toBeDefined())
    expect(within(view.getByRole("menu", { name: "Model (next turn)" })).getByRole("menuitemradio", { name: /gpt-5-mini/ })).toBeDefined()
    fireEvent.keyDown(field(view), { key: "Escape" })
    fireEvent.click(view.getByRole("button", { name: "medium" }))
    await waitFor(() => expect(view.getByRole("dialog", { name: "Reasoning (next turn)" })).toBeDefined())
  })

  test("a running turn can set its current program's next-turn model", async () => {
    const configures: unknown[] = []
    const { view } = mount({ status: "running", items: [], program: NEXT_TURN }, {
      chat: { configure: async (_id, change) => { configures.push(change) } },
    })
    const trigger = await view.findByRole("button", { name: /Provider and model: .*gpt-5/ }) as HTMLButtonElement
    expect(trigger.disabled).toBe(false)
    fireEvent.click(trigger)
    const menu = await view.findByRole("menu", { name: "Model (next turn)" })
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /gpt-5-mini/ }))
    await waitFor(() => expect(configures).toEqual([{ setting: "model", value: "openai/gpt-5-mini" }]))
  })

  test("the active chat preloads its live catalog and opening reuses it", async () => {
    let reads = 0
    const { view } = mount({ status: "idle", items: [], program: NEXT_TURN }, {
      chat: { agentInfo: async () => {
        reads += 1
        return { models: { models: [
          { provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66 } },
          { provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5 } },
        ] } }
      } },
    })
    const open = async () => fireEvent.click(await view.findByRole("button", { name: /Provider and model: .*gpt-5/ }))
    await open()
    await waitFor(() => expect(within(view.getByRole("menu", { name: "Model (next turn)" })).getAllByRole("menuitemradio")).toHaveLength(2))
    const prefetched = reads
    fireEvent.keyDown(field(view), { key: "Escape" })
    await open()
    await turn()
    expect(reads).toBe(prefetched)
  })

  test("a resting conversation asks its owning program catalog and can choose a route for revive", async () => {
    const configured: unknown[] = []
    const { view } = mount({ status: "exited", items: [], program: {
      settings: [{ id: "model", label: "Model", kind: "text", value: "Kimi K3" }], commands: [], chips: [],
    } }, {
      alive: false,
      chat: {
        agentInfo: async () => ({ models: { models: [{ provider: "litellm", id: "moonshot/us/kimi-k3", name: "Kimi K3", cost: { input: 0.6, output: 2.4 } }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true } } }),
        configure: async (_id, change) => { configured.push(change) },
      },
    })
    fireEvent.click(await view.findByRole("button", { name: /Provider and model: .*Kimi K3/ }))
    const menu = await view.findByRole("menu", { name: "Model" })
    const row = await within(menu).findByRole("menuitemradio", { name: /Kimi K3/ })
    expect(row.textContent).toContain("litellm/moonshot/us")
    expect(row.textContent).toContain("$0.6 in · $2.4 out / 1M")
    expect(within(menu).getByRole("status").textContent).toBe("Catalog updated 2026-09-25 18:00 UTC · may be stale")
    fireEvent.click(row)
    await waitFor(() => expect(configured).toEqual([{ setting: "model", value: "litellm/moonshot/us/kimi-k3" }]))
  })

  test("a resting catalog failure is stated instead of an empty-inventory claim", async () => {
    const { view } = mount({ status: "exited", items: [], program: {
      settings: [{ id: "model", label: "Model", kind: "choice", value: "litellm/moonshot/us/kimi-k3", options: [{ value: "litellm/moonshot/us/kimi-k3", label: "Kimi K3" }] }], commands: [], chips: [],
    } }, { alive: false, chat: { agentInfo: async () => { throw new Error("private credential") } } })
    fireEvent.click(await view.findByRole("button", { name: /Provider and model: .*Kimi K3/ }))
    const menu = await view.findByRole("menu", { name: "Model" })
    await waitFor(() => expect(menu.textContent).toContain("Model catalog unavailable; retry shortly"))
    expect(within(menu).queryAllByRole("menuitemradio")).toHaveLength(0)
    expect(menu.textContent).not.toContain("private credential")
  })

  test("a retained catalog an older station still marks unselectable configures a resting session", async () => {
    const configured: unknown[] = []
    const { view } = mount({ status: "exited", items: [], program: { settings: [{ id: "model", label: "Model", kind: "text", value: "Kimi K3" }], commands: [], chips: [] } }, {
      alive: false,
      chat: { agentInfo: async () => ({ models: { models: [{ provider: "litellm", id: "moonshot/us/kimi-k3", name: "Kimi K3", cost: { input: 0.6, output: 2.4 } }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: false } } }),
        configure: async (_id, change) => { configured.push(change) } },
    })
    fireEvent.click(await view.findByRole("button", { name: /Provider and model: .*Kimi K3/ }))
    const menu = await view.findByRole("menu", { name: "Model" })
    const row = await within(menu).findByRole("menuitemradio", { name: /Kimi K3/ })
    expect(row.getAttribute("aria-disabled")).toBeNull()
    expect(within(menu).getByRole("status").textContent).toBe("Catalog updated 2026-09-25 18:00 UTC · may be stale")
    fireEvent.click(row)
    await waitFor(() => expect(configured).toEqual([{ setting: "model", value: "litellm/moonshot/us/kimi-k3" }]))
  })

  test("the print line shows an exhausted limit's account, kind, reset and reason, a warning's share quietly, and nothing without one", async () => {
    const exhausted = {
      window: "five_hour", resetsAt: surfaceIso(2 * HOUR + 10 * MINUTE), utilization: 1, exhausted: true, detail: "Claude Code's five_hour limit is reached.",
      kind: "individual spend limit", reason: "You've hit your individual spend limit", account: "work", meanwhile: { kind: "moved" as const, to: "Codex (personal)" },
    }
    const { view } = mount({ status: "idle", items: [], limit: exhausted })
    await ready(view)
    const line = () => view.container.querySelector("[data-print-line]")!
    await waitFor(() => expect(line().textContent).toMatch(/work · individual spend limit · frees .*\d{2}:\d{2}/))
    expect(line().textContent).toContain("You've hit your individual spend limit · moved to Codex (personal)")
    cleanup()

    const warned = mount({ status: "idle", items: [], limit: { window: "7_day", utilization: 0.82, exhausted: false, detail: "Codex's 7_day limit is 82% used." } }).view
    await ready(warned)
    await waitFor(() => expect(warned.container.querySelector("[data-print-line]")!.textContent).toContain("7-day limit 82% used"))
    cleanup()

    const quiet = mount({ status: "idle", items: [] }).view
    await ready(quiet)
    expect(quiet.container.querySelector("[data-usage-limit]")).toBeNull()
  })

  test("a program with no settings has no print-line menu", async () => {
    const { view } = mount({ status: "idle", items: [], program: { settings: [], commands: [], chips: [] } })
    await waitFor(() => expect(view.getByRole("button", { name: /Provider and model:/ })).toBeDefined())
    expect(view.queryByRole("button", { name: "Print line" })).toBeNull()
  })
})

test("a resting conversation can browse an unavailable target without an unsafe intermediate switch", async () => {
  const configures: unknown[] = []
  const programs = {
    currentProgram: "pi",
    programs: [
      { id: "pi", label: "Pi", state: "ready" as const, available: true },
      { id: "claude-code", label: "Claude Code", state: "ready" as const, available: true },
    ],
  }
  const { view } = mount({ status: "idle", items: [user("earlier words")] }, {
    alive: false,
    chat: { programs: async () => programs, configure: async (_id, change) => { configures.push(change) } },
  })
  await waitFor(() => expect(view.getByRole("button", { name: /Revive/ })).toBeDefined())
  const chooser = view.getByRole("button", { name: /Provider and model: pi/ }) as HTMLButtonElement
  expect(chooser.getAttribute("aria-disabled")).toBeNull()
  fireEvent.click(chooser)
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(menu).findByRole("tab", { name: "Claude Code" }))
  await waitFor(() => expect(menu.textContent).toContain("Model catalog unavailable for Claude Code."))
  expect(configures).toEqual([])
  expect(view.getByRole("button", { name: /Provider and model: pi/i })).toBeDefined()
  expect(field(view).value).toBe("")
})

test("an unavailable target offers no model or program switch", async () => {
  const configures: unknown[] = []
  const { view } = mount({ status: "idle", items: [] }, {
    chat: {
      programs: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "ready", available: true },
      ] }),
      agentInfo: async (_id, program) => ({ status: "unavailable", sourceProgram: program, models: { models: [] } }),
      configure: async (_id, change) => { configures.push(change) },
    },
  })
  fireEvent.click(await view.findByRole("button", { name: /Provider and model: pi/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(menu).findByRole("tab", { name: "Claude Code" }))
  expect(configures).toEqual([])
  await waitFor(() => expect(menu.textContent).toContain("Model catalog unavailable for Claude Code."))
  expect(within(menu).queryByRole("menuitemradio")).toBeNull()
  expect(within(menu).queryByRole("button", { name: /Use .*default model/ })).toBeNull()
  expect(configures).toEqual([])
})

test("an OpenCode session in a Pi station cannot set the station's Pi default model", async () => {
  const openCode = { settings: [{ id: "model", label: "Model", kind: "choice" as const, value: "opencode-go/gpt-5.6-luna", options: [{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }] }], commands: [], chips: [] }
  const { view } = mount({ status: "idle", items: [], program: openCode }, { agent: "pi", sessionProgram: "opencode" })
  fireEvent.click(await view.findByRole("button", { name: /Provider and model: opencode/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  expect(await within(menu).findByRole("menuitemradio", { name: /GPT 5.6 Luna/ })).toBeDefined()
  expect(within(menu).queryByRole("button", { name: /station's default/ })).toBeNull()
})

test("a Pi session in its Pi station retains the station-default star, which writes the station's agent override", async () => {
  const configured: unknown[] = []
  const { view } = mount({ status: "idle", items: [] }, { agent: "pi", configureStationDefaults: async (stationId, change) => { configured.push([stationId, change]) } })
  fireEvent.click(await view.findByRole("button", { name: /Provider and model: pi/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  expect(await within(menu).findByRole("menuitemradio", { name: /Kimi K3/ })).toBeDefined()
  fireEvent.click(within(menu).getByRole("button", { name: /Make Kimi K3 .*station's default/ }))
  await waitFor(() => expect(configured).toEqual([["workers", { agent: { program: "pi", model: { provider: "moonshot", modelId: "kimi-k3" } } }]]))
})

test("a refused model and program switch shows the controller's exact reason", async () => {
  const { view } = mount({ status: "idle", items: [] }, {
    chat: {
      programs: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "ready", available: true },
      ] }),
      agentInfo: async (_id, program) => ({ status: "ok", sourceProgram: program, models: { models: [{ value: "sonnet", label: "Sonnet 5" }] } }),
      configure: async () => { throw new Error("Claude Code is not signed in.") },
    },
  })
  fireEvent.click(await view.findByRole("button", { name: /Provider and model: pi/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(menu).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(menu).findByRole("menuitemradio", { name: /Sonnet 5/ }))
  await waitFor(() => expect(view.getAllByRole("status").map(row => row.textContent)).toContain("Claude Code is not signed in."))
  expect(view.queryByRole("dialog", { name: "Provider and model" })).toBeNull()
  expect(view.getByRole("button", { name: /Provider and model: pi/i })).toBeDefined()
})

test("choosing a model on another program tab sends one atomic catalogued configure", async () => {
  const configures: unknown[] = []
  const { view } = mount({ status: "idle", items: [] }, {
    chat: {
      programs: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "ready", available: true },
      ] }),
      agentInfo: async (_id, program) => program === "claude-code"
        ? { status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", label: "Sonnet 5" }] } }
        : { models: { models: [] } },
      configure: async (_id, change) => { configures.push(change) },
    },
  })
  fireEvent.click(await view.findByRole("button", { name: /Provider and model: pi/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(menu).findByRole("tab", { name: "Claude Code" }))
  expect(configures).toEqual([])
  fireEvent.click(await within(menu).findByRole("menuitemradio", { name: /Sonnet 5/ }))
  await waitFor(() => expect(configures).toEqual([{ setting: "program", value: "claude-code", targetModel: { value: "sonnet" } }]))
})

test("a resting Pi worker with no model name still opens its model catalog", async () => {
  const { view } = mount({ status: "exited", items: [], program: { settings: [], commands: [], chips: [] } }, {
    alive: false,
    chat: { agentInfo: async () => ({ models: { models: [{ provider: "litellm", id: "moonshot/us/kimi-k3", name: "Kimi K3" }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: false } } }) },
  })
  const trigger = await view.findByRole("button", { name: "Provider and model: pi, choose model" })
  fireEvent.click(trigger)
  const catalog = await view.findByRole("dialog", { name: "Provider and model" })
  expect(await within(catalog).findByRole("menuitemradio", { name: /Kimi K3/ })).toBeDefined()
})

test("a live conversation's chooser carries no waking hint", async () => {
  const programs = { currentProgram: "pi", programs: [{ id: "pi", label: "Pi", state: "ready" as const, available: true }] }
  const { view } = mount({ status: "idle", items: [], pendingRequests: [] }, { chat: { programs: async () => programs } })
  await ready(view)
  fireEvent.click(view.getByRole("button", { name: /Provider and model: pi/ }))
  const menu = await view.findByRole("dialog", { name: "Provider and model" })
  await within(menu).findByRole("tab", { name: "Pi" })
  expect(menu.textContent).not.toContain("Switching wakes")
})

describe("the program's control is its mark (Brian, 2026-09-23)", () => {
  const glance = (also: Record<string, unknown>) => {
    const root = session("s1")
    return { ...root, conversation: { ...root.conversation!, ...also } } as TendBoardSession
  }
  const line = async (view: ReturnType<typeof render>) => {
    const trigger = await waitFor(() => view.getByRole("button", { name: /Provider and model: Claude Code/ }))
    const toolbar = trigger.closest("[data-composer]") as HTMLElement
    expect(trigger.querySelector("svg[data-program-mark='claude-code'][data-mark='path']")).not.toBeNull()
    expect(trigger.getAttribute("title")).toBe("Claude Code · Opus 5")
    expect(trigger.textContent).toContain("Opus 5")
    expect(within(toolbar).getByText("high")).toBeDefined()
    expect(toolbar.textContent).not.toContain("Claude Code")
    expect(toolbar.textContent).not.toContain("claude-code")
    const marks = [...toolbar.querySelectorAll("button, [data-level-fact]")].map((each) => each.getAttribute("aria-label") ?? each.textContent)
    const at = (name: string) => marks.findIndex((entry) => entry === name)
    expect(at("Provider and model: Claude Code, Opus 5")).toBeLessThan(at("high"))
  }

  test("on the desktop the trigger, model and effort stand in the composer's line while the catalog preloads", async () => {
    let reads = 0
    const home = glance({ program: "claude-code", programLabel: "Claude Code", model: "anthropic/Opus 5", thinkingLevel: "high" })
    const client = createFakeTendClient(
      { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
      { chat: { ...chatPort({ status: "idle", items: [], program: { settings: [], commands: [], chips: [] } }, { prompts: [], responses: [], forks: [], aborts: 0 }), programs: async () => { reads += 1; return { currentProgram: "claude-code", programs: [] } } }, sessions: { ...neverVerbs, send: async () => {}, revive: async () => {} } },
    )
    const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
    await line(view)
    expect(reads).toBe(1)
  })

  test("on the phone the same line stands in the composer's print line", async () => {
    setScreenWidth(390)
    try {
      const home = glance({ program: "claude-code", programLabel: "Claude Code", model: "anthropic/Opus 5", thinkingLevel: "high" })
      const client = createFakeTendClient(
        { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
        { chat: chatPort({ status: "idle", items: [], program: { settings: [], commands: [], chips: [] } }, { prompts: [], responses: [], forks: [], aborts: 0 }), sessions: { ...neverVerbs, send: async () => {}, revive: async () => {} } },
      )
      const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
      await line(view)
      expect(view.container.querySelector("[data-phone-composer] [data-print-line] [data-provider-control]")).not.toBeNull()
    } finally {
      setScreenWidth(1440)
    }
  })

  test("a pinned conversation shows the ladder it is pinned to beside its provider, and Unpin gives it back", async () => {
    const unpinned: string[] = []
    const home = glance({ program: "pi", programLabel: "Pi", pinned: { ladder: "us-only" } })
    const client = createFakeTendClient(
      { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
      { chat: chatPort({ status: "idle", items: [] }, { prompts: [], responses: [], forks: [], aborts: 0 }), sessions: { ...neverVerbs, send: async () => {}, revive: async () => {}, unpin: async (id) => { unpinned.push(id) } } },
    )
    const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
    expect(await view.findByText("Pinned to us-only")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Unpin" }))
    await waitFor(() => expect(unpinned).toEqual([home.id]))
  })

  test("an authored program's own mark is drawn from the glance", async () => {
    const d = "M12 2 22 22H2z"
    const home = glance({ program: "acme", programLabel: "Acme agent", programIcon: d })
    const client = createFakeTendClient(
      { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
      { chat: chatPort({ status: "idle", items: [] }, { prompts: [], responses: [], forks: [], aborts: 0 }), sessions: { ...neverVerbs, send: async () => {}, revive: async () => {} } },
    )
    const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
    const trigger = await waitFor(() => view.getByRole("button", { name: /Provider and model: Acme agent/ }))
    expect(trigger.querySelector("path")?.getAttribute("d")).toBe(d)
  })

  test("a description that lists models and names none leaves the glance's model and effort on the line: the renderer reads the snapshot and drops nothing the daemon put there", async () => {
    const home = glance({ program: "claude-code", programLabel: "Claude Code", model: "anthropic/Opus 5", thinkingLevel: "high" })
    const listing: ProgramDescription = {
      settings: [{ id: "model", label: "Model", kind: "choice", worn: true, options: [{ value: "sonnet", label: "Sonnet" }, { value: "opus", label: "Opus" }] }],
      commands: [],
      chips: [],
    }
    const client = createFakeTendClient(
      { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
      { chat: chatPort({ status: "idle", items: [], program: listing }, { prompts: [], responses: [], forks: [], aborts: 0 }), sessions: { ...neverVerbs, send: async () => {}, revive: async () => {} } },
    )
    const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
    await line(view)
    await waitFor(() => expect(view.getByRole("button", { name: /Provider and model: Claude Code, Opus 5/ })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: /Provider and model: Claude Code, Opus 5/ }))
    expect(await view.findByText("Sonnet")).toBeDefined()
  })

  test.each([1440, 390])("a choice effort — pi's — is a press from first paint, before the program has described itself, and the same press once it has, on a %dpx screen", async (width) => {
    setScreenWidth(width)
    try {
      let release: () => void = () => {}
      const home = glance({ model: "moonshot/Kimi K2", thinkingLevel: "high" })
      const port = chatPort({ status: "idle", items: [] }, { prompts: [], responses: [], forks: [], aborts: 0 })
      const client = createFakeTendClient(
        { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: boardSnapshot({ revision: 1, stations: [boardStation()] }) },
        {
          chat: {
            ...port,
            subscribe: (_id, handlers) => {
              release = () => {
                handlers.onLine({ kind: "hello", epoch: 1 })
                handlers.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, program: KIMI, deliveries: ["queue", "steer"] as const, draft: "", status: "idle", items: [] } })
              }
              return () => {}
            },
          },
          sessions: { ...neverVerbs, send: async () => {}, revive: async () => {} },
        },
      )
      const view = render(<SessionSurface client={client} session={home} station={boardStation()} sessions={new Map([[home.id, home]])} />)
      const trigger = await waitFor(() => view.getByRole("button", { name: /Provider and model: pi/ }))
      const toolbar = trigger.closest("[data-composer]") as HTMLElement
      expect(within(toolbar).getByRole("button", { name: /Provider and model: .*Kimi K2/ })).toBeDefined()
      const press = within(toolbar).getByRole("button", { name: "high" })
      expect(toolbar.querySelector("[data-level-fact]")).toBeNull()
      const spoken = () => view.getAllByRole("status").map((region) => region.textContent).join("\n")
      fireEvent.click(press)
      expect(view.queryByRole("dialog")).toBeNull()
      await waitFor(() => expect(spoken()).toContain("The program has not described its effort yet."))
      fireEvent.input(field(view), { target: { value: "/effort" } })
      fireEvent.keyDown(field(view), { key: "Enter" })
      fireEvent.keyDown(field(view), { key: "Enter" })
      expect(view.queryByRole("dialog")).toBeNull()
      expect(spoken()).not.toContain("fact of the launch")
      act(() => release())
      await waitFor(() => expect(within(toolbar).getByRole("button", { name: /Provider and model: .*Kimi K3/ })).toBeDefined())
      expect(within(toolbar).getByRole("button", { name: "high" })).toBe(press)
      expect(toolbar.querySelector("[data-level-fact]")).toBeNull()
      fireEvent.click(press)
      const picker = await view.findByRole("dialog", { name: "Thinking" })
      expect(picker.textContent).toContain("low")
    } finally {
      setScreenWidth(1440)
    }
  })

  const oneTrigger = (view: ReturnType<typeof render>) => {
    expect(view.getAllByRole("button", { name: /Provider and model: pi/ })).toHaveLength(1)
    expect(view.container.querySelectorAll("[data-provider-control]")).toHaveLength(1)
  }

  test("on the phone the drawer keeps the control on a line of its own above the pill, without a print line", async () => {
    setScreenWidth(390)
    try {
      const { view } = mount({ status: "idle", items: [] }, { drawer: { open: true, onToggle: () => {} } })
      await waitFor(() => expect(view.getByRole("textbox", { name: "Message" })).toBeDefined())
      expect(view.container.querySelector("[data-print-line]")).toBeNull()
      expect(view.container.querySelector("[data-provider-line] [data-provider-control]")).not.toBeNull()
      oneTrigger(view)
    } finally {
      setScreenWidth(1440)
    }
  })

  test("on the phone an authored Footer that replaces or hides the print line leaves the control standing, once", async () => {
    setScreenWidth(390)
    try {
      const silent = mount({ status: "idle", items: [] }, { presentation: { Footer: () => <div>Authored footer</div> } })
      await waitFor(() => expect(silent.view.getByText("Authored footer")).toBeDefined())
      expect(silent.view.container.querySelector("[data-provider-line] [data-provider-control]")).not.toBeNull()
      oneTrigger(silent.view)
      cleanup()
      const redrawn = mount({ status: "idle", items: [] }, { presentation: { Footer: (facts) => <div data-authored=""><DefaultConversationFooter {...facts} /></div> } })
      await waitFor(() => expect(redrawn.view.container.querySelector("[data-authored] [data-print-line] [data-provider-control]")).not.toBeNull())
      expect(redrawn.view.container.querySelector("[data-provider-line]")).toBeNull()
      oneTrigger(redrawn.view)
      cleanup()
      const hidden = mount({ status: "idle", items: [] }, { presentation: { Footer: null } })
      await waitFor(() => expect(hidden.view.getByRole("textbox", { name: "Message" })).toBeDefined())
      expect(hidden.view.container.querySelector("[data-print-line]")).toBeNull()
      oneTrigger(hidden.view)
    } finally {
      setScreenWidth(1440)
    }
  })

  test("while controls are deferred over the view budget the catalog trigger remains reachable", async () => {
    const snapshot = paged(20, 30)
    const { view } = mount({ ...snapshot, draft: "", page: { ...snapshot.page, details: [{ field: "draft", content: { id: "draft-ref", byteLength: 200000 } }] } })
    await view.findByText(/Conversation controls are unavailable/)
    expect(view.queryByRole("textbox", { name: "Message" })).toBeNull()
    expect(view.container.querySelector("[data-provider-line] [data-provider-control]")).not.toBeNull()
    oneTrigger(view)
  })
})

describe("the phone's sheets (UX-20)", () => {
  afterEach(() => setScreenWidth(1440))
  const tap = (element: Element) => {
    fireEvent.pointerDown(element, { pointerType: "touch", isPrimary: true })
    fireEvent.click(element)
  }
  const sheet = () => document.querySelector("[data-menu-sheet]") as HTMLElement | null

  test("a tap on a child card's ⋯ sheet row opens the child beside, instead of dismissing the sheet", async () => {
    setScreenWidth(390)
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: surfaceIso(-14 * MINUTE) },
      ],
    }
    const opened: string[] = []
    const { view } = mount(
      { status: "running", messages: [{ role: "user", content: "split the work" }] },
      { draw, also: [{ ...session("c1"), displayName: "rank the boxes" }], onOpenSession: (id, how) => opened.push(`${id}:${how}`) },
    )
    const card = await waitFor(() => {
      const found = view.container.querySelector("[data-subagent='rank the boxes']")
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    fireEvent.click(within(card).getByRole("button", { name: "More" }))
    const rows = sheet()
    expect(rows).not.toBeNull()
    expect(view.container.contains(rows)).toBe(false)
    expect(rows!.getAttribute("aria-label")).toBe("rank the boxes")
    tap(within(rows!).getByRole("menuitem", { name: "Open beside" }))
    expect(opened).toEqual(["c1:beside"])
    expect(sheet()).toBeNull()
  })

  test("the phone print line keeps the composer controls without a ⋯ sheet", async () => {
    setScreenWidth(390)
    const { view } = mount({ status: "idle", revision: 1, items: [], statusLine: "lsp: 2 servers" })
    await ready(view)
    expect(view.getAllByRole("button", { name: /Provider and model:/ })).toHaveLength(1)
    expect(view.getAllByRole("button", { name: "high" })).toHaveLength(1)
    expect(view.queryByRole("button", { name: "Print line" })).toBeNull()
    expect(sheet()).toBeNull()
  })
})

describe("sending while files are still attaching", () => {
  type Uploaded = import("../../../protocol/src/client").TendUploadedFile
  const fileRef = (name: string): Uploaded => ({ type: "file", machine: "dev-brian", id: `id-${name}`, name, mimeType: "text/plain", sizeBytes: 3 })
  const uploadsByName = () => {
    const calls: string[] = []
    const waiting = new Map<string, ReturnType<typeof Promise.withResolvers<Uploaded>>>()
    const machineFiles: TendMachineFilesPort = {
      upload: (_machine, upload) => {
        calls.push(upload.name)
        const held = Promise.withResolvers<Uploaded>()
        waiting.set(upload.name, held)
        return held.promise
      },
      discard: async () => {},
    }
    const settle = async (name: string, how: "resolve" | "reject") => {
      await act(async () => {
        const held = waiting.get(name)!
        if (how === "resolve") held.resolve(fileRef(name))
        else held.reject(new Error("The machine refused the file."))
        await Promise.resolve()
      })
    }
    return { calls, machineFiles, settle }
  }
  const attachFile = (view: ReturnType<typeof render>, ...names: string[]) =>
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: names.map(name => new File(["abc"], name, { type: "text/plain" })) } })

  test("Send with an upload in flight clears the draft at once, shows the message as sending, and delivers it with the file once attached", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: uploads.machineFiles })
    await ready(view)
    attachFile(view, "notes.txt")
    fireEvent.input(field(view), { target: { value: "read this" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(field(view).value).toBe("")
    expect(view.getByText("read this")).toBeDefined()
    expect(view.getByRole("status", { name: "Attaching notes.txt" })).toBeDefined()
    expect(view.queryByText("A file is still attaching — one moment.")).toBeNull()
    expect(spoken.prompts).toHaveLength(0)
    await uploads.settle("notes.txt", "resolve")
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "read this", attachments: [fileRef("notes.txt")], delivery: "steer", recall: "read this" }]))
    expect(view.queryByRole("status", { name: "Attaching notes.txt" })).toBeNull()
    expect(view.getAllByText("read this")).toHaveLength(1)
  })

  test("the send waits for every upload in flight and carries the files already attached", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: uploads.machineFiles })
    await ready(view)
    attachFile(view, "done.txt")
    await uploads.settle("done.txt", "resolve")
    await view.findByText("done.txt · 1kb")
    attachFile(view, "a.txt")
    attachFile(view, "b.txt")
    fireEvent.input(field(view), { target: { value: "three files" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await uploads.settle("b.txt", "resolve")
    expect(spoken.prompts).toHaveLength(0)
    expect(view.getByRole("status", { name: "Attaching a.txt" })).toBeDefined()
    await uploads.settle("a.txt", "resolve")
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "three files", attachments: [fileRef("done.txt"), fileRef("a.txt"), fileRef("b.txt")], delivery: "steer", recall: "three files" }]))
  })

  test("a failed upload marks its file; Send without it sends the words and the other files", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: uploads.machineFiles })
    await ready(view)
    attachFile(view, "good.txt", "bad.txt")
    fireEvent.input(field(view), { target: { value: "both please" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await uploads.settle("good.txt", "resolve")
    await uploads.settle("bad.txt", "reject")
    await view.findByText(/“bad\.txt” did not attach/)
    expect(spoken.prompts).toHaveLength(0)
    fireEvent.click(view.getByRole("button", { name: "Send without it" }))
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "both please", attachments: [fileRef("good.txt")], delivery: "steer", recall: "both please" }]))
    expect(view.queryByText(/did not attach/)).toBeNull()
  })

  test("Retry uploads the failed file again, then sends with every file", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: uploads.machineFiles })
    await ready(view)
    attachFile(view, "bad.txt")
    fireEvent.input(field(view), { target: { value: "try again" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await uploads.settle("bad.txt", "reject")
    fireEvent.click(await view.findByRole("button", { name: "Retry" }))
    expect(uploads.calls).toEqual(["bad.txt", "bad.txt"])
    expect(view.getByRole("status", { name: "Attaching bad.txt" })).toBeDefined()
    expect(spoken.prompts).toHaveLength(0)
    await uploads.settle("bad.txt", "resolve")
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "try again", attachments: [fileRef("bad.txt")], delivery: "steer", recall: "try again" }]))
  })

  test("deleting a failed message puts its words back into an empty draft, and never over a newer one", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "idle", messages: [] }, { machineFiles: uploads.machineFiles })
    await ready(view)
    attachFile(view, "bad.txt")
    fireEvent.input(field(view), { target: { value: "keep these words" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await uploads.settle("bad.txt", "reject")
    fireEvent.click(await view.findByRole("button", { name: "Delete" }))
    expect(view.queryByText(/did not attach/)).toBeNull()
    expect(field(view).value).toBe("keep these words")
    expect(spoken.prompts).toHaveLength(0)

    attachFile(view, "worse.txt")
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    fireEvent.input(field(view), { target: { value: "a newer thought" } })
    await uploads.settle("worse.txt", "reject")
    fireEvent.click(await view.findByRole("button", { name: "Delete" }))
    expect(field(view).value).toBe("a newer thought")
  })

  test("a follow-up with an upload in flight is queued once the file is attached", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "running", items: [user("go")] }, { machineFiles: uploads.machineFiles })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    attachFile(view, "later.txt")
    fireEvent.input(field(view), { target: { value: "after this" } })
    fireEvent.keyDown(field(view), { key: "Tab" })
    expect(field(view).value).toBe("")
    expect(view.getByRole("status", { name: "Attaching later.txt" })).toBeDefined()
    expect(spoken.prompts).toHaveLength(0)
    await uploads.settle("later.txt", "resolve")
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "after this", attachments: [fileRef("later.txt")], delivery: "queue", recall: "after this" }]))
  })

  test("answering an input keeps the text-only rule, even while a file is attaching", async () => {
    const uploads = uploadsByName()
    const { view, spoken } = mount({ status: "running", items: [user("go")], pendingRequests: [{ requestId: "q1", kind: "text", title: "Which branch?" }] }, { machineFiles: uploads.machineFiles })
    await waitFor(() => expect(view.getByText(/Answering: Which branch/)).toBeDefined())
    attachFile(view, "notes.txt")
    fireEvent.input(field(view), { target: { value: "main" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await view.findByText("This answer accepts text only. Remove the attachments before answering.")
    expect(field(view).value).toBe("main")
    expect(spoken.responses).toEqual([])
    expect(spoken.prompts).toEqual([])
  })
})
