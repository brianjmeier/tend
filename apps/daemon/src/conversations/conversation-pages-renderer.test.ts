import { expect, test } from "bun:test"
import { createConversationPager } from "./conversation-pages"
import { initialConversationState, withItems, type ConversationRow } from "./conversation-state"
import { createChatController } from "../../../../packages/renderer/src/chat/chat-session"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { TendChatPort } from "../../../../packages/protocol/src/client"
import type { ConversationItem } from "../../../../packages/tend/src/index"

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const agent = (...parts: ConversationItem["parts"]): ConversationItem => ({ role: "agent", parts })
const result = (callId: string, output: string): ConversationItem => ({ role: "tool", parts: [{ kind: "tool", callId, name: "read", state: "done", output }] })
const rowsOf = (items: readonly ConversationItem[]): ConversationRow[] => items.map((item, index) => ({ item, cursor: `id-${index}` }))

const world = (items: ConversationItem[]) => {
  const pager = createConversationPager()
  const state = { ...withItems(initialConversationState(1), rowsOf(items)), revision: 1 }
  const port: TendChatPort = {
    subscribe: (_id, handlers) => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({ kind: "snapshot", state: pager.snapshot("s", state) })
      return () => {}
    },
    transcript: async (_id, query) => {
      const answer = pager.read("s", state, query)
      return "kind" in answer ? answer : { ...answer, held: true }
    },
    prompt: async () => {}, draft: async () => {}, fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {}, respond: async () => {}, configure: async () => {},
    programs: async () => ({ currentProgram: "pi", programs: [] }),
  }
  const controller = createChatController(port, "s", { schedule: run => run(), timers: testClock().timers, mintId: () => "invocation" })
  return { controller, close: () => { controller.stop(); pager.close() } }
}

test("a result remains readable when its agent turn is deferred by the real pager", () => {
  const w = world([
    user("run"),
    agent({ kind: "text", text: "x".repeat(9000) }, { kind: "tool", callId: "tool-1", name: "read", state: "running", input: {} }),
    result("tool-1", "IMPORTANT_RESULT"),
  ])
  try { expect(JSON.stringify(w.controller.getModel().entries)).toContain("IMPORTANT_RESULT") }
  finally { w.close() }
})

test("results outside their owner's page remain readable and reconcile once when the owner loads", async () => {
  const w = world([
    user("run"),
    agent({ kind: "tool", callId: "tool-1", name: "read", state: "running", input: {} }),
    ...Array.from({ length: 350 }, (_, index) => result(index === 349 ? "tool-1" : `other-${index}`, index === 349 ? "IMPORTANT_RESULT" : `result-${index}`)),
  ])
  try {
    const before = w.controller.getModel().entries
    expect(before.length).toBeGreaterThan(0)
    const orphan = before.find(entry => entry.kind === "tool-result" && entry.tool.resultText === "IMPORTANT_RESULT")
    expect(orphan).toBeDefined()
    await w.controller.loadHistory("older")
    const after = w.controller.getModel().entries
    expect(after.filter(entry => JSON.stringify(entry).includes("IMPORTANT_RESULT"))).toHaveLength(1)
    expect(after.some(entry => entry.kind === "assistant" && entry.tools.some(tool => tool.resultText === "IMPORTANT_RESULT"))).toBe(true)
    expect(after.some(entry => entry.key === orphan!.key)).toBe(false)
  } finally { w.close() }
})

/* ————— a board-attached prompt, from send to settlement —————
 *
 * Brian's report of 2026-09-10: a long prompt with several boards attached
 * left three rows behind — Tend's own "Content deferred" sentence standing
 * where his words belong, his words stranded below the answer, and the
 * transcript saying live output was interrupted while the agent still ran.
 * The pager and the controller reproduce it together. */
const spoken = `I think we should list the tickets that I have in progress and go from there.\n\n[tend board]\nboard planning @1\n${"shape rect 0,0 100×100 long board station\n".repeat(250)}`

const live = () => {
  const pager = createConversationPager()
  const state = { ...withItems(initialConversationState(1), []), revision: 1 }
  let emit!: (line: Parameters<Parameters<TendChatPort["subscribe"]>[1]["onLine"]>[0]) => void
  const sent: string[] = []
  const port: TendChatPort = {
    subscribe: (_id, handlers) => {
      emit = handlers.onLine
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({ kind: "snapshot", state: pager.snapshot("s", state) })
      return () => {}
    },
    transcript: async (_id, query) => {
      const answer = pager.read("s", state, query)
      return "kind" in answer ? answer : { ...answer, held: true }
    },
    prompt: async (_id, message) => { sent.push(String(message)) },
    draft: async () => {}, fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {}, respond: async () => {}, configure: async () => {},
    programs: async () => ({ currentProgram: "pi", programs: [] }),
  }
  const controller = createChatController(port, "s", { schedule: run => run(), timers: testClock().timers, mintId: () => "invocation" })
  const publish = (items: ConversationItem[], revision: number, status: string) => {
    state.items = items.map(item => ({ item }))
    state.revision = revision
    state.status = status as typeof state.status
    emit({ kind: "snapshot", state: pager.snapshot("s", state) })
  }
  return { controller, pager, sent, publish, progress: (revision: number, item: ConversationItem) => emit({ kind: "progress", revision, event: pager.progress({ kind: "item", item }) }), close: () => { controller.stop(); pager.close() } }
}

test("a board-attached prompt lands once, in its own words, without stopping the live paint", async () => {
  const w = live()
  try {
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: spoken, attachments: [] })
    expect(w.sent).toHaveLength(1)
    const turn = user(spoken)
    const answer = agent({ kind: "text", text: "Pulling your tickets." })
    w.progress(2, turn)
    w.publish([turn, answer], 3, "running")

    const running = w.controller.getModel()
    // Bug 4: the prompt's own size never costs the answer its live paint.
    expect(running.interrupted).toBe(false)
    const users = running.entries.filter(entry => entry.kind === "user")
    // Bug 2: one row, not the confirmed copy plus the stranded original.
    expect(users).toHaveLength(1)
    // Bug 3: the row says what Brian wrote, and Tend's notice is not in it.
    expect(users[0]!.kind === "user" && users[0]!.text.startsWith("I think we should list the tickets")).toBe(true)
    expect(JSON.stringify(running.entries)).not.toContain("Content deferred")
    // …and in his own order, above the answer.
    expect(running.entries.findIndex(entry => entry.kind === "user"))
      .toBeLessThan(running.entries.findIndex(entry => entry.kind === "assistant"))
    // The page carried the head and Tend said so — and the words come back
    // whole, as his turn, from the entry's own reference.
    const omitted = users[0]!.kind === "user" ? users[0]!.omitted : null
    expect(omitted!.bytes).toBeGreaterThan(0)
    expect(await w.controller.completeEntry(w.controller.getModel().contentRefs![users[0]!.key]!)).toEqual({ complete: true })
    const whole = w.controller.getModel().entries.find(entry => entry.kind === "user")
    expect(whole?.kind === "user" ? whole.text : "").toBe(spoken)
    expect(whole?.kind === "user" ? whole.omitted : undefined).toBeNull()
    expect(w.controller.getModel().contentRefs).toEqual({})

    w.publish([turn, answer], 4, "idle")
    const settled = w.controller.getModel()
    expect(settled.entries.filter(entry => entry.kind === "user")).toHaveLength(1)
    expect(settled.interrupted).toBe(false)
    expect(settled.queued).toHaveLength(0)
  } finally { w.close() }
})

/* An entry can fit the snapshot's budget while its own progress envelope does
   not: the snapshot carries the words whole, the event carries a head and a
   witness. Both are the same message and must be counted once (Brian's second
   re-review). */
const borderline = "x".repeat(8120)

test("a turn carried whole by a snapshot and shaped in its event is one occurrence, event first", async () => {
  const w = live()
  try {
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: borderline, attachments: [] })
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: borderline, attachments: [] })
    const turn = user(borderline)
    w.progress(2, turn)
    w.publish([turn], 3, "running")
    const rows = w.controller.getModel().entries.filter(entry => entry.kind === "user")
    // One authoritative occurrence releases one send; the other is still in hand.
    expect(rows.filter(entry => entry.kind === "user" && entry.local === true)).toHaveLength(1)
    expect(rows).toHaveLength(2)
  } finally { w.close() }
})

test("a turn carried whole by a snapshot and shaped in its event is one occurrence, snapshot first", async () => {
  const w = live()
  try {
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: borderline, attachments: [] })
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: borderline, attachments: [] })
    const turn = user(borderline)
    w.publish([turn], 2, "running")
    w.progress(3, turn)
    const rows = w.controller.getModel().entries.filter(entry => entry.kind === "user")
    expect(rows.filter(entry => entry.kind === "user" && entry.local === true)).toHaveLength(1)
    expect(rows).toHaveLength(2)
  } finally { w.close() }
})

test("an enriched prompt claims the send that carried the file, not the plain one beside it", async () => {
  const w = live()
  try {
    const words = "inspect the screenshot"
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: words, attachments: [] })
    await w.controller.submit({
      recall: null,
      draftVersion: w.controller.getModel().draftVersion,
      message: words,
      attachments: [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }],
    })
    const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
    const withImage: ConversationItem = { role: "user", parts: [{ kind: "text", text: enriched }, { kind: "image", mimeType: "image/png" }], detail: { data: "A".repeat(12000) } }
    w.publish([withImage], 2, "running")
    const held = w.controller.getModel().entries.filter(entry => entry.kind === "user" && entry.local === true)
    /* Both say the same words, so the words cannot tell them apart: the one
       still in hand must be the plain send, carrying no image. */
    expect(held).toHaveLength(1)
    expect(held[0]!.kind === "user" && held[0]!.imageCount).toBe(0)
    /* …and the plain send is released by its own occurrence, arriving after
       the attachment's: nothing is left in hand and neither was double-counted. */
    w.publish([withImage, user(words)], 3, "running")
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user" && entry.local === true)).toHaveLength(0)
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user")).toHaveLength(2)
  } finally { w.close() }
})

test("a long plain prompt is not released by a file send that carried the same words", async () => {
  const w = live()
  try {
    const words = "x".repeat(9000)
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: words, attachments: [] })
    await w.controller.submit({
      recall: null,
      draftVersion: w.controller.getModel().draftVersion,
      message: words,
      attachments: [{ type: "file", machine: "local", id: "f1", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }],
    })
    const enriched = `${words}\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 12 bytes) is saved at: /tmp/notes.txt]`
    // The file send's own message is observed first; the plain one is still out.
    w.publish([user(enriched)], 2, "running")
    const held = w.controller.getModel().entries.filter(entry => entry.kind === "user" && entry.local === true)
    expect(held).toHaveLength(1)
    // The one still in hand is the plain send: it names no attached file.
    expect(held[0]!.kind === "user" ? held[0]!.attachmentNames ?? [] : ["?"]).toEqual([])
    w.publish([user(enriched), user(words)], 3, "running")
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user" && entry.local === true)).toHaveLength(0)
  } finally { w.close() }
})

test("a long prompt that carried a file is released by the hand that sent it", async () => {
  const w = live()
  try {
    const words = "Have a look at this and tell me what you see. ".repeat(200)
    await w.controller.submit({
      recall: null,
      draftVersion: w.controller.getModel().draftVersion,
      message: words,
      attachments: [{ type: "file", machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 12 }],
    })
    /* What the daemon actually sends the program: the words, then Tend's own
       manifest (conversation-host.ts). The page carries only the head of that. */
    const enriched = `${words}\n\n[tend attachments]\n[Attached file "shot.png" (image/png, 12 bytes) is saved at: /tmp/shot.png]`
    w.publish([user(enriched)], 2, "running")
    const rows = w.controller.getModel().entries.filter(entry => entry.kind === "user")
    expect(rows).toHaveLength(1)
    // Confirmed, not stranded: no local copy of the prompt is left in hand.
    expect(rows[0]!.kind === "user" && rows[0]!.local).toBe(false)
    expect(w.controller.getModel().queued).toHaveLength(0)
  } finally { w.close() }
})

test("two long prompts that open alike are two messages, and each releases only itself", async () => {
  const w = live()
  try {
    const shared = "I think we should list the tickets that I have in progress. ".repeat(40)
    const first = `${shared}FIRST`
    const second = `${shared}SECOND`
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: first, attachments: [] })
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: second, attachments: [] })
    /* The page carries only the head both share; the witness beside it is
       what tells them apart. */
    w.publish([user(second)], 2, "running")
    const rows = w.controller.getModel().entries.filter(entry => entry.kind === "user")
    const held = rows.filter(entry => entry.kind === "user" && entry.local === true)
    expect(rows).toHaveLength(2)
    expect(held).toHaveLength(1)
    expect(held[0]!.kind === "user" && held[0]!.text.endsWith("FIRST")).toBe(true)
    w.publish([user(second), user(first)], 3, "running")
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user" && entry.local === true)).toHaveLength(0)
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user")).toHaveLength(2)
  } finally { w.close() }
})

test("two identical oversized sends stay two rows, and each releases its own custody", async () => {
  const w = live()
  try {
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: spoken, attachments: [] })
    await w.controller.submit({ recall: null, draftVersion: w.controller.getModel().draftVersion, message: spoken, attachments: [] })
    expect(w.sent).toHaveLength(2)
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user")).toHaveLength(2)
    /* The page carries only the head the two copies share; the fingerprint
       witness beside each row is the sole thing that tells them apart. */
    w.publish([user(spoken)], 2, "running")
    expect(w.controller.getModel().entries.filter(entry => entry.kind === "user")).toHaveLength(2)
    w.publish([user(spoken), user(spoken)], 3, "running")
    const entries = w.controller.getModel().entries.filter(entry => entry.kind === "user")
    expect(entries).toHaveLength(2)
    expect(entries.every(entry => entry.kind === "user" && entry.local === false)).toBe(true)
  } finally { w.close() }
})
