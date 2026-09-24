import { describe, expect, test } from "bun:test"

import type { ChatModel } from "../chat/chat-session"
import { moreFactsOf, printFactsOf } from "./print-line"

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  busy: null,
  synced: true,
  epoch: 1,
  draft: "",
  draftVersion: 0,
  modelName: "Kimi K3",
  modelValue: "moonshot/kimi-k3",
  effort: "xhigh",
  chips: [],
  statusLine: null,
  program: { settings: [], commands: [], chips: [] },
  modes: [],
  outputRate: null,
  entries: [],
  forkMessages: [],
  live: null,
  queued: [],
  pendingRequests: [],
  exit: null,
  notices: [],
  ...overrides,
})

describe("the print line", () => {
  test("the facts print every one of the program's chips as given — the context reading, the cost, the cache rate, an extension's status — and match on none", () => {
    expect(printFactsOf(model())).toEqual([])
    expect(
      printFactsOf(model({ chips: [
        { id: "context", label: "context", value: "41.2k / 1m (4%)" }, { label: "cost", value: "$0.12" }, { label: "cache", value: "40%" }, { label: "lsp", value: "2 servers" },
      ] })),
    ).toEqual(["context 41.2k / 1m (4%) · cost $0.12 · cache 40% · lsp 2 servers"])
    expect(printFactsOf(model({ chips: [{ label: "context", value: "12%" }] }))).toEqual(["context 12%"])
    /* A chip a program labels "model" is its own words, printed like any other; the composer wears the model from the settings. */
    expect(printFactsOf(model({ chips: [{ label: "model", value: "Kimi K3" }] }))).toEqual(["model Kimi K3"])
  })

  test("the provider's output pace on the last rated reply closes the line, rounded to a whole token", () => {
    const chips = [
      { id: "context", label: "context", value: "533 / 1m (0.1%)" },
      { label: "cost", value: "$0.00" },
    ]
    expect(printFactsOf(model({ chips, outputRate: 47.6 }))).toEqual(["context 533 / 1m (0.1%) · cost $0.00 · 48 tok/s"])
    expect(printFactsOf(model({ chips, outputRate: null }))).toEqual(["context 533 / 1m (0.1%) · cost $0.00"])
    /* A bare pace with no chips' facts beside it is not a line. */
    expect(printFactsOf(model({ chips: [], outputRate: 48 }))).toEqual([])
  })

  test("the line keeps its last facts while a live session's chips fall silent (after a compaction or an abort)", () => {
    expect(printFactsOf(model({ chips: [] }), ["context 4% · cost $0.12"])).toEqual(["context 4% · cost $0.12"])
    expect(printFactsOf(model({ chips: [] }), [])).toEqual([])
    expect(printFactsOf(model({ chips: [], status: "exited" }), ["context 4%"])).toEqual([])
    expect(printFactsOf(model({ chips: [{ label: "context", value: "0%" }] }), ["context 4%"])).toEqual(["context 0%"])
  })

  test("the ⋯ keeps the agent's own hand line", () => {
    expect(moreFactsOf(model({ statusLine: "lsp: 2 servers" }))).toEqual(["lsp: 2 servers"])
    expect(moreFactsOf(model({ statusLine: null }))).toEqual([])
    expect(moreFactsOf(model({ statusLine: "  " }))).toEqual([])
  })
})
