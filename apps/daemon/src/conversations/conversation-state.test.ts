import { describe, expect, test } from "bun:test"

import {
  baseStatusOf,
  contextPercentOf,
  initialConversationState,
  reduceConversationEvent,
  sentAfter,
  settingOf,
  summarizeConversation,
  withConversationDraft,
  withEffortSetting,
  withExit,
  withItems,
  withLimitStanding,
  withRequestAnswered,
  withRest,
  withStop,
  RESERVED_SETTINGS,
  stationTitlesOf,
  type ConversationState,
} from "./conversation-state"
import { emptyStateDocument } from "../state/state-document"
import type { ConversationAskRequest, ConversationEvent } from "../../../../packages/tend/src/index"
import { CONVERSATION_SENT_MAX } from "../../../../packages/protocol/src/wire-vocabulary"

describe("the titles a transcript reads stations and their actions by", () => {
  const document = {
    ...emptyStateDocument(),
    stations: [{ id: "prs", title: "Pull Requests", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [], actions: [{ name: "squash", title: "Squash", takesInput: true }] }],
  }
  const titles = stationTitlesOf(() => document)

  test("a station and a titled action read by their titles", () => {
    expect(titles.station("prs")).toBe("Pull Requests")
    expect(titles.action("prs", "squash")).toBe("Squash")
  })

  test("an untitled action, or one the station no longer names, reads as its name; a gone station as its id", () => {
    expect(titles.action("prs", "report")).toBe("report")
    expect(titles.station("gone")).toBe("gone")
    expect(titles.action("gone", "fix")).toBe("fix")
  })
})

const fold = (events: readonly ConversationEvent[], from: ConversationState = initialConversationState(1)) =>
  events.reduce((state, event) => reduceConversationEvent(state, event).state, from)

const ask = (requestId: string, rest: Partial<ConversationAskRequest> = {}): ConversationAskRequest =>
  ({ requestId, kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], ...rest })

describe("the daemon-owned draft", () => {
  test("is snapshot state with a monotonic revision", () => {
    const initial = initialConversationState(1, "from the record")
    const edited = withConversationDraft(initial, "from another device")

    expect(initial.draft).toBe("from the record")
    expect(edited.draft).toBe("from another device")
    expect(edited.revision).toBe(initial.revision + 1)
    expect(withConversationDraft(edited, edited.draft)).toBe(edited)
  })

  test("a program can return words to the composer", () => {
    const { state, coarse } = reduceConversationEvent(initialConversationState(1), { kind: "draft", text: "my precious draft" })
    expect(state.draft).toBe("my precious draft")
    expect(state.revision).toBe(1)
    expect(coarse).toBe(true)
  })
})

describe("the sent list", () => {
  test("keeps the newest words once each, and not blank ones", () => {
    expect(sentAfter(["a"], " b ")).toEqual(["a", "b"])
    const same = ["a", "b"]
    expect(sentAfter(same, "b")).toBe(same)
    expect(sentAfter(same, "   ")).toBe(same)
  })

  test("keeps the newest hundred, whatever their length", () => {
    const full = Array.from({ length: CONVERSATION_SENT_MAX }, (_, at) => `m${at}`)
    expect(sentAfter(full, "next")).toEqual([...full.slice(1), "next"])
    const long = "x".repeat(100 * 1024)
    expect(sentAfter(["a"], long)).toEqual(["a", long])
  })
})

describe("the run pill", () => {
  test("status moves coarsely, and only when it moves", () => {
    const started = reduceConversationEvent(initialConversationState(1), { kind: "status", status: "running" })
    expect(started.state.status).toBe("running")
    expect(started.coarse).toBe(true)
    const again = reduceConversationEvent(started.state, { kind: "status", status: "running" })
    expect(again.coarse).toBe(false)
    expect(again.state.revision).toBe(started.state.revision + 1)
  })

  test("the program's busy word rides beside the status and maps onto the wire's compacting", () => {
    const busy = fold([{ kind: "status", status: "running", busy: "compacting" }])
    expect(busy.busy).toBe("compacting")
    expect(summarizeConversation(busy).status).toBe("compacting")
    const done = fold([{ kind: "status", status: "idle" }], busy)
    expect(done.busy).toBeNull()
    expect(summarizeConversation(done).status).toBe("idle")
  })

  test("a turn that ended in the program's error reads failed, never idle, until the next turn starts", () => {
    const error = { role: "agent" as const, parts: [{ kind: "text" as const, text: "" }, { kind: "note" as const, text: "401 invalid x-api-key", note: "error" as const }] }
    const failed = fold([{ kind: "status", status: "running" }, { kind: "item", item: error }, { kind: "status", status: "idle" }, { kind: "settled" }])
    expect(summarizeConversation(failed).status).toBe("failed")
    expect(summarizeConversation(withItems(failed, [{ item: error, cursor: "e1" }])).status).toBe("failed")
    expect(summarizeConversation(withItems(failed, [])).status).toBe("failed")
    expect(summarizeConversation(withExit(failed, { code: 1 })).status).toBe("exited")
    expect(baseStatusOf(summarizeConversation(failed).status)).toBe("idle")

    const retried = fold([{ kind: "status", status: "running" }], failed)
    expect(summarizeConversation(retried).status).toBe("running")
    const recovered = fold([{ kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "Done." }] } }, { kind: "status", status: "idle" }], retried)
    expect(summarizeConversation(recovered).status).toBe("idle")
  })

  test("a system notice or a stop the person asked for is no failure", () => {
    for (const note of ["system", "aborted"] as const) {
      const noticed = fold([
        { kind: "status", status: "running" },
        { kind: "item", item: { role: "note", parts: [{ kind: "note", text: "words", note }] } },
        { kind: "status", status: "idle" },
      ])
      expect(summarizeConversation(noticed).status).toBe("idle")
    }
  })

  test("a turn stop asked of a failed turn leaves its glance alone", () => {
    const failed = fold([{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "boom", note: "error" }] } }, { kind: "status", status: "idle" }])
    expect(withStop(summarizeConversation(failed), { kind: "turn", by: "tend" }).status).toBe("failed")
    expect(withStop(summarizeConversation(failed), { kind: "child", by: "tend" }).status).toBe("stopping")
  })

  test("settled, deltas, pages, cursors and stray outcomes are paint: the revision moves, the snapshot stays", () => {
    const before = { ...initialConversationState(1), status: "running" as const }
    for (const event of [
      { kind: "settled" },
      { kind: "delta", delta: { part: 0, op: "append", text: "x" } },
      { kind: "history", items: [] },
      { kind: "resume", resume: { id: "x" } },
      { kind: "accepted", commandId: "c" },
      { kind: "refused", commandId: "c", message: "no" },
    ] as const satisfies readonly ConversationEvent[]) {
      const { state, coarse } = reduceConversationEvent(before, event)
      expect(coarse).toBe(false)
      expect(state.revision).toBe(before.revision + 1)
      expect({ ...state, revision: before.revision }).toEqual(before)
    }
  })
})

describe("the program's own background work", () => {
  test("the background event sets the open-task count and clears it back to none", () => {
    expect(initialConversationState(1).backgroundTasks).toBe(0)
    const opened = fold([{ kind: "background", tasks: 2 }])
    expect(opened.backgroundTasks).toBe(2)
    const closed = fold([{ kind: "background", tasks: 0 }], opened)
    expect(closed.backgroundTasks).toBe(0)
  })

  test("the session summary stations read carries the open-task count while tasks run, and drops it when they end", () => {
    const idle = fold([{ kind: "status", status: "idle" }])
    expect(summarizeConversation(idle).backgroundTasks).toBeUndefined()
    const opened = fold([{ kind: "background", tasks: 2 }], idle)
    expect(summarizeConversation(opened)).toMatchObject({ status: "idle", backgroundTasks: 2 })
    expect(summarizeConversation(fold([{ kind: "background", tasks: 1 }], opened)).backgroundTasks).toBe(1)
    expect(summarizeConversation(fold([{ kind: "background", tasks: 0 }], opened)).backgroundTasks).toBeUndefined()
  })
})

describe("the usage limit", () => {
  const warning = { window: "seven_day", resetsAt: "2026-09-23T03:00:00.000Z", utilization: 0.42, exhausted: false, detail: "42% used." }
  const spent = { window: "five_hour", resetsAt: "2026-09-16T16:20:00.000Z", exhausted: true, detail: "You've hit your usage limit." }

  test("a reported limit is snapshot truth, replaced whole by the next", () => {
    const reported = reduceConversationEvent(initialConversationState(1), { kind: "limit", limit: warning })
    expect(reported.coarse).toBe(true)
    expect(reported.state.limit).toEqual(warning)
    expect(fold([{ kind: "limit", limit: spent }], reported.state).limit).toEqual(spent)
  })

  test("the turn that reported it settles with it standing", () => {
    const failed = fold([{ kind: "status", status: "running" }, { kind: "limit", limit: spent }, { kind: "status", status: "idle" }, { kind: "settled" }])
    expect(failed.limit).toEqual(spent)
  })

  test("the next turn that settles without reporting one clears it", () => {
    const failed = fold([{ kind: "limit", limit: spent }, { kind: "settled" }])
    const cleared = reduceConversationEvent(fold([{ kind: "status", status: "running" }, { kind: "status", status: "idle" }], failed), { kind: "settled" })
    expect(cleared.state.limit).toBeUndefined()
    expect(cleared.coarse).toBe(true)
  })

  test("a turn that reports it again keeps it standing", () => {
    const failed = fold([{ kind: "limit", limit: spent }, { kind: "settled" }])
    expect(fold([{ kind: "limit", limit: spent }, { kind: "settled" }], failed).limit).toEqual(spent)
  })
})

describe("the transcript", () => {
  test("items append as the program completes them; the reconcile replaces them whole", () => {
    const item = { role: "agent" as const, parts: [{ kind: "text" as const, text: "hello" }] }
    const painted = reduceConversationEvent(initialConversationState(1), { kind: "item", item, cursor: "e1" })
    expect(painted.coarse).toBe(false)
    expect(painted.state.items).toEqual([{ item, cursor: "e1" }])
    const cursorless = reduceConversationEvent(painted.state, { kind: "item", item })
    expect(cursorless.state.items[1]).toEqual({ item })
    const reconciled = withItems(cursorless.state, [{ item, cursor: "e1" }])
    expect(reconciled.items).toHaveLength(1)
    expect(reconciled.revision).toBe(cursorless.state.revision + 1)
  })
})

describe("the asks", () => {
  test("a request stands pending until answered — whoever answered it", () => {
    const asked = reduceConversationEvent(initialConversationState(1), { kind: "request", ask: ask("r1", { title: "Run it?" }) })
    expect(asked.coarse).toBe(true)
    expect(asked.state.pendingRequests.map(pending => pending.requestId)).toEqual(["r1"])
    expect(summarizeConversation(asked.state)).toMatchObject({ status: "waiting", pendingRequests: 1, question: "Run it?" })
    const answered = reduceConversationEvent(asked.state, { kind: "answered", requestId: "r1" })
    expect(answered.coarse).toBe(true)
    expect(answered.state.pendingRequests).toEqual([])
    expect(summarizeConversation(answered.state).status).toBe("idle")
    const twice = reduceConversationEvent(answered.state, { kind: "answered", requestId: "r1" })
    expect(twice.coarse).toBe(false)
  })

  test("several asks may stand; a re-asked id replaces its earlier self", () => {
    const two = fold([{ kind: "request", ask: ask("a") }, { kind: "request", ask: ask("b") }])
    expect(two.pendingRequests.map(pending => pending.requestId)).toEqual(["a", "b"])
    const replaced = fold([{ kind: "request", ask: ask("a", { title: "again" }) }], two)
    expect(replaced.pendingRequests.map(pending => `${pending.requestId}:${pending.title ?? ""}`)).toEqual(["b:", "a:again"])
  })

  test("an ask Tend answered leaves at once, with its detail never read", () => {
    const asked = fold([{ kind: "request", ask: ask("r1", { detail: { method: "confirm", secret: "never printed" } }) }])
    const answered = withRequestAnswered(asked, "r1")
    expect(answered.pendingRequests).toEqual([])
    expect(answered.revision).toBe(asked.revision + 1)
  })

  test("the glance carries the ask's shape: each option its exact value beside a clipped label, a secret's address, a text ask bare", () => {
    const select = fold([{ kind: "request", ask: { requestId: "s", kind: "select", message: "Which scope?\nMore words", options: [{ value: "d", label: "dashboard-only" }, { value: "x".repeat(200), label: "y".repeat(200) }] } }])
    expect(summarizeConversation(select)).toMatchObject({ question: "Which scope?", ask: { requestId: "s", kind: "select", options: [{ value: "d", label: "dashboard-only" }, { value: "x".repeat(200), label: `${"y".repeat(139)}…` }] } })
    const twins = fold([{ kind: "request", ask: { requestId: "t", kind: "permission", options: [
      { value: "permit-always", label: `${"z".repeat(140)}a` },
      { value: "permit-once", label: `${"z".repeat(140)}b` },
    ] } }])
    expect(summarizeConversation(twins).ask).toEqual({ requestId: "t", kind: "permission", options: [
      { value: "permit-always", label: `${"z".repeat(139)}…` },
      { value: "permit-once", label: `${"z".repeat(139)}…` },
    ] })
    const secret = fold([{ kind: "request", ask: { requestId: "k", kind: "secret", open: "https://example.test/login" } }])
    expect(summarizeConversation(secret).ask).toEqual({ requestId: "k", kind: "secret", open: "https://example.test/login" })
    const text = fold([{ kind: "request", ask: { requestId: "t", kind: "text", message: "" } }])
    expect(summarizeConversation(text).ask).toEqual({ requestId: "t", kind: "text" })
    expect(Object.hasOwn(summarizeConversation(text), "question")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(initialConversationState(1)), "ask")).toBe(false)
  })

  test("a questions ask keeps every question id and exact value, clipping only the display lines", () => {
    const long = "y".repeat(200)
    const asked = fold([{ kind: "request", ask: { requestId: "g", kind: "questions", title: "A few things", questions: [
      { id: "scope", kind: "select", title: "Which scope?", options: [
        { value: "dashboard", label: "dashboard-only", description: "the small one" },
        { value: "x".repeat(180), label: long, description: "d".repeat(200) },
      ] },
      { id: "lane", kind: "select", message: "Which lane?", multiple: true, allowFreeform: true, options: [{ value: "one", label: "One" }] },
      { id: "why", kind: "text", placeholder: "Why?" },
      { id: "code", kind: "secret", open: "https://example.test/sign-in" },
    ] } }])
    expect(summarizeConversation(asked).question).toBe("A few things")
    expect(summarizeConversation(asked).ask).toEqual({ requestId: "g", kind: "questions", questions: [
      { id: "scope", kind: "select", title: "Which scope?", options: [
        { value: "dashboard", label: "dashboard-only", description: "the small one" },
        { value: "x".repeat(180), label: `${"y".repeat(139)}…`, description: `${"d".repeat(139)}…` },
      ] },
      { id: "lane", kind: "select", message: "Which lane?", options: [{ value: "one", label: "One" }], allowFreeform: true, multiple: true },
      { id: "why", kind: "text", placeholder: "Why?" },
      { id: "code", kind: "secret", open: "https://example.test/sign-in" },
    ] })
    const twins = fold([{ kind: "request", ask: { requestId: "tw", kind: "questions", questions: [
      { id: "pick", kind: "select", title: "Pick", options: [
        { value: "first", label: "Same label", description: "the first" },
        { value: "second", label: "Same label", description: "the second" },
      ] },
    ] } }])
    expect(summarizeConversation(twins).ask).toEqual({ requestId: "tw", kind: "questions", questions: [
      { id: "pick", kind: "select", title: "Pick", options: [
        { value: "first", label: "Same label", description: "the first" },
        { value: "second", label: "Same label", description: "the second" },
      ] },
    ] })
    const multiple = fold([{ kind: "request", ask: { requestId: "m", kind: "select", multiple: true, options: [{ value: "a", label: "A" }] } }])
    expect(summarizeConversation(multiple).ask).toEqual({ requestId: "m", kind: "select", options: [{ value: "a", label: "A" }], multiple: true })
  })
})

describe("the hand line, the chips and the program's description", () => {
  test("the hand line is one coarse sentence, clamped on the glance and silent once the agent is gone", () => {
    const narrated = reduceConversationEvent(initialConversationState(1), { kind: "statusLine", text: "tending the garden" })
    expect(narrated.coarse).toBe(true)
    expect(summarizeConversation(narrated.state).statusLine).toBe("tending the garden")
    expect(reduceConversationEvent(narrated.state, { kind: "statusLine", text: "tending the garden" }).coarse).toBe(false)
    const long = fold([{ kind: "statusLine", text: "z".repeat(300) }])
    expect(summarizeConversation(long).statusLine).toHaveLength(140)
    const cleared = fold([{ kind: "statusLine", text: null }], narrated.state)
    expect(Object.hasOwn(summarizeConversation(cleared), "statusLine")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(withExit(narrated.state, { code: 0 })), "statusLine")).toBe(false)
  })

  test("chips replace whole; the chip with the reserved `context` id is the glance's percentage, its label never matched", () => {
    const state = fold([{ kind: "chips", chips: [{ label: "wearing", value: "Fake Pi" }, { id: "context", label: "context", value: "42%" }] }])
    expect(state.chips).toHaveLength(2)
    expect(summarizeConversation(state).contextPercent).toBe(42)
    expect(contextPercentOf([{ id: "context", label: "room used", value: "41.2k / 1m (4%)" }])).toBe(4)
    expect(contextPercentOf([{ label: "context", value: "42%" }])).toBeUndefined()
    const replaced = fold([{ kind: "chips", chips: [{ id: "context", label: "context", value: "lots" }] }], state)
    expect(replaced.chips).toEqual([{ id: "context", label: "context", value: "lots" }])
    expect(Object.hasOwn(summarizeConversation(replaced), "contextPercent")).toBe(false)
  })

  test("described merges by top-level key; the reserved model and effort settings dress the glance", () => {
    const first = reduceConversationEvent(initialConversationState(1), { kind: "described", program: { label: "pi", settings: [
      { id: "model", label: "Model", kind: "choice", value: "fake/fake-pi", options: [{ value: "fake/fake-pi", label: "Fake Pi" }] },
      { id: "effort", label: "Thinking", kind: "choice", value: "high", options: [] },
    ] } })
    expect(first.coarse).toBe(true)
    expect(summarizeConversation(first.state)).toMatchObject({ model: "Fake Pi", thinkingLevel: "high" })
    const second = fold([{ kind: "described", program: { commands: [{ id: "compact", label: "/compact" }] } }], first.state)
    expect(second.program.label).toBe("pi")
    expect(second.program.settings).toHaveLength(2)
    expect(second.program.commands).toEqual([{ id: "compact", label: "/compact" }])
    const bare = fold([{ kind: "described", program: { settings: [{ id: "model", label: "Model", kind: "choice", value: "custom", options: [] }] } }])
    expect(summarizeConversation(bare).model).toBe("custom")
  })

  test("the model and effort a record kept stand in on the glance only until the program describes itself, and never over its word", () => {
    const kept = { model: "Default (recommended)", thinkingLevel: "high" }
    const silent = initialConversationState(2)
    expect(summarizeConversation(silent, kept)).toMatchObject(kept)
    expect(Object.hasOwn(summarizeConversation(silent), "model")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(silent), "thinkingLevel")).toBe(false)
    const listed = fold([{ kind: "described", program: { settings: [{ id: "model", label: "Model", kind: "choice", options: [{ value: "opus", label: "Opus" }] }] } }], silent)
    expect(Object.hasOwn(summarizeConversation(listed, kept), "model")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(listed, kept), "thinkingLevel")).toBe(false)
    const named = fold([{ kind: "described", program: { settings: [{ id: "model", label: "Model", kind: "choice", value: "opus", options: [{ value: "opus", label: "Opus" }] }] } }], silent)
    expect(summarizeConversation(named, kept)).toMatchObject({ model: "Opus" })
    expect(Object.hasOwn(summarizeConversation(named, kept), "thinkingLevel")).toBe(false)
    const atEffort = fold([{ kind: "described", program: { settings: [
      { id: "model", label: "Model", kind: "choice", value: "opus", options: [{ value: "opus", label: "Opus" }] },
      { id: "effort", label: "Effort", kind: "text", value: "low" },
    ] } }], silent)
    expect(summarizeConversation(atEffort, kept)).toMatchObject({ model: "Opus", thinkingLevel: "low" })
    const listedEffort = fold([{ kind: "described", program: { settings: [{ id: "effort", label: "Effort", kind: "choice", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }] }] } }], silent)
    expect(Object.hasOwn(summarizeConversation(listedEffort, kept), "thinkingLevel")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(listedEffort, kept), "model")).toBe(false)
    const bare = fold([{ kind: "described", program: { label: "Bare" } }], silent)
    expect(Object.hasOwn(summarizeConversation(bare, kept), "model")).toBe(false)
    expect(Object.hasOwn(summarizeConversation(bare, kept), "thinkingLevel")).toBe(false)
    const listedAgain = fold([{ kind: "described", program: { settings: [{ id: "model", label: "Model", kind: "choice", options: [{ value: "opus", label: "Opus" }] }] } }], listed)
    expect(Object.hasOwn(summarizeConversation(listedAgain, kept), "model")).toBe(false)
  })

  test("the queue is snapshot state, each entry named by its delivery", () => {
    const { state, coarse } = reduceConversationEvent(initialConversationState(1), { kind: "queue", queued: [{ delivery: "queue", message: "after this" }] })
    expect(coarse).toBe(true)
    expect(state.queue).toEqual([{ delivery: "queue", message: "after this" }])
  })
})

describe("a program's widgets", () => {
  const widget = (key: string, lines: readonly string[] | null, placement: "aboveEditor" | "belowEditor" = "aboveEditor"): ConversationEvent =>
    ({ kind: "widget", key, placement, lines })

  test("replace by key, clear on null, and keep their placements apart", () => {
    let reduction = reduceConversationEvent(initialConversationState(1), widget("clock", ["10:00"]))
    expect(reduction.coarse).toBe(true)
    reduction = reduceConversationEvent(reduction.state, widget("clock", ["10:01"]))
    expect(reduction.state.widgets).toEqual([{ key: "clock", placement: "aboveEditor", lines: ["10:01"] }])
    reduction = reduceConversationEvent(reduction.state, widget("hint", ["press enter"], "belowEditor"))
    expect(reduction.state.widgets.map(entry => entry.key)).toEqual(["clock", "hint"])
    const same = reduceConversationEvent(reduction.state, widget("hint", ["press enter"], "belowEditor"))
    expect(same.coarse).toBe(false)
    const cleared = reduceConversationEvent(reduction.state, widget("clock", null))
    expect(cleared.coarse).toBe(true)
    expect(cleared.state.widgets.map(entry => entry.key)).toEqual(["hint"])
    expect(reduceConversationEvent(cleared.state, widget("clock", null)).coarse).toBe(false)
  })

  test("refuses a key or line past its bound with a fixed diagnostic and no program text", () => {
    const longKey = reduceConversationEvent(initialConversationState(1), widget("k".repeat(129), ["x"]))
    expect(longKey.state.widgets).toEqual([])
    expect(longKey.diagnostic).toMatch(/key exceeded 128/)
    const longLine = reduceConversationEvent(initialConversationState(1), widget("ok", ["x".repeat(64 * 1024 + 1)]))
    expect(longLine.diagnostic).toMatch(/line exceeded 64 KiB/)
    expect(longLine.diagnostic).not.toContain("xxxx")
  })

  test("caps the widget count and the whole widget state", () => {
    let held = initialConversationState(1)
    for (let n = 0; n < 64; n += 1) held = reduceConversationEvent(held, widget(`w${n}`, ["line"])).state
    const overflow = reduceConversationEvent(held, widget("one-more", ["line"]))
    expect(overflow.diagnostic).toMatch(/64 widgets/)
    expect(reduceConversationEvent(held, widget("w3", ["replaced"])).state.widgets).toHaveLength(64)
    const huge = reduceConversationEvent(initialConversationState(1), widget("huge", Array.from({ length: 17 }, () => "x".repeat(64 * 1024))))
    expect(huge.diagnostic).toMatch(/1 MiB/)
  })
})

describe("the effort setting the daemon projects", () => {
  const withSettings = (settings: ConversationState["program"]["settings"]) =>
    fold([{ kind: "described", program: { settings: [...settings] } }])

  test("kind none removes any effort setting and bumps the revision; without one it is the same state", () => {
    const has = withSettings([{ id: "model", label: "Model", kind: "choice", options: [] }, { id: RESERVED_SETTINGS.effort, label: "Effort", kind: "choice", options: [{ value: "low", label: "low" }] }])
    const removed = withEffortSetting(has, { kind: "none" }, undefined)
    expect(settingOf(removed.program, RESERVED_SETTINGS.effort)).toBeUndefined()
    expect(removed.revision).toBe(has.revision + 1)
    const none = withSettings([{ id: "model", label: "Model", kind: "choice", options: [] }])
    expect(withEffortSetting(none, { kind: "none" }, undefined)).toBe(none)
  })

  test("kind live keeps the described choice, its label, options and value", () => {
    const described = withSettings([{ id: RESERVED_SETTINGS.effort, label: "Reasoning (next turn)", kind: "choice", value: "medium", worn: true, options: [{ value: "low", label: "low" }, { value: "medium", label: "medium" }] }])
    const state = withEffortSetting(described, { kind: "live", levels: ["low", "high"] }, undefined)
    expect(state).toBe(described)
    const setting = settingOf(state.program, RESERVED_SETTINGS.effort)
    expect(setting).toMatchObject({ id: RESERVED_SETTINGS.effort, label: "Reasoning (next turn)", kind: "choice", value: "medium" })
    expect(setting?.kind === "choice" ? setting.options : []).toEqual([{ value: "low", label: "low" }, { value: "medium", label: "medium" }])
  })

  test("kind relaunch with no described setting writes the levels and the worn value", () => {
    const described = withSettings([{ id: RESERVED_SETTINGS.model, label: "Model", kind: "choice", options: [] }])
    const state = withEffortSetting(described, { kind: "relaunch", levels: ["low", "high"] }, "high")
    expect(settingOf(state.program, RESERVED_SETTINGS.effort)).toEqual({ id: RESERVED_SETTINGS.effort, label: "Effort", kind: "choice", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }], value: "high" })
    expect(state.revision).toBe(described.revision + 1)
  })

  test("a program that has not described itself yet is left alone", () => {
    const bare = initialConversationState(1)
    expect(withEffortSetting(bare, { kind: "relaunch", levels: ["low", "high"] }, "high")).toBe(bare)
  })

  test("the worn value fills a described setting that names none, and an unchanged projection is the same object", () => {
    const described = withSettings([{ id: RESERVED_SETTINGS.effort, label: "Effort", kind: "choice", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }] }])
    const worn = withEffortSetting(described, { kind: "live", levels: ["low", "high"] }, "low")
    expect(settingOf(worn.program, RESERVED_SETTINGS.effort)).toMatchObject({ value: "low" })
    expect(withEffortSetting(worn, { kind: "live", levels: ["low", "high"] }, "low")).toBe(worn)
  })
})

describe("the exit", () => {
  test("rests the pill, drops every ask, keeps the program's reason", () => {
    const waiting = fold([{ kind: "status", status: "running", busy: "compacting" }, { kind: "request", ask: ask("r1") }])
    const { state, coarse } = reduceConversationEvent(waiting, { kind: "exited", code: 3, reason: "died on request" })
    expect(coarse).toBe(true)
    expect(state).toMatchObject({ status: "exited", busy: null, pendingRequests: [], exit: { code: 3, reason: "died on request" } })
    expect(summarizeConversation(state)).toMatchObject({ status: "exited", pendingRequests: 0 })
    expect(Object.hasOwn(summarizeConversation(state), "question")).toBe(false)
  })

  test("a rest is not an exit: it rests the pill without a code, clearing busy and asks", () => {
    const waiting = fold([{ kind: "status", status: "running", busy: "compacting" }, { kind: "request", ask: ask("r1") }])
    const rested = withRest(waiting)
    expect(rested).toMatchObject({ status: "exited", busy: null, pendingRequests: [], exit: null })
    expect(rested.revision).toBe(waiting.revision + 1)
    expect(summarizeConversation(rested)).toMatchObject({ status: "exited", pendingRequests: 0 })
  })
})

describe("a spent limit's standing", () => {
  test("names the account and what Tend did on a spent limit, and leaves a warning as heard", () => {
    const spent = fold([{ kind: "limit", limit: { window: "five_hour", exhausted: true, detail: "spent", reason: "You've hit your individual spend limit" } }])
    const stood = withLimitStanding(spent, { account: "work", meanwhile: { kind: "held", until: "2026-10-30T11:20:00Z" } })
    expect(stood.limit).toEqual({ window: "five_hour", exhausted: true, detail: "spent", reason: "You've hit your individual spend limit", account: "work", meanwhile: { kind: "held", until: "2026-10-30T11:20:00Z" } })
    expect(stood.revision).toBe(spent.revision + 1)
    const warned = fold([{ kind: "limit", limit: { window: "five_hour", exhausted: false, utilization: 0.9, detail: "warned" } }])
    expect(withLimitStanding(warned, { account: "work" })).toBe(warned)
  })
})
