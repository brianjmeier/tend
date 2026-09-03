import { describe, expect, test } from "bun:test"

import type { ChatModel } from "../chat/chat-session"
import { moreFactsOf, printFactsOf, sessionWordOf } from "./print-line"

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  epoch: 1,
  draft: "",
  modelName: "Kimi K3",
  thinkingLevel: "xhigh",
  stats: null,
  entries: [],
  forkMessages: [],
  live: null,
  queued: [],
  pendingRequests: [],
  statusLines: [],
  exit: null,
  notices: [],
  ...overrides,
})

describe("the print line", () => {
  test("one state word per h1: settled, working, needs you, queued, resting, lost", () => {
    expect(sessionWordOf(model(), true)).toEqual({ state: "settled", word: "settled" })
    expect(sessionWordOf(model({ status: "running" }), true)).toEqual({ state: "working", word: "working" })
    expect(sessionWordOf(model({ status: "running", pendingRequests: [{ id: "r", method: "select" }] }), true)).toEqual({ state: "needs", word: "needs you" })
    expect(sessionWordOf(model({ queued: [{ key: "q", text: "later", mode: "followUp" }] }), true)).toEqual({ state: "queued", word: "queued" })
    expect(sessionWordOf(model(), false)).toEqual({ state: "resting", word: "resting" })
    expect(sessionWordOf(model({ status: "exited" }), true)).toEqual({ state: "resting", word: "resting" })
    expect(sessionWordOf(model({ connection: "lost" }), true)).toEqual({ state: "broken", word: "lost" })
    expect(sessionWordOf(model({ status: "compacting" }), true)).toEqual({ state: "working", word: "compacting" })
  })

  test("the facts print context and cost as one mono fact", () => {
    expect(printFactsOf(model())).toEqual([])
    expect(
      printFactsOf(model({ stats: { contextTokens: 41_200, contextWindow: 1_000_000, contextPercent: 4, cost: 0.12, cacheHitPercent: null } })),
    ).toEqual(["41k · $0.12"])
    expect(printFactsOf(model({ stats: { contextTokens: 900, contextWindow: null, contextPercent: null, cost: 12.4, cacheHitPercent: 3 } }))).toEqual([
      "900 · $12",
    ])
  })

  test("the line keeps its last facts while a live session's stats read zero (after /compact or an abort)", () => {
    const zero = { contextTokens: 0, contextWindow: null, contextPercent: null, cost: 0, cacheHitPercent: null }
    expect(printFactsOf(model({ stats: zero }), ["41k · $0.12"])).toEqual(["41k · $0.12"])
    expect(printFactsOf(model({ stats: zero }), [])).toEqual(["0 · $0.00"])
    expect(printFactsOf(model({ stats: zero, status: "exited" }), ["41k · $0.12"])).toEqual(["0 · $0.00"])
    expect(printFactsOf(model({ stats: { ...zero, contextTokens: 900 } }), ["41k · $0.12"])).toEqual(["900 · $0.00"])
  })

  test("the ⋯ holds the window share, the cache rate and the extension lines", () => {
    expect(
      moreFactsOf(model({ stats: { contextTokens: 41_200, contextWindow: 1_000_000, contextPercent: 4, cost: 0.12, cacheHitPercent: 40 }, statusLines: ["lsp: 2 servers"] })),
    ).toEqual(["context 4% of 1000k", "cache 40%", "lsp: 2 servers"])
  })
})
