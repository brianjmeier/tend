/**
 * The transcript's honesty at the edges: a stream that never arrives or
 * falls away must not leave the stage a black void — it prints what is
 * happening; a live stream prints no such note.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import type { ChatModel } from "./chat-session"
import { ChatTranscript } from "./ChatTranscript"

afterEach(cleanup)

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  epoch: 1,
  draft: "",
  modelName: null,
  thinkingLevel: null,
  stats: null,
  entries: [],
  live: null,
  queued: [],
  pendingRequests: [],
  statusLines: [],
  exit: null,
  notices: [],
  forkMessages: [],
  ...overrides,
})

const mount = (chat: ChatModel) =>
  render(<ChatTranscript model={chat} respond={() => {}} />)

describe("the transcript at the stream's edges", () => {
  test("a lost stream says so where the words would be", () => {
    const it = mount(model({ connection: "lost" }))
    expect(
      it.container.querySelector(".chat-receipt--error")?.textContent,
    ).toContain("the connection dropped")
  })

  test("a first connection on an empty transcript is not a black void", () => {
    const it = mount(model({ connection: "connecting" }))
    expect(it.getByRole("status").textContent).toContain("reaching the session")
  })

  test("a live stream prints no connection note", () => {
    const it = mount(model({ connection: "live" }))
    expect(it.container.querySelector(".chat-receipt")).toBeNull()
  })

  test("compaction uses the transcript's quiet working indicator", () => {
    const it = mount(model({ status: "compacting" }))
    expect(it.getByRole("status", { name: "Compacting conversation" })).toBeDefined()
    expect(it.container.querySelectorAll(".chat-working span")).toHaveLength(3)
  })

  test("the existing earlier button reveals messages from before compaction", () => {
    const it = mount(
      model({
        entries: [
          {
            kind: "user",
            key: "old",
            text: "the compacted-away request",
            imageCount: 0,
            local: false,
            entryId: "old-entry",
          },
          {
            kind: "compaction",
            key: "boundary",
            summary: "The earlier request established the board direction.",
          },
          {
            kind: "assistant",
            key: "new",
            textParts: ["Work continued from the compacted context."],
            thinkingParts: [],
            tools: [],
            stopReason: null,
            errorMessage: null,
            model: null,
          },
        ],
      }),
    )

    expect(it.queryByText("the compacted-away request")).toBeNull()
    expect(it.getByText("The earlier request established the board direction.")).toBeDefined()
    fireEvent.click(it.getByRole("button", { name: "show 1 earlier · 1 above" }))
    expect(it.getByText("the compacted-away request")).toBeDefined()
  })
})
