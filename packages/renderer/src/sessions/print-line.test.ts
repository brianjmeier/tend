import { describe, expect, test } from "bun:test"

import type { ChatModel } from "../chat/chat-session"
import { moreFactsOf, printFactsOf } from "./print-line"

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  synced: true,
  epoch: 1,
  draft: "",
  draftVersion: 0,
  checkingDelivery: false,
  modelName: "Kimi K3",
  thinkingLevel: "xhigh",
  stats: null,
  outputRate: null,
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
  test("the facts print used tokens, total window, percentage and cost together", () => {
    expect(printFactsOf(model())).toEqual([])
    expect(
      printFactsOf(model({ stats: { contextTokens: 41_200, contextWindow: 1_000_000, contextPercent: 4, cost: 0.12, cacheHitPercent: null } })),
    ).toEqual(["41.2k / 1m (4%) · $0.12"])
    expect(printFactsOf(model({ stats: { contextTokens: 900, contextWindow: null, contextPercent: null, cost: 12.4, cacheHitPercent: 3 } }))).toEqual([
      "900 · $12",
    ])
  })

  test("the provider's output pace on the last rated reply closes the line, rounded to a whole token", () => {
    const stats = { contextTokens: 533, contextWindow: 1_000_000, contextPercent: 0.1, cost: 0, cacheHitPercent: null }
    expect(printFactsOf(model({ stats, outputRate: 47.6 }))).toEqual(["533 / 1m (0.1%) · $0.00 · 48 tok/s"])
    expect(printFactsOf(model({ stats, outputRate: null }))).toEqual(["533 / 1m (0.1%) · $0.00"])
    expect(printFactsOf(model({ stats: null, outputRate: 48 }))).toEqual([])
  })

  test("the line keeps its last facts while a live session's stats read zero (after /compact or an abort)", () => {
    const zero = { contextTokens: 0, contextWindow: null, contextPercent: null, cost: 0, cacheHitPercent: null }
    expect(printFactsOf(model({ stats: zero }), ["41.2k / 1m (4%) · $0.12"])).toEqual(["41.2k / 1m (4%) · $0.12"])
    expect(printFactsOf(model({ stats: zero }), [])).toEqual(["0 · $0.00"])
    expect(printFactsOf(model({ stats: zero, status: "exited" }), ["41k · $0.12"])).toEqual(["0 · $0.00"])
    expect(printFactsOf(model({ stats: { ...zero, contextTokens: 900 } }), ["41k · $0.12"])).toEqual(["900 · $0.00"])
  })

  test("raw zero and null statistics remain facts on the chat model", () => {
    const stats = { contextTokens: 0, contextWindow: null, contextPercent: 0, cost: null, cacheHitPercent: 0 }
    const current = model({ stats })
    expect(current.stats).toEqual(stats)
    expect(printFactsOf(current)).toEqual(["0 (0%)"])
    expect(moreFactsOf(current)).toEqual(["cache 0%"])
  })

  test("the ⋯ keeps secondary cache and extension facts after context moves onto the line", () => {
    expect(
      moreFactsOf(model({ stats: { contextTokens: 41_200, contextWindow: 1_000_000, contextPercent: 4, cost: 0.12, cacheHitPercent: 40 }, statusLines: ["lsp: 2 servers"] })),
    ).toEqual(["cache 40%", "lsp: 2 servers"])
  })
})
