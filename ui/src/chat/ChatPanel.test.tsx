/**
 * The panel's palette ask: `sessions.agentInfo` waits for the child to
 * leave `starting`, knocks again after a refusal, and retires an ask it
 * leaves behind — so the controls light on a fresh session (the 0.1.37
 * blank-chips bug) and a revived child never wears the old one's palette.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import {
  createFakeTendClient,
  type TendBoardSession,
  type TendChatPort,
  type TendChatStreamLine,
} from "../client"
import { ChatPanel } from "./ChatPanel"

afterEach(cleanup)

const session: TendBoardSession = {
  id: "sess-1",
  displayName: "Worker one",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { status: "idle" } as unknown as TendBoardSession["conversation"],
}

const PALETTE = {
  commands: { commands: [{ name: "compact", source: "extension" }] },
  models: { models: [{ id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "litellm" }] },
  thinkingLevels: { levels: ["low", "high"] },
  stats: {},
}

const snapshot = (status: string, epoch = 1): TendChatStreamLine => ({
  kind: "snapshot",
  state: { epoch, revision: 1, status, messages: [], model: "GPT-5.6 Sol", thinkingLevel: "high" },
})

/** The test is the daemon: it emits stream lines and answers the ask. */
const world = (answers: (() => Promise<unknown>)[]) => {
  let emit: ((line: TendChatStreamLine) => void) | undefined
  let asks = 0
  const prompts: string[] = []
  const uploads: string[] = []
  const chat: TendChatPort = {
    subscribe: (_id, handlers) => {
      emit = handlers.onLine
      return () => {}
    },
    transcript: async () => ({}),
    draft: async () => {},
    prompt: async (_id, input) => {
      prompts.push(input.message)
    },
    fork: async () => ({ cancelled: false, text: "" }),
    abort: async () => {},
    respond: async () => {},
    configure: async () => {},
    agentInfo: () => {
      const answer = answers[Math.min(asks, answers.length - 1)]!
      asks += 1
      return answer()
    },
  }
  const client = createFakeTendClient(
    { status: "ready" } as never,
    {
      chat,
      machineFiles: {
        upload: async (machine, input) => {
          uploads.push(input.name)
          return {
            type: "file",
            machine,
            id: `hosted-${input.name}`,
            ...input,
          }
        },
        discard: async () => {},
      },
    },
  )
  return {
    client,
    prompts,
    asks: () => asks,
    uploads,
    emit: (line: TendChatStreamLine) => emit!(line),
  }
}

describe("the palette ask", () => {
  test("/reload refreshes the child's command palette without changing epoch", async () => {
    const it = world([
      async () => PALETTE,
      async () => ({
        ...PALETTE,
        commands: { commands: [{ name: "after-reload", source: "extension" }] },
      }),
    ])
    const view = render(<ChatPanel client={it.client} session={session} infoRetryMs={10} />)
    act(() => {
      it.emit({ kind: "hello", epoch: 1 })
      it.emit(snapshot("idle"))
    })
    await waitFor(() => expect(it.asks()).toBe(1))

    fireEvent.input(view.getByRole("textbox"), { target: { value: "/reload" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))

    await waitFor(() => expect(it.asks()).toBe(2))
    expect(it.prompts).toEqual(["/reload"])
    expect(view.getByText("Pi extensions and resources reloaded.")).toBeDefined()
    fireEvent.input(view.getByRole("textbox"), {
      target: { value: "/after" },
    })
    await waitFor(() =>
      expect(view.getByRole("option", { name: /after-reload/ })).toBeDefined(),
    )
  })

  test("waits for the child to leave starting, then lights the controls", async () => {
    const it = world([async () => PALETTE])
    const view = render(<ChatPanel client={it.client} session={session} infoRetryMs={10} />)
    it.emit({ kind: "hello", epoch: 1 })
    it.emit(snapshot("starting"))
    await new Promise((r) => setTimeout(r, 30))
    expect(it.asks()).toBe(0)
    expect(view.queryByRole("button", { name: "Model" })).toBeNull()

    it.emit(snapshot("idle"))
    await waitFor(() => expect(view.getByRole("button", { name: "Model" })).toBeDefined())
    expect(it.asks()).toBe(1)
    expect(view.getByRole("button", { name: "Thinking level" })).toBeDefined()
  })

  test("a refused ask is asked again, not left for the session's whole life", async () => {
    const it = world([
      async () => {
        throw new Error("not yet")
      },
      async () => PALETTE,
    ])
    const view = render(<ChatPanel client={it.client} session={session} infoRetryMs={10} />)
    it.emit({ kind: "hello", epoch: 1 })
    it.emit(snapshot("idle"))
    await waitFor(() => expect(view.getByRole("button", { name: "Model" })).toBeDefined())
    expect(it.asks()).toBe(2)
  })

  test("an ask left behind by a revive never dresses the new child", async () => {
    let answerOld: (value: unknown) => void = () => {}
    const it = world([
      () => new Promise((resolve) => (answerOld = resolve)),
      async () => ({
        ...PALETTE,
        models: { models: [{ id: "luna", name: "GPT-5.6 Luna", provider: "litellm" }] },
      }),
    ])
    const view = render(<ChatPanel client={it.client} session={session} infoRetryMs={10} />)
    it.emit({ kind: "hello", epoch: 1 })
    it.emit(snapshot("idle"))
    await waitFor(() => expect(it.asks()).toBe(1))

    /* The child is revived while the first ask is still out. */
    it.emit({ kind: "hello", epoch: 2 })
    it.emit(snapshot("idle", 2))
    await waitFor(() => expect(it.asks()).toBe(2))
    answerOld({ ...PALETTE, models: { models: [{ id: "old", name: "Old Model", provider: "x" }] } })

    await waitFor(() => expect(view.getByRole("button", { name: "Model" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Model" }))
    await waitFor(() => expect(document.body.textContent).toContain("GPT-5.6 Luna"))
    expect(document.body.textContent).not.toContain("Old Model")
  })
})

describe("panel file drops", () => {
  test("a file dropped anywhere over chat is copied into the composer", async () => {
    const it = world([async () => PALETTE])
    const view = render(<ChatPanel client={it.client} session={session} infoRetryMs={10} />)
    it.emit({ kind: "hello", epoch: 1 })
    it.emit(snapshot("idle"))
    const panel = view.container.querySelector<HTMLElement>(".chat-panel")!
    const file = new File(["notes"], "notes.txt", { type: "text/plain" })
    const transfer = { types: ["Files"], files: [file], dropEffect: "none" }

    fireEvent.dragEnter(panel, { dataTransfer: transfer })
    expect(view.getByRole("status").textContent).toContain("Drop files to attach")
    fireEvent.drop(panel, { dataTransfer: transfer })

    await waitFor(() => expect(it.uploads).toEqual(["notes.txt"]))
    expect(view.getByText(/notes\.txt/)).toBeDefined()
    expect(view.queryByRole("status", { name: /Drop files/ })).toBeNull()
  })
})
