import { PiConversationToolBody } from "../../../../examples/ui/conversation-pi"
import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
/**
 * The session surface, driven the way a hand drives it (h12 flow 4): Enter
 * sends, ⇧Enter breaks the line, Tab queues only while a run is live, an
 * ask is answered by pressing its card (or ↓ ↵), the placeholder follows
 * the rule, a resting session shows Revive where the composer was, the
 * fork pencil hands the words back, and a delegated child prints where it
 * happened.
 */

import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { DefaultConversationFooter, type ConversationPresentation, type ConversationFooterProps } from "../../../kit/src/conversation"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendChatPort, type TendMachineFilesPort } from "../../../protocol/src/client"
import { installExternalLinkPort } from "../platform/external-links"
import { installMachineFileLinkPort } from "../platform/machine-file-links"
import { secretAskPlaceholder } from "../../../protocol/src/wire-vocabulary"
import { SessionSurface } from "./SessionSurface"
import { FREEFORM_SENTINEL } from "./option-cards"
import { ClockContext, makeMinuteClock, MINUTE_MS, type Clock } from "../shell/clock"
import { manualTimers } from "../shell/manual-timers.test-support"

afterEach(() => {
  cleanup()
  installMachineFileLinkPort()
})

const session = (id: string, alive = true, machine = "dev-brian"): TendBoardSession => ({
  id,
  displayName: "Extract Sprint",
  alive,
  machine,
  terminal: "pi",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
})

const context = (draw: unknown = null): TendBoardStation => presentFixtureContext({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw,
  view: null,
  pendingVersion: null,
  sessions: [session("s1")],
  frame: null,
})

type Snapshot = Record<string, unknown>
type StreamHandlers = Parameters<TendChatPort["subscribe"]>[1]

/** A stream that says hello and snapshots once; the verbs are recorded. */
/** The stream's subscribers, so a test can push a later snapshot. */
let pushSnapshot: (id: string, state: Snapshot) => void = () => {}
let pushProgress: (id: string, revision: number, event: Snapshot) => void = () => {}
let pushLine: (id: string, line: Parameters<StreamHandlers["onLine"]>[0]) => void = () => {}

const chatPort = (snapshot: Snapshot, spoken: { prompts: unknown[]; responses: unknown[]; forks: string[]; aborts: number }, byId: Readonly<Record<string, Snapshot>> = {}): TendChatPort => {
  const drafts = new Map<string, string>()
  const subscribers = new Set<{ readonly id: string; readonly handlers: StreamHandlers }>()
  pushSnapshot = (id, state) => {
    for (const subscriber of subscribers) {
      if (subscriber.id === id) subscriber.handlers.onLine({ kind: "snapshot", state: { epoch: 1, model: { name: "Kimi K3" }, thinkingLevel: "high", draft: "", ...state } })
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
      model: { name: "Kimi K3" },
      thinkingLevel: "high",
      ...base,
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
    /* The words as spoken; the invocation id is the transport's own key. */
    prompt: async (_id, { invocationId: _invocationId, ...input }) => {
      spoken.prompts.push(input)
    },
    fork: async (_id, entryId) => {
      spoken.forks.push(entryId)
      return { cancelled: false, text: "the original words\n\n[tend board]\nrect a" }
    },
    abort: async () => {
      spoken.aborts += 1
    },
    respond: async (_id, requestId, response) => {
      if (response !== null && typeof response === "object" && "value" in response && response.value === "refuse me") throw new Error("the daemon said no")
      spoken.responses.push({ requestId, response })
    },
    configure: async () => {},
    agentInfo: async () => ({ commands: { commands: [] }, models: { models: [] }, thinkingLevels: { levels: ["low", "high"] } }),
  }
}

const mount = (snapshot: Snapshot, options: { presentation?: ConversationPresentation; machineFiles?: TendMachineFilesPort; transcript?: TendChatPort["transcript"]; chat?: Partial<TendChatPort>; alive?: boolean; draw?: unknown; byId?: Readonly<Record<string, Snapshot>>; also?: readonly TendBoardSession[]; onOpenSession?: (id: string, how: string) => void; drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }; machine?: string; sshHost?: string; clock?: Clock; head?: ReactNode; composerLead?: ReactNode; revive?: () => Promise<void> } = {}) => {
  const spoken = { prompts: [] as unknown[], responses: [] as unknown[], forks: [] as string[], aborts: 0, revives: 0, mails: [] as unknown[] }
  const client = createFakeTendClient(
    { status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp" }, snapshot: { revision: 1, contexts: [context(options.draw)] } },
    { ...(options.machineFiles ? { machineFiles: options.machineFiles } : {}), chat: { ...chatPort(snapshot, spoken, options.byId), ...options.chat, ...(options.transcript ? { transcript: options.transcript } : {}) }, sessions: { ...neverVerbs, send: async (...input) => { spoken.mails.push(input) }, revive: async () => { spoken.revives += 1; await options.revive?.() } } },
  )
  /* A pinned stamp by default; a test that watches the ages move hands the
     shell's clock instead and lets the surface read its tick. */
  const surface = (
    <SessionSurface presentation={options.presentation} client={client} session={session("s1", options.alive, options.machine)} context={context(options.draw)} sessions={new Map([session("s1", options.alive, options.machine), ...(options.also ?? [])].map((entry) => [entry.id, entry]))} {...(options.clock === undefined ? { now: () => Date.parse("2026-09-03T12:00:00Z") } : {})} {...(options.onOpenSession === undefined ? {} : { onOpenSession: options.onOpenSession })} {...(options.drawer === undefined ? {} : { drawer: options.drawer })} {...(options.sshHost === undefined ? {} : { sshHost: options.sshHost })} {...(options.head === undefined ? {} : { head: options.head })} {...(options.composerLead === undefined ? {} : { composerLead: options.composerLead })} />
  )
  const view = render(
    options.clock === undefined ? surface : <ClockContext.Provider value={options.clock}>{surface}</ClockContext.Provider>,
  )
  return { view, spoken, client }
}

const neverVerbs = {
  kill: async () => {},
  revive: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, skipped: 0 }),
  desk: async () => {},
  rename: async () => {},
  send: async () => {},
  messages: async (_id: string, afterRevision: number) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
}

const field = (view: ReturnType<typeof render>) => view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
const ready = (view: ReturnType<typeof render>) => waitFor(() => expect(view.getByRole("button", { name: "Kimi K3" })).toBeDefined())
/** One turn of the event loop: every continuation of a promise that has
 *  already settled has run, and nothing still waiting has. What a
 *  "nothing more happens" assertion stands on. */
const turn = () => act(async () => { await new Promise<void>((resolve) => setImmediate(resolve)) })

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
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "read this", attachments: [attachment] }]))
  })

  test("dragging something that is not a file stands no target", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    fireEvent.dragEnter(surfaceOf(view), { dataTransfer: { types: ["text/plain"], files: [] } })
    expect(view.queryByText("Drop to attach")).toBeNull()
  })
})

describe("the composer", () => {
  test("a failed send says Retrying… with its reason and lands on the transcript's echo, while a newer draft stays editable", async () => {
    const delivery = Promise.withResolvers<void>()
    let sends = 0
    const { view } = mount({ status: "idle", messages: [] }, {
      chat: { prompt: () => { sends += 1; return delivery.promise } },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "first message" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(document.activeElement).toBe(field(view))
    fireEvent.input(field(view), { target: { value: "my next thought" } })
    delivery.reject(new Error('The machine "dev-brian" is unreachable.'))
    await waitFor(() => expect(view.getByText("Retrying…")).toBeDefined())
    expect(view.getByText('The machine "dev-brian" is unreachable.')).toBeDefined()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(field(view).value).toBe("my next thought")
    act(() => pushProgress("s1", 2, { type: "message_end", message: { role: "user", content: "first message" } }))
    await waitFor(() => expect(view.queryByText("Retrying…")).toBeNull())
    expect(view.getAllByText("first message")).toHaveLength(1)
    expect(sends).toBe(1)
    expect(field(view).value).toBe("my next thought")
  })

  test("a send the daemon took but a restart may have lost stands as Not delivered; Retry sends the same words under the same id", async () => {
    const inputs: Parameters<TendChatPort["prompt"]>[1][] = []
    const { view } = mount({ status: "idle", messages: [] }, {
      chat: { prompt: async (_id, input) => { inputs.push(input) } },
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

  test("Send clears and displays the words together; a delayed draft echo cannot refill the input", async () => {
    const delivery = Promise.withResolvers<void>()
    const saved = Promise.withResolvers<void>()
    const drafts: string[] = []
    const { view } = mount({ status: "idle", messages: [] }, {
      chat: { prompt: () => delivery.promise, draft: async (_id, text) => { drafts.push(text); await saved.promise } },
    })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "Please check the tests" } })
    await waitFor(() => expect(drafts).toContain("Please check the tests"))
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(field(view).value).toBe("")
    expect(view.getByText("Please check the tests")).toBeDefined()
    expect(view.getByText("Sending…")).toBeDefined()
    pushSnapshot("s1", { revision: 2, status: "idle", messages: [], draft: "Please check the tests" })
    await turn()
    expect(field(view).value).toBe("")
    expect(view.getByText("Please check the tests")).toBeDefined()
    saved.resolve()
    delivery.resolve()
  })

  test("a late send error never puts confirmed words back into the composer", async () => {
    const delivery = Promise.withResolvers<void>()
    const { view } = mount({ status: "idle", messages: [] }, { chat: { prompt: () => delivery.promise } })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "already sent" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    pushSnapshot("s1", { revision: 2, status: "running", messages: [{ role: "user", content: "already sent" }] })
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
      messages: [],
      draft: "continued elsewhere",
    })

    await waitFor(() => expect(field(view).value).toBe("continued elsewhere"))
  })

  test("an unfinished draft survives leaving and reopening the conversation", async () => {
    const first = mount({ status: "idle", messages: [] })
    await ready(first.view)
    fireEvent.input(field(first.view), { target: { value: "keep this thought" } })

    first.view.unmount()
    const reopened = render(
      <SessionSurface
        client={first.client}
        session={session("s1")}
        context={context()}
        sessions={new Map([["s1", session("s1")]])}
        now={() => Date.parse("2026-09-03T12:00:00Z")}
      />,
    )

    await waitFor(() => expect(field(reopened).value).toBe("keep this thought"))
  })

  test("Enter sends; ⇧Enter does not; the placeholder is Message…", async () => {
    const { view, spoken } = mount({ status: "idle", messages: [] })
    await ready(view)
    const box = field(view)
    expect(box.placeholder).toBe("Message…")
    fireEvent.input(box, { target: { value: "hello" } })
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true })
    expect(spoken.prompts).toEqual([])
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "hello" }]))
    expect(box.value).toBe("")
  })

  test("/model and /effort stay beside the chips (ledger 60): they open the model menu and the thinking popover, never a prompt", async () => {
    const { view, spoken } = mount({ status: "idle", messages: [] })
    await ready(view)
    const box = field(view)
    /* The '/' rows list them; the first Enter completes the row, the
       second runs it. */
    fireEvent.input(box, { target: { value: "/model" } })
    expect(view.getByRole("option", { name: /^\/model/ })).toBeDefined()
    fireEvent.keyDown(box, { key: "Enter" })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("menu", { name: "Model" })).toBeDefined())
    fireEvent.keyDown(box, { key: "Escape" })
    fireEvent.input(box, { target: { value: "/effort" } })
    fireEvent.keyDown(box, { key: "Enter" })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("dialog", { name: "Thinking level" })).toBeDefined())
    expect(spoken.prompts).toEqual([])
  })

  test("the command picker prints which guidance the process registered — honestly none here, never the default", async () => {
    const { view } = mount({ status: "idle", messages: [] })
    await ready(view)
    fireEvent.input(field(view), { target: { value: "/" } })
    const picker = view.getByRole("listbox", { name: "Commands" })
    await waitFor(() => expect(within(picker).getByTestId("guidance-fact").textContent).toContain("No skill guidance is registered"))
    expect(within(picker).queryByRole("option", { name: /guidance/ })).toBeNull()
  })

  test("Tab queues the draft as a follow-up only while a run is live; idle it does nothing", async () => {
    const live = mount({ status: "running", messages: [{ role: "user", content: "go" }] })
    await waitFor(() => expect(live.view.getByRole("button", { name: "Stop" })).toBeDefined())
    fireEvent.input(field(live.view), { target: { value: "later" } })
    fireEvent.keyDown(field(live.view), { key: "Tab" })
    await waitFor(() => expect(live.spoken.prompts).toEqual([{ message: "later", mode: "followUp" }]))
    /* The queued row prints under the live work with its caption (no chip). */
    await waitFor(() => expect(live.view.getByText("Queued…")).toBeDefined())
    cleanup()

    const idle = mount({ status: "idle", messages: [] })
    await ready(idle.view)
    fireEvent.input(field(idle.view), { target: { value: "now" } })
    fireEvent.keyDown(field(idle.view), { key: "Tab" })
    expect(idle.spoken.prompts).toEqual([])
    expect(field(idle.view).value).toBe("now")
  })

  test("Esc aborts a live run from the composer; the stop mark stands in for send", async () => {
    const { view, spoken } = mount({ status: "running", messages: [] })
    await waitFor(() => expect(view.getByRole("button", { name: "Stop" })).toBeDefined())
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.keyDown(field(view), { key: "Escape" })
    await waitFor(() => expect(spoken.aborts).toBe(1))
  })
})

describe("an ask as option cards", () => {
  const ask = {
    status: "idle",
    messages: [{ role: "assistant", content: [{ type: "text", text: "Pick one." }] }],
    pendingRequests: [{ id: "r1", method: "select", options: ["Emit only — ~1 day", "Emit + deliver — ~3 days"], default: "Emit only — ~1 day" }],
  }

  test("the card is the answer; the chosen card keeps its ring and the other fades; the placeholder says so", async () => {
    const { view, spoken } = mount(ask)
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    expect(field(view).placeholder).toBe("Answer, or steer…")
    expect(view.getByText("lean")).toBeDefined()
    fireEvent.click(view.getAllByRole("radio")[1]!)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", response: { value: "Emit + deliver — ~3 days" } }]))
    await waitFor(() => expect(view.getAllByRole("radio")[1]!.getAttribute("aria-checked")).toBe("true"))
    expect(view.getAllByRole("radio")[0]!.className).toContain("opacity-60")
    expect(field(view).placeholder).toBe("Message…")
  })

  test("a refused answer leaves the ask open and toasts", async () => {
    const { view, spoken } = mount({ ...ask, pendingRequests: [{ id: "r2", method: "select", options: ["refuse me", "other"] }] })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.click(view.getAllByRole("radio")[0]!)
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("the daemon said no"))
    expect(spoken.responses).toEqual([])
    expect(view.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("false")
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
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", response: { value: "Emit only — ~1 day" } }]))
  })
})

describe("the transcript", () => {
  /* prs audit B4.b: a returned lane's desk showed Revive where the composer
     was; Brian's words waited on a click he did not connect to sending. The
     composer stays; a send wakes the session and delivers once it is up. */
  test("a resting session keeps its transcript, its Revive press AND its composer; a send wakes the session, then delivers the words as an ordinary prompt", async () => {
    const { view, spoken } = mount({ status: "idle", messages: [{ role: "user", content: "earlier words" }] }, { alive: false })
    await waitFor(() => expect(view.getByRole("button", { name: /Revive/ })).toBeDefined())
    fireEvent.input(field(view), { target: { value: "one more thing" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: "one more thing" }]))
    expect(spoken.revives).toBe(1)
    expect(view.getByRole("button", { name: "Reviving…" })).toBeDefined()
  })

  test("a refused wake hands the words back to the composer and says why", async () => {
    const { view, spoken } = mount({ status: "idle", messages: [] }, { alive: false, revive: async () => { throw new Error("the machine is unreachable") } })
    await waitFor(() => expect(view.getByRole("button", { name: /Revive/ })).toBeDefined())
    fireEvent.input(field(view), { target: { value: "one more thing" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(view.getByText("the machine is unreachable")).toBeDefined())
    expect(spoken.prompts).toEqual([])
    expect(field(view).value).toBe("one more thing")
    expect(view.getByRole("button", { name: "Revive" })).toBeDefined()
  })

  test("the fork pencil on a user turn hands the original words back to the composer", async () => {
    const { view, spoken } = mount({
      status: "idle",
      messages: [{ role: "user", content: "the original words" }, { role: "assistant", content: [{ type: "text", text: "ok" }] }],
      messageEntryIds: ["e1", null],
      forkMessages: [{ entryId: "e1", text: "the original words" }],
    })
    await waitFor(() => expect(view.getByRole("button", { name: "Fork from here" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Fork from here" }))
    await waitFor(() => expect(spoken.forks).toEqual(["e1"]))
    await waitFor(() => expect(field(view).value).toBe("the original words"))
  })

  test("a delegated child prints as a card at the transcript's end: state chip, goal, age, last line; the click opens it like a row", async () => {
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
        { slot: "d", sessionId: "c2", supervisor: "s1", goal: "scope THE-4335", state: "running", createdAt: "2026-09-03T11:19:00Z" },
      ],
    }
    const opened: string[] = []
    const { view } = mount(
      {
        status: "running",
        messages: [
          { role: "user", content: "split the work" },
          { role: "assistant", content: [{ type: "toolCall", id: "t1", name: "tend", arguments: { command: "actions.workers.delegate", input: { goal: "rank the boxes" } } }], stopReason: "toolUse" },
          { role: "toolResult", toolCallId: "t1", toolName: "tend", content: [{ type: "text", text: JSON.stringify({ slot: "c" }) }] },
          { role: "assistant", content: [{ type: "text", text: "Delegated." }] },
        ],
      },
      {
        draw,
        also: [
          { ...session("c1"), displayName: "rank the boxes", subtitle: "Ranked separately", conversation: { ...session("c1").conversation!, status: "running", model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "ranking by project now" } },
          /* A needs-you child: the hand narrates something else, the card
             prints the QUESTION (ledger 127). */
          { ...session("c2"), displayName: "scope THE-4335", conversation: { ...session("c2").conversation!, status: "waiting", pendingRequests: 1, model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "MCP: 0/3 servers", question: "two scopes for THE-4335 — which one?" } },
        ],
        onOpenSession: (id, how) => opened.push(`${id}:${how}`),
      },
    )
    const card = await waitFor(() => view.container.querySelector("[data-subagent='rank the boxes']") as HTMLElement)
    /* At rest: the dot alone says working (the word is on its desk, v4 §4),
       the goal, the model chip, the age, the last line in sans — no steer
       line, no small view (G22b). */
    expect(card.querySelector("[data-state-chip]")).toBeNull()
    expect(card.querySelector("[data-state='working']")).not.toBeNull()
    expect(within(card).getByText("rank the boxes")).toBeDefined()
    expect(within(card).getByText("Ranked separately")).toBeDefined()
    expect(within(card).getByText("Kimi K3")).toBeDefined()
    /* The effort chip, beside the model (ledger 223). */
    expect(within(card).getByText("xhigh")).toBeDefined()
    expect(within(card).getByText("14m")).toBeDefined()
    expect(card.querySelector("[data-last]")?.textContent).toBe("ranking by project now")
    expect(card.querySelector("[data-last]")?.className).not.toContain("font-hand")
    /* The needs-you card's last line is the question itself, never the
       hand narrating an extension's fact (ledger 127). */
    const asking = view.container.querySelector("[data-subagent='scope THE-4335']") as HTMLElement
    expect(asking.querySelector("[data-state-chip='needs']")?.textContent).toBe("needs you")
    expect(asking.querySelector("[data-last]")?.textContent).toBe("two scopes for THE-4335 — which one?")
    expect(within(card).queryByRole("textbox")).toBeNull()
    /* The click is the sidebar row's click: here, or a tab with ⌘. */
    fireEvent.click(card)
    fireEvent.click(card, { metaKey: true })
    fireEvent.click(within(card).getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["c1:replace", "c1:tab", "c1:beside"])
    /* The card stands after 'Delegated.', at the transcript's end. */
    const delegated = await view.findByText("Delegated.")
    expect(delegated.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("widgets stand BESIDE a standing deck in one strip, to its LEFT, not under it; without a deck they keep their own place", async () => {
    const draw = { workers: [
      { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
      { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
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

  test("the deck is PINNED over the composer, out of the scroll, leaving the live leaf anchored directly over the composer", async () => {
    const draw = {
      workers: [
        { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
      ],
    }
    const { view } = mount(
      { status: "running", messages: [{ role: "user", content: "split the work" }] },
      {
        draw,
        also: [{ ...session("c1"), displayName: "rank the boxes", conversation: { ...session("c1").conversation!, status: "running" } }],
      },
    )
    const deck = await waitFor(() => view.container.querySelector("[data-subagent-deck]") as HTMLElement)
    /* Out of the transcript's scroll entirely: a live trace, a queued turn
       or a long answer can never push the cards away. */
    const transcript = view.container.querySelector("[data-transcript]") as HTMLElement
    expect(transcript.contains(deck)).toBe(false)
    /* And directly over the composer: after the transcript, before the words. */
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(transcript.compareDocumentPosition(deck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(deck.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    /* The live leaf shares the deck's header row rather than taking a strip
       of its own over the composer. */
    const leaf = await waitFor(() => {
      const found = view.container.querySelector("[data-tail-loader]")
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(deck.contains(leaf)).toBe(false)
    expect(deck.compareDocumentPosition(leaf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(leaf.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)

    /* A turn queued behind the run still prints in the transcript, above. */
    fireEvent.input(field(view), { target: { value: "then rank them" } })
    fireEvent.keyDown(field(view), { key: "Tab" })
    const queued = await waitFor(() => {
      const row = view.container.querySelector("[data-queued]")
      expect(row).not.toBeNull()
      return row as HTMLElement
    })
    expect(transcript.contains(queued)).toBe(true)
    expect(queued.compareDocumentPosition(deck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    /* The fold: the cards go, the count, the states and the leaf stay. */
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
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
      ],
    }
    const options = { draw, also: [{ ...session("c1"), displayName: "rank the boxes" }] }
    const first = mount({ status: "idle", messages: [] }, options)
    /* A second surface of the same session — the shape 'Open beside' makes. */
    const second = mount({ status: "idle", messages: [] }, options)
    await waitFor(() => expect(first.view.container.querySelectorAll("[data-subagent-deck]").length).toBe(1))
    const deckOf = (view: typeof first.view) => view.container.querySelector("[data-subagent-deck]") as HTMLElement
    expect(second.view.container.querySelector("[data-subagent]")).not.toBeNull()

    fireEvent.click(within(deckOf(first.view)).getByRole("button", { name: "Workers" }))
    /* Both panes, at once — not the second one at its next mount. */
    expect(first.view.container.querySelector("[data-subagent]")).toBeNull()
    expect(second.view.container.querySelector("[data-subagent]")).toBeNull()
    fireEvent.click(within(deckOf(second.view)).getByRole("button", { name: "Workers" }))
    expect(first.view.container.querySelector("[data-subagent]")).not.toBeNull()
    expect(second.view.container.querySelector("[data-subagent]")).not.toBeNull()
  })

  test("with no children the live leaf keeps the strip to itself", async () => {
    const { view } = mount({ status: "running", messages: [{ role: "user", content: "go" }] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).not.toBeNull())
    expect(view.container.querySelector("[data-subagent-deck]")).toBeNull()
  })

  /* Ledger 210 #11: a pane left open on an idle board kept saying '14m'. */
  test("a child card's age moves with the shell's minute clock", async () => {
    const timers = manualTimers()
    let stamp = Date.parse("2026-09-03T12:00:00Z")
    const clock = makeMinuteClock({ timers: timers.timers, read: () => stamp })
    const { view } = mount(
      { status: "running", messages: [{ role: "assistant", content: [{ type: "text", text: "Delegated." }] }] },
      {
        clock,
        draw: {
          workers: [
            { slot: "p", sessionId: "s1", supervisor: null, goal: "Extract", state: "running" },
            { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
          ],
        },
        also: [{ ...session("c1"), displayName: "rank the boxes" }],
      },
    )
    const card = await waitFor(() => view.container.querySelector("[data-subagent='rank the boxes']") as HTMLElement)
    expect(within(card).getByText("14m")).toBeDefined()
    stamp += MINUTE_MS
    await act(async () => {
      await timers.fire()
    })
    expect(within(card).getByText("15m")).toBeDefined()
  })
})

describe("the sheet's chat drawer (page 3 M5, ledger 257)", () => {
  test("its touch handle hides the whole chat on a downward drag without also toggling", () => {
    let hidden = 0
    let toggled = 0
    const { view } = mount({ status: "idle", revision: 1, messages: [] }, { drawer: { open: false, onToggle: () => { toggled++ }, onHide: () => { hidden++ } } })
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
    const { view } = mount({ status: "idle", revision: 1, messages: [{ role: "user", content: "first" }] }, { drawer: { open: false, onToggle: () => {} } })
    await waitFor(() => expect(view.getByRole("button", { name: "Open the transcript" })).toBeDefined())
    /* The transcript is hidden while the drawer is closed, but it is in the tree. */
    await waitFor(() => expect(view.getByText("first")).toBeDefined())
    expect(view.queryByText(/new$/)).toBeNull()
    pushSnapshot("s1", { status: "idle", revision: 2, messages: [{ role: "user", content: "first" }, { role: "assistant", content: [{ type: "text", text: "second" }] }] })
    await waitFor(() => expect(view.getByText("1 new")).toBeDefined())
    cleanup()
    const open = mount({ status: "idle", revision: 1, messages: [{ role: "user", content: "first" }] }, { drawer: { open: true, onToggle: () => {} } })
    await waitFor(() => expect(open.view.getByRole("button", { name: "Close the transcript" })).toBeDefined())
    pushSnapshot("s1", { status: "idle", revision: 2, messages: [{ role: "user", content: "first" }, { role: "user", content: "again" }] })
    await waitFor(() => expect(open.view.getByText("again")).toBeDefined())
    expect(open.view.queryByText(/new$/)).toBeNull()
  })

  test("the drawer's composer is the pill alone — no print line (ledger 245)", async () => {
    setScreenWidth(390)
    try {
      const { view } = mount({ status: "idle", messages: [] }, { drawer: { open: false, onToggle: () => {} } })
      await waitFor(() => expect(view.getByRole("textbox", { name: "Message" })).toBeDefined())
      expect(view.container.querySelector("[data-phone-composer]")).not.toBeNull()
      expect(view.container.querySelector("[data-print-line]")).toBeNull()
    } finally {
      setScreenWidth(1440)
    }
  })
})

describe("a resting session (h8, ledger 255)", () => {
  test("an empty durable record resolves the skeleton to the empty transcript with Revive; the composer stands under it (B4.b)", async () => {
    const { view } = mount({ status: "idle", messages: [] }, { alive: false })
    await waitFor(() => expect(view.getByRole("button", { name: "Revive" })).toBeDefined())
    /* The skeleton stands until the (async) pull answers, then leaves. */
    await waitFor(() => expect(view.container.querySelector("[aria-label='Loading']")).toBeNull())
    expect(view.container.querySelector("textarea")).not.toBeNull()
  })
})

describe("option cards, live (ledger 269)", () => {
  const asking = (id: string, question: string, options: string[]) => ({
    status: "running",
    revision: 3,
    messages: [{ role: "assistant", content: [{ type: "toolCall", id: `call-${id}`, name: "ask_user", arguments: { question, options } }], stopReason: "toolUse" }],
    pendingRequests: [{ id, method: "select", title: question, message: `${question}\n\nContext:\nfor the proof`, options }],
  })

  test("freeform selection preserves the draft until the displayed input is explicitly answered", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["Emit only", "Emit + deliver", "\u270f\ufe0f Type custom response..."]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    expect(view.queryByRole("radio", { name: /custom response/ })).toBeNull()
    expect(field(view).placeholder).toBe("Answer, or steer…")
    fireEvent.input(field(view), { target: { value: "neither — split it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", response: { value: "\u270f\ufe0f Type custom response..." } }]))
    expect(field(view).value).toBe("neither — split it")
    /* A new input is shown for review; its arrival never sends the draft. */
    pushSnapshot("s1", { status: "running", revision: 4, messages: asking("r1", "Which scope?", []).messages, pendingRequests: [{ id: "r1-text", method: "input", message: "Which scope?" }] })
    await waitFor(() => expect(view.getByText(/Answering: Which scope/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("neither — split it")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(2))
    expect(spoken.responses[1]).toEqual({ requestId: "r1-text", response: { value: "neither — split it" } })
    expect(field(view).value).toBe("")
  })

  test("an unrelated input cannot consume a retained or newer draft on arrival", async () => {
    const { view, spoken } = mount(asking("custom-select", "Scope", ["One", "✏️ Type custom response..."]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "first draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "newer draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(spoken.prompts).toEqual([])
    expect(spoken.responses).toHaveLength(1)
    act(() => pushSnapshot("s1", { revision: 4, status: "running", draft: "newer draft", pendingRequests: [{ id: "unrelated", method: "input", title: "Unrelated question" }] }))
    await waitFor(() => expect(view.getByText(/Answering: Unrelated question/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("newer draft")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses[1]).toEqual({ requestId: "unrelated", response: { value: "newer draft" } }))
  })

  test("a late custom-selection refusal cannot overwrite a newer draft", async () => {
    let refuse!: (error: Error) => void
    const { view } = mount(asking("late-select", "Scope", ["One", "✏️ Type custom response..."]), { chat: { respond: () => new Promise<void>((_, reject) => { refuse = reject }) } })
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(1))
    fireEvent.input(field(view), { target: { value: "first draft" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(refuse).toBeDefined())
    fireEvent.input(field(view), { target: { value: "newer after request" } })
    await act(async () => { refuse(new Error("selection refused")); await Promise.resolve() })
    expect(field(view).value).toBe("newer after request")
  })

  test("reopening the surface with a retained draft and input never submits automatically", async () => {
    const { view, spoken } = mount({ epoch: 2, revision: 1, status: "running", draft: "retained after reconnect", pendingRequests: [{ id: "input-new-epoch", method: "input", title: "Review after reconnect" }] })
    await waitFor(() => expect(field(view).value).toBe("retained after reconnect"))
    expect(view.getByText(/Answering: Review after reconnect/)).toBeDefined()
    expect(spoken.responses).toEqual([])
    expect(spoken.prompts).toEqual([])
  })

  test("a secret ask: Allow here opens the address the next ask carries, its masked field answers, the composer never does", async () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    try {
      const address = "https://accounts.google.com/o/oauth2/auth?client_id=x"
      const secret = { id: "gcloud-code", method: "input", title: "Paste the Google authorization code", placeholder: secretAskPlaceholder({ open: address }) }
      /* Which device follows — answered here or elsewhere — is the
         follow-through's own test; this is the desk's part of the dance. */
      const confirm = { id: "gcloud-allow", method: "confirm", title: "Sign in to gcloud?", message: "Reason: read the staging bucket" }
      const { view, spoken } = mount({ status: "waiting", revision: 2, messages: [], pendingRequests: [confirm] })
      await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
      fireEvent.click(view.getByRole("radio", { name: /Yes/ }))
      await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "gcloud-allow", response: { confirmed: true } }]))
      act(() => pushSnapshot("s1", { status: "waiting", revision: 3, messages: [], pendingRequests: [{ ...secret, id: "gcloud-code-2" }] }))
      await waitFor(() => expect(opened).toEqual([address]))
      const code = view.container.querySelector("input[type=password]") as HTMLInputElement
      expect(code.getAttribute("aria-label")).toBe("Paste the Google authorization code")
      /* The composer is a prompt, not the answer: no "Answering:" lead. */
      expect(view.queryByText(/Answering:/)).toBeNull()
      fireEvent.input(code, { target: { value: "4/0AX-secret" } })
      fireEvent.keyDown(code, { key: "Enter" })
      await waitFor(() => expect(spoken.responses[1]).toEqual({ requestId: "gcloud-code-2", response: { value: "4/0AX-secret" } }))
      await waitFor(() => expect(view.container.querySelector("input[type=password]")).toBeNull())
      /* The same ask re-drawn opens nothing twice. */
      act(() => pushSnapshot("s1", { status: "waiting", revision: 4, messages: [], pendingRequests: [{ ...secret, id: "gcloud-code-2" }] }))
      expect(opened).toEqual([address])
    } finally {
      installExternalLinkPort()
    }
  })

  test("a cache warning without an asking tool keeps its transcript position as later messages arrive", async () => {
    const messages = [{ role: "user", content: "continue" }]
    const request = { id: "cache-cold", method: "select", message: "Cache cold (2h58m idle)", options: ["Send anyway", "Compact, then send", "Cancel"] }
    const { view } = mount({ status: "waiting", revision: 1, messages, pendingRequests: [request] })
    await waitFor(() => expect(view.container.querySelector("[data-ask='cache-cold']")).not.toBeNull())
    const ask = view.container.querySelector("[data-ask='cache-cold']")!
    expect(view.container.querySelector("[data-transcript]")!.contains(ask)).toBe(true)
    expect(view.container.querySelector("[data-composer-column]")!.contains(ask)).toBe(false)
    const preceding = ask.previousElementSibling
    pushSnapshot("s1", { status: "waiting", revision: 2, messages: [...messages, { role: "assistant", content: [{ type: "text", text: "Later output" }], stopReason: "stop" }], pendingRequests: [request] })
    await waitFor(() => expect(view.getByText("Later output")).toBeDefined())
    expect(ask.previousElementSibling).toBe(preceding)
    expect(ask.nextElementSibling?.textContent).toContain("Later output")
  })

  test("a freeform answer leaves ONE ask on the page: the cards stay whole, none ringed, and the follow-up input never prints as a second ask (ledger 285 #21)", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["Emit only", "Emit + deliver", "\u270f\ufe0f Type custom response..."]))
    await waitFor(() => expect(view.getAllByRole("radio")).toHaveLength(2))
    fireEvent.input(field(view), { target: { value: "neither — split it" } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    pushSnapshot("s1", { status: "running", revision: 4, messages: asking("r1", "Which scope?", []).messages, pendingRequests: [{ id: "r1-text", method: "input", message: "Which scope?" }] })
    await waitFor(() => expect(view.getByText(/Answering: Which scope/)).toBeDefined())
    expect(spoken.responses).toHaveLength(1)
    expect(field(view).value).toBe("neither — split it")
    fireEvent.keyDown(field(view), { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toHaveLength(2))
    /* The daemon drops the answered input; the select's cards keep their place. */
    pushSnapshot("s1", { status: "running", revision: 5, messages: asking("r1", "Which scope?", []).messages, pendingRequests: [] })
    await waitFor(() => expect(view.container.querySelector("[data-ask='r1-text']")).toBeNull())
    expect(view.getAllByRole("radiogroup")).toHaveLength(1)
    expect(view.queryByText("input")).toBeNull()
    const cards = view.getAllByRole("radio")
    expect(cards).toHaveLength(2)
    expect(cards.every((card) => !card.className.includes("opacity-60"))).toBe(true)
    expect(cards.every((card) => card.getAttribute("aria-checked") === "false")).toBe(true)
    /* Answered: a press does nothing. */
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
    /* A bare letter is the cards' — never the shell's verb (B opens the board). */
    expect(fireEvent.keyDown(transcript, { key: "b" })).toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(view.getAllByRole("radio")[1]))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" })
    fireEvent.click(document.activeElement as HTMLElement)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r1", response: { value: "Emit + deliver" } }]))
    /* Answered, the transcript's keys are its own again. */
    transcript.focus()
    expect(fireEvent.keyDown(transcript, { key: "a" })).toBe(true)
  })

  test("the ask renders once, in place under the turn whose tool asked it — never pinned; an aborted ask leaves with its request and the cards bind to the live one", async () => {
    const { view, spoken } = mount(asking("r1", "Which scope?", ["A first", "B second"]))
    await waitFor(() => expect(view.getAllByRole("radiogroup")).toHaveLength(1))
    const ask = view.container.querySelector("[data-ask='r1']") as HTMLElement
    expect(ask.previousElementSibling?.getAttribute("data-turn")).toBe("agent")
    /* The question prints once: the cards say it, the asking tool's arg line stays quiet. */
    expect(view.getAllByText("Which scope?")).toHaveLength(1)

    /* Esc: pi aborts the tool and re-asks in the same turn with a new id. */
    pushSnapshot("s1", {
      status: "running",
      revision: 5,
      messages: [
        { role: "assistant", content: [{ type: "toolCall", id: "call-r1", name: "ask_user", arguments: { question: "Which scope?", options: ["A first", "B second"] } }], stopReason: "toolUse" },
        { role: "toolResult", toolCallId: "call-r1", toolName: "ask_user", isError: true, content: [{ type: "text", text: "Request aborted" }] },
        { role: "assistant", content: [{ type: "toolCall", id: "call-r2", name: "ask_user", arguments: { question: "Which scope?", options: ["A first", "B second"] } }], stopReason: "toolUse" },
      ],
      pendingRequests: [{ id: "r2", method: "select", message: "Which scope?", options: ["A first", "B second"] }],
    })
    await waitFor(() => expect(view.container.querySelector("[data-ask='r2']")).not.toBeNull())
    expect(view.container.querySelector("[data-ask='r1']")).toBeNull()
    expect(view.getAllByRole("radiogroup")).toHaveLength(1)
    fireEvent.click(view.getAllByRole("radio")[1]!)
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "r2", response: { value: "B second" } }]))
    /* Answered, the cards keep their place under their turn with the ring. */
    expect((view.container.querySelector("[data-ask='r2']") as HTMLElement).previousElementSibling?.getAttribute("data-turn")).toBe("agent")
  })
})

describe("the composer's one live-work indicator", () => {
  test("an informational compaction notice is not rendered as an error", async () => {
    const { view } = mount({ status: "idle", revision: 1, messages: [] })
    pushProgress("s1", 2, { type: "extension_ui_request", method: "notify", notifyType: "info", message: "Compacting — your message sends right after" })
    await waitFor(() => expect(view.getByText("Compacting — your message sends right after")).toBeDefined())
    const toast = view.getByText("Compacting — your message sends right after")
    expect(toast.querySelector(".text-red")).toBeNull()
  })
  test("an answered cache choice does not move to the composer when compaction replaces its host entry", async () => {
    const request = { id: "cache-history", method: "select", title: "Cache cold", options: ["Send anyway", "Compact, then send", "Cancel"] }
    const { view, spoken } = mount({ status: "idle", revision: 1, messages: [{ role: "assistant", content: [{ type: "text", text: "Previous answer" }] }], messageEntryIds: ["previous-answer"], pendingRequests: [request] })
    await waitFor(() => expect(view.getByRole("radio", { name: /Compact, then send/ })).toBeDefined())
    fireEvent.click(view.getByRole("radio", { name: /Compact, then send/ }))
    await waitFor(() => expect(spoken.responses).toHaveLength(1))
    pushSnapshot("s1", { status: "idle", revision: 2, messages: [{ role: "compactionSummary", summary: "Earlier context" }, { role: "user", content: "Continue" }], messageEntryIds: [null, "new-request"], pendingRequests: [] })
    await waitFor(() => expect(view.queryByRole("radio", { name: /Compact, then send/ })).toBeNull())
    expect(view.getByText("Continue")).toBeDefined()
  })

  test("a head stands between the header and the transcript, outside its scroll, and is not drawn unless lent", async () => {
    const { view } = mount({ status: "idle", revision: 1, messages: [{ role: "user", content: "go" }] }, { head: <div data-strip="">monitor · pr-checks · ok</div> })
    await ready(view)
    const strip = view.container.querySelector("[data-strip]")!
    const transcript = view.container.querySelector("[data-transcript]")!
    expect(view.container.querySelector("[data-conversation-head]")!.contains(strip)).toBe(true)
    expect(transcript.contains(strip)).toBe(false)
    expect(strip.compareDocumentPosition(transcript) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(strip.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const bare = mount({ status: "idle", revision: 1, messages: [] })
    expect(bare.view.container.querySelector("[data-conversation-head]")).toBeNull()
    cleanup()
    /* Folded with the words into a closed phone drawer; standing when it opens. */
    const closed = mount({ status: "idle", revision: 1, messages: [] }, { head: <div data-strip="">monitor</div>, drawer: { open: false, onToggle: () => {} } })
    await waitFor(() => expect(closed.view.getByRole("button", { name: "Open the transcript" })).toBeDefined())
    expect(closed.view.container.querySelector("[data-conversation-head]")!.className).toContain("hidden")
    cleanup()
    const opened = mount({ status: "idle", revision: 1, messages: [] }, { head: <div data-strip="">monitor</div>, drawer: { open: true, onToggle: () => {} } })
    await waitFor(() => expect(opened.view.getByRole("button", { name: "Close the transcript" })).toBeDefined())
    expect(opened.view.container.querySelector("[data-conversation-head]")!.className).not.toContain("hidden")
  })

  test("a composer lead stands in the composer's column, directly above the field and outside the transcript", async () => {
    const { view } = mount({ status: "idle", revision: 1, messages: [{ role: "user", content: "go" }] }, { composerLead: <div data-lead="">focus.ts · lines 1–2</div> })
    await ready(view)
    const lead = view.container.querySelector("[data-lead]")!
    const column = view.container.querySelector("[data-composer-column]")!
    expect(column.contains(lead)).toBe(true)
    expect(view.container.querySelector("[data-transcript]")!.contains(lead)).toBe(false)
    expect(lead.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    /* Nothing is drawn for a surface lent no lead. */
    const bare = mount({ status: "idle", revision: 1, messages: [] })
    expect(bare.view.container.querySelector("[data-composer-lead]")).toBeNull()
    /* On the phone the column has no gutter of its own, so the lead keeps
       the composer's — a card is never flush with the viewport's edge. */
    expect(view.container.querySelector("[data-composer-lead]")!.className).not.toContain("px-3")
    setScreenWidth(390)
    try {
      const phone = mount({ status: "idle", revision: 1, messages: [] }, { composerLead: <div data-lead="">focus.ts</div> })
      await ready(phone.view)
      expect(phone.view.container.querySelector("[data-composer-lead]")!.className).toContain("px-3")
    } finally {
      setScreenWidth(1440)
    }
  })

  test("keeps one leaf above the input outside the scrolling transcript through streamed output", async () => {
    const { view } = mount({ status: "running", revision: 1, messages: [{ role: "user", content: "go" }] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).not.toBeNull())
    const transcript = view.container.querySelector("[data-transcript]") as HTMLElement
    const loader = view.container.querySelector("[data-tail-loader]")!
    const composer = view.container.querySelector("[data-composer-column]")!
    expect(transcript.contains(loader)).toBe(false)
    expect(composer.contains(loader)).toBe(true)
    expect(loader.compareDocumentPosition(field(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(transcript.textContent).not.toMatch(/\bworking\b/)
    expect(view.container.querySelector("[data-print-line]")?.textContent).not.toMatch(/\bworking\b/)

    pushProgress("s1", 2, {
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "partway" },
    })
    await waitFor(() => expect(view.getByText("partway")).toBeDefined())
    expect(view.container.querySelectorAll("[data-tail-loader]")).toHaveLength(1)
    expect(view.container.querySelector("[data-tail-loader]")).toBe(loader)

    pushSnapshot("s1", { status: "idle", revision: 3, messages: [{ role: "user", content: "go" }, { role: "assistant", content: [{ type: "text", text: "done" }] }] })
    await waitFor(() => expect(view.container.querySelector("[data-tail-loader]")).toBeNull())
    expect((view.container.querySelector("[data-transcript]") as HTMLElement).textContent).not.toMatch(/\bworking\b/)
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
        messages: [{ role: "assistant", content: [{ type: "text", text: "[worker](/home/brian/tend/src/worker.ts:42)" }] }],
      },
      { machine: "brian@10.0.0.7", sshHost: "dev-brian" },
    )

    await waitFor(() => expect(view.getByRole("link", { name: "worker" })).toBeDefined())
    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(false)
    expect(opened).toEqual([{ machine: "brian@10.0.0.7", sshHost: "dev-brian", path: "/home/brian/tend/src/worker.ts", line: 42 }])
  })

  /* Ledger 297/299: the shell's refusal was a console line. The surface
     toasts it, the way every other refusal on the surface prints (h8). */
  test("a refused open prints on the surface instead of the console", async () => {
    const errors = console.error
    console.error = () => {}
    installMachineFileLinkPort({
      open: () => Promise.reject(new Error("Tend could not open this file link.")),
    })
    const { view } = mount(
      {
        status: "idle",
        messages: [{ role: "assistant", content: [{ type: "text", text: "[worker](/home/brian/tend/src/worker.ts:42)" }] }],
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
      messages: [{ role: "assistant", content: [{ type: "text", text: "[docs](https://tend.dev/docs)" }] }],
    })

    await waitFor(() => expect(view.getByRole("link", { name: "docs" })).toBeDefined())
    fireEvent.click(view.getByRole("link", { name: "docs" }))
    expect(opened).toEqual([])
  })
})

test("Compact, then send keeps the composer available for additional queued messages", async () => {
  const request = { id: "cache-queue", method: "select", message: "Cache cold", options: ["Send anyway", "Compact, then send", "Cancel"] }
  const { view, spoken } = mount({ status: "waiting", revision: 1, messages: [], pendingRequests: [request] })
  await waitFor(() => expect(view.getByRole("radio", { name: /Compact, then send/ })).toBeDefined())
  fireEvent.click(view.getByRole("radio", { name: /Compact, then send/ }))
  await waitFor(() => expect(spoken.responses).toHaveLength(1))
  pushProgress("s1", 2, { type: "compaction_start", reason: "manual" })
  await waitFor(() => expect(view.getByRole("status", { name: "compacting" })).toBeDefined())
  for (const words of ["additional one", "additional two"]) {
    fireEvent.input(field(view), { target: { value: words } })
    fireEvent.keyDown(field(view), { key: "Enter" })
    expect(field(view).value).toBe("")
  }
  await waitFor(() => expect(view.getByText("additional two")).toBeDefined())
  expect(spoken.prompts).toEqual([])
  pushSnapshot("s1", { status: "running", revision: 3, messages: [{ role: "user", content: "original" }], pendingRequests: [] })
  await waitFor(() => expect(spoken.prompts).toEqual([
    { message: "additional one", mode: "followUp" },
    { message: "additional two", mode: "followUp" },
  ]))
})

const paged = (start: number, end: number, mode = "recent") => ({
  status: "idle", revision: 1, messages: Array.from({ length: end - start }, (_, n) => ({ role: "user", content: `history-${start+n}` })),
  page: { timeline: { sessionId: "s1", incarnation: "test", epoch: 1, generation: 1 }, mode, start, end, total: 30, before: start ? "older-cursor" : null, after: end < 30 ? "newer-cursor" : null, continuedTurn: false, entries: Array.from({ length: end-start }, (_, n) => ({ key: `k${start+n}`, entryId: `e${start+n}`, order: start+n, version: "1" })) },
})

test("the earlier button reads an actual older page and prepends its messages", async () => {
  const queries: unknown[] = []
  const { view } = mount(paged(20,30), { transcript: async (_id, query) => { queries.push(query); const older = paged(0,20,"older"); return { ...older, items: older.messages } } })
  fireEvent.click(await view.findByRole("button", { name: "Load earlier messages" }))
  await view.findByText("history-0")
  expect(queries).toEqual([{ read: "older", cursor: "older-cursor" }])
  expect(view.getByText("history-29")).toBeDefined()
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
  const whole = JSON.stringify({ role: "assistant", content: [{ type: "thinking", thinking: "long deliberation" }, { type: "text", text: "The head of the answer.\n\nAnd the rest of the answer." }] })
  const shown = { role: "assistant", deferred: true, omitted: { bytes: 4096, lines: 2 }, content: [{ type: "thinking", thinking: "long" }, { type: "text", text: "The head of the answer." }] }
  const queries: unknown[] = []
  const { view } = mount(
    { ...snapshot, messages: [shown], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength: Buffer.byteLength(whole) } }] } },
    { transcript: async (_id, query) => { queries.push(query); return { kind: "content", contentId: "entry-ref", offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole), data: btoa(whole) } } },
  )
  await view.findByText("And the rest of the answer.")
  expect(queries).toEqual([{ read: "content", contentId: "entry-ref", offset: 0 }])
  expect(view.queryByRole("button", { name: /show the rest/ })).toBeNull()
  expect(view.queryByRole("button", { name: "Show the rest of this entry" })).toBeNull()
  expect(view.queryByRole("dialog")).toBeNull()
})

test("a head-first entry that is no turn comes back whole too, never as JSON", async () => {
  const snapshot = paged(20,21)
  const whole = JSON.stringify({ role: "compactionSummary", summary: "Everything so far, in full." })
  const { view } = mount(
    { ...snapshot, messages: [{ role: "compactionSummary", deferred: true, omitted: { bytes: 20, lines: 0 }, summary: "Everything so far" }], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength: Buffer.byteLength(whole) } }] } },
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
    { ...snapshot, messages: [{ role: "compactionSummary", deferred: true, omitted: { bytes: byteLength, lines: 0 }, summary: "A summary" }], page: { ...snapshot.page, entries: [{ ...snapshot.page.entries[0], content: { id: "entry-ref", byteLength } }] } },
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
  const older = paged(0,20,"older"); resolve({ ...older, items: older.messages })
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
    return { ...older, items: older.messages }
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
    const port = chatPort({ revision: 1, status: "running", messages: [{ role: "assistant", content: [{ type: "text", text: "Standing transcript" }] }], draft: "Unsent words", pendingRequests: [{ id: "ask-composition", method: "input", title: "Your answer" }] }, spoken)
    let subscriptions = 0
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp" }, snapshot: { revision: 1, contexts: [context()] } }, { chat: { ...port, subscribe: (...args) => { subscriptions++; return port.subscribe(...args) } } })
    const props = { client, session: session("composition"), context: context(), sessions: new Map<string, TendBoardSession>() }
    let seen: ConversationFooterProps | undefined
    const CustomFooter = (facts: ConversationFooterProps) => { seen = facts; return <div>Authored footer<DefaultConversationFooter {...facts} /></div> }
    const parts: ConversationPresentation = { ToolBody: ({ tool }) => <p>Selected tool {tool.toolName}</p>, Footer: CustomFooter, Activity: ({ status }) => <p>Authored {status}</p> }
    const view = render(<SessionSurface {...props} />)
    await waitFor(() => expect(field(view).value).toBe("Unsent words"))
    const editor = field(view)
    act(() => pushProgress("composition", 2, { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Live prelude" } }))
    act(() => pushProgress("composition", 3, { type: "tool_execution_start", toolCallId: "composition-tool", toolName: "literal_tool", args: { value: "original" } }))
    view.rerender(<SessionSurface {...props} presentation={parts} />)
    await waitFor(() => expect(view.getByText("Selected tool literal_tool")).toBeDefined())
    expect(field(view)).toBe(editor)
    expect(editor.value).toBe("Unsent words")
    expect(view.getByText("Authored running")).toBeDefined()
    expect(view.getByText("Standing transcript")).toBeDefined()
    expect(subscriptions).toBe(1)
    expect(seen?.modelIdentity?.name).toBe("Kimi K3")
    expect(seen?.modelIdentity?.provider).toBeNull()
    act(() => pushProgress("composition", 4, { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Still streaming through custom parts" } }))
    await waitFor(() => expect(view.getByText(/Still streaming through custom parts/)).toBeDefined())
    expect(field(view)).toBe(editor)
    act(() => pushSnapshot("composition", { revision: 5, status: "compacting", draft: "Unsent words", messages: [{ role: "assistant", content: [{ type: "text", text: "Standing transcript" }] }], widgets: [{ key: "opaque", placement: "aboveEditor", lines: ["Standing widget"] }], pendingRequests: [{ id: "ask-composition", method: "input", title: "Your answer" }] }))
    await waitFor(() => expect(view.getByText("Authored compacting")).toBeDefined())
    expect(view.getByText("Standing widget")).toBeDefined()
    expect(field(view)).toBe(editor)
    view.rerender(<SessionSurface {...props} presentation={{ Footer: null, Activity: null }} />)
    expect(view.queryByText("Authored footer")).toBeNull()
    expect(editor.value).toBe("Unsent words")
    fireEvent.keyDown(editor, { key: "Enter" })
    await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "ask-composition", response: { value: "Unsent words" } }]))
    expect(spoken.prompts).toEqual([])
    expect(subscriptions).toBe(1)
  })

  test("initial loading remains until the first snapshot, and widgets surround the same editable composer", async () => {
    let handlers: StreamHandlers | undefined
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp" }, snapshot: { revision: 1, contexts: [context()] } }, { chat: { ...chatPort({}, { prompts: [], responses: [], forks: [], aborts: 0 }), subscribe: (_id, next) => { handlers = next; queueMicrotask(() => next.onLine({ kind: "hello", epoch: 1 })); return () => {} } } })
    const view = render(<SessionSurface client={client} session={session("first-page")} context={context()} sessions={new Map()} presentation={{ InitialLoading: () => <p role="status">Authored first page</p> }} />)
    await waitFor(() => expect(view.getByText("Authored first page")).toBeDefined())
    const editor = field(view)
    act(() => handlers!.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: "", messages: [], widgets: [{ key: "", placement: "aboveEditor", lines: ["Upper opaque widget"] }, { key: "lower", placement: "belowEditor", lines: ["Lower opaque widget"] }] } }))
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

const reviewMount = (snapshot: Snapshot, options: Parameters<typeof mount>[1] = {}) => mount(snapshot, { ...options, presentation: { ToolBody: PiConversationToolBody } })
const reviewDiff = { status: "running", messages: [{ role: "assistant", content: [{ type: "toolCall", id: "edit-review", name: "edit", arguments: { path: "a.ts", oldText: "old", newText: "new" } }], stopReason: "toolUse" }, { role: "toolResult", toolCallId: "edit-review", toolName: "edit", content: [{ type: "text", text: "edited" }], isError: false }] }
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
    await waitFor(() => expect(spoken.prompts).toEqual([{ message: words, mode: "steer" }]))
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

for (const request of [{ id: "note-ask", method: "input", message: "Your answer?" }, { id: "note-ask", method: "select", options: ["A", FREEFORM_SENTINEL] }]) {
  test(`notes wait while ${request.method} owns the composer`, async () => {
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
  act(() => pushSnapshot("s1", { ...reviewDiff, revision: 2, pendingRequests: [{ id: "late", method: "input", message: "Answer?" }] }))
  await view.findByText("Answer?")
  expect(field(view).value).toBe(words)
  expect(spoken.prompts).toEqual([])
  expect(spoken.responses).toEqual([])
  fireEvent.keyDown(field(view), { key: "Enter" })
  await waitFor(() => expect(spoken.responses).toEqual([{ requestId: "late", response: { value: words } }]))
  expect(spoken.prompts).toEqual([])
})

test("pending notes cannot transfer into another session", async () => {
  const { view, client } = reviewMount(reviewDiff, { byId: { s2: { ...reviewDiff, draft: "Other draft" } } })
  await ready(view)
  addReviewNote(view, "Only s1")
  const surface = (id: string) => <SessionSurface presentation={{ ToolBody: PiConversationToolBody }} client={client} session={session(id)} context={context()} sessions={new Map([[id, session(id)]])} />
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
  const attachment = { type: "file" as const, machine: "dev-brian", id: "attached", name: "context.txt", mimeType: "text/plain", sizeBytes: 3 }
  const { view, spoken } = reviewMount(reviewDiff, { machineFiles: { upload: async () => attachment, discard: async () => {} } })
  await ready(view)
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(["abc"], "context.txt", { type: "text/plain" })] } })
  await view.findByText("context.txt · 1kb")
  addReviewNote(view, "Read with attached context")
  fireEvent.click(view.getByRole("button", { name: "Add notes to draft" }))
  expect(view.getByText("context.txt · 1kb")).toBeDefined()
  const words = field(view).value
  act(() => pushSnapshot("s1", { ...reviewDiff, status: "idle", revision: 2 }))
  await waitFor(() => expect(view.queryByRole("button", { name: "Stop" })).toBeNull())
  fireEvent.keyDown(field(view), { key: "Enter" })
  await waitFor(() => expect(spoken.prompts).toEqual([{ message: words, attachments: [attachment] }]))

})


test("pending notes wait across explicit freeform handoff until Use as message releases the composer", async () => {
  const request = { id: "custom-review", method: "select", title: "Choose", options: ["A", FREEFORM_SENTINEL] }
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

/* UX-20's general case on this surface: on the phone every kit Menu is a
   sheet portaled to the body, past the surface's own `floating` ref — so a
   finger on one of its rows must not read as a press outside the menu
   (use-dismiss's sheet rule), or the row leaves before its click lands. */
describe("the phone's sheets (UX-20)", () => {
  afterEach(() => setScreenWidth(1440))
  /* A finger on a row: the pointer lands (what use-dismiss hears, in the
     capture phase) and then the tap's click follows. */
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
        { slot: "c", sessionId: "c1", supervisor: "s1", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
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

  test("the print line's ⋯ sheet holds facts, not picks: a tap on a row leaves the sheet standing; the scrim closes it", async () => {
    setScreenWidth(390)
    const { view } = mount({ status: "idle", revision: 1, messages: [], statusLines: ["lsp: 2 servers"] })
    await ready(view)
    fireEvent.click(view.getByRole("button", { name: "Print line" }))
    const rows = sheet()
    expect(rows).not.toBeNull()
    expect(view.container.contains(rows)).toBe(false)
    expect(rows!.getAttribute("aria-label")).toBe("More")
    const fact = within(rows!).getByRole("menuitem", { name: "lsp: 2 servers" }) as HTMLButtonElement
    expect(fact.disabled).toBe(true)
    tap(fact)
    expect(sheet()).toBe(rows)
    expect(within(sheet()!).getByRole("menuitem", { name: "lsp: 2 servers" })).toBe(fact)
    fireEvent.pointerDown(document.querySelector("[data-scrim]")!, { pointerType: "touch", isPrimary: true })
    expect(sheet()).toBeNull()
  })
})
