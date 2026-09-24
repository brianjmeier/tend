import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendChatPort } from "../../../packages/protocol/src/client"
import { encodeBase64 } from "../../../packages/protocol/src/frames"
import type { ConversationPage, ConversationRead } from "../../../packages/protocol/src/conversation-pages"
import { presentFixtureContext } from "./presentation-fixtures"

/** Entirely synthetic. No route, filesystem, installed daemon or provider is
 * consulted; only the real renderer and its ordinary port contract are used. */
export const createConversationPagesFixture = () => {
  const session: TendBoardSession = {
    id: "synthetic-paged-session", displayName: "Synthetic paged conversation", alive: true,
    machine: "local", terminal: "pi", mail: { revision: 0, count: 0 },
    card: { context: null, agent: null },
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
  }
  const context: TendBoardStation = presentFixtureContext({
    id: "synthetic-pages", title: "Synthetic pages", updatedRevision: 1,
    draw: null, view: null, pendingVersion: null, frame: null, sessions: [session],
  })
  const detailBytes = new TextEncoder().encode(JSON.stringify({
    type: "synthetic-unrecognized-payload",
    description: "Exact original JSON, available in bounded UTF-8 segments.",
    data: "Synthetic output 😀\n".repeat(50_000),
    finalMarker: "END OF SYNTHETIC CONTENT",
  }))
  /* A board-attached prompt, as the pager carries one: the author's own head
     first, its remainder counted, its full payload behind a content read
     (Brian's 2026-09-10 report). */
  /* Several boards ride one prompt on a fresh renderer, and each adds a
     clause to the trace's single-line summary. */
  const boardNames = ["planning", "release checklist", "harness rework", "relay topology", "desk sketches", "ticket triage"]
  const boardWords = boardNames.map((name, index) =>
    `board ${name} @${index + 1}\n${"shape rect 0,0 100×100 long board context for a single very long summary line\n".repeat(3)}`).join("")
  /* A pasted path with nothing to break on, and a board summary beside it:
     the two shapes that pushed the bubble out of the pane. */
  const pasted = `/Users/brian/Library/Application Support/dev.michiadas.tend/${"conversation-transcript-segment-".repeat(12)}0001.jsonl`
  const spoken = `I think we should list the tickets that I have in progress and go from there. ${pasted} We should probably focus on the harness updated to the latest version of OpenCode since the code has been sitting there for a long time and that kind of stuff.\n\n[tend board]\n${boardWords}`
  const spokenBytes = new TextEncoder().encode(JSON.stringify({ role: "user", parts: [{ kind: "text", text: spoken }] }))
  const spokenHead = spoken.slice(0, 3800)

  let generation = 1
  let revision = 1
  let total = 260
  let draft = "This draft stays current while older history loads."
  const listeners = new Set<Parameters<TendChatPort["subscribe"]>[1]>()
  const cursor = (anchor: number) => `${generation}:${anchor}`
  const contentId = () => `synthetic-content-${generation}`
  const page = (mode: ConversationPage["mode"], anchor = total) => {
    const count = mode === "recent" ? 20 : 40
    const start = mode === "newer" ? anchor : Math.max(0, anchor - count)
    const end = mode === "newer" ? Math.min(total, anchor + count) : anchor
    const entries = Array.from({ length: end - start }, (_, n) => {
      const order = start + n
      return {
        key: `synthetic-${generation}-${order}`, entryId: `source-${order}`,
        order, version: "synthetic-v1",
        ...(order === 259 ? { content: { id: contentId(), byteLength: detailBytes.length } } : {}),
        ...(order === 257 ? { content: { id: `synthetic-prompt-${generation}`, byteLength: spokenBytes.length } } : {}),
      }
    })
    const items = entries.map(entry => entry.order === 259 ? {
      item: { role: "note", parts: [{ kind: "note", text: "Synthetic deferred output. Open full content to inspect its exact JSON." }] },
      cursor: entry.entryId, preview: { omitted: { bytes: detailBytes.length, lines: 0 } },
    } : entry.order === 257 ? {
      item: { role: "user", parts: [{ kind: "text", text: spokenHead }] }, cursor: entry.entryId,
      preview: { omitted: { bytes: spokenBytes.length - new TextEncoder().encode(spokenHead).length, lines: spoken.split("\n").length - spokenHead.split("\n").length } },
    } : entry.order % 2 === 0 ? {
      item: { role: "user", parts: [{ kind: "text", text: `Synthetic request ${entry.order / 2 + 1}: explain the next bounded step.` }] }, cursor: entry.entryId,
    } : {
      item: { role: "agent", parts: [{ kind: "text", text: `Synthetic answer ${Math.floor(entry.order / 2) + 1}. This history row is generated locally and has a stable key.` }] }, cursor: entry.entryId,
    })
    return {
      epoch: 1, revision, draft, status: "idle", busy: null, items,
      queue: [], pendingRequests: [], statusLine: null, modes: [], widgets: [],
      chips: [],
      program: { settings: [
        { id: "model", label: "Model", kind: "text", value: "Synthetic provider" },
        { id: "effort", label: "Thinking", kind: "choice", value: "high", options: [{ value: "high", label: "high" }] },
      ], commands: [], chips: [] },
      exit: null,
      page: {
        timeline: { sessionId: session.id, incarnation: "synthetic-browser-fixture", epoch: 1, generation },
        mode, entries, start, end, total, continuedTurn: false,
        before: start > 0 ? cursor(start) : null,
        after: end < total ? cursor(end) : null,
      } satisfies ConversationPage,
    }
  }
  const publish = () => {
    const state = page("recent")
    for (const listener of listeners) listener.onLine({ kind: "snapshot", state })
  }
  const append = () => { total += 2; revision++; publish() }
  const read = async (query: ConversationRead = {}) => {
    if (query.read === "content") {
      if (query.contentId === `synthetic-prompt-${generation}`) {
        const offset = query.offset ?? 0
        const end = Math.min(spokenBytes.length, offset + 65536)
        return { kind: "content", contentId: query.contentId, offset, nextOffset: end < spokenBytes.length ? end : null, byteLength: spokenBytes.length, data: encodeBase64(spokenBytes.subarray(offset, end)) }
      }
      if (query.contentId !== contentId()) throw Object.assign(new Error("Synthetic timeline changed"), { code: "stale-content" })
      const offset = query.offset ?? 0
      const end = Math.min(detailBytes.length, offset + 65536)
      return { kind: "content", contentId: query.contentId, offset, nextOffset: end < detailBytes.length ? end : null, byteLength: detailBytes.length, data: encodeBase64(detailBytes.subarray(offset, end)) }
    }
    let anchor = total
    if (query.read === "older" || query.read === "newer") {
      const [requestedGeneration, requestedAnchor] = query.cursor.split(":").map(Number)
      if (requestedGeneration !== generation || requestedAnchor === undefined || !Number.isSafeInteger(requestedAnchor)) throw Object.assign(new Error("Synthetic cursor is stale"), { code: "stale-cursor" })
      anchor = requestedAnchor
      // A deliberate finite delay makes a live append during prepend reviewable.
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    return { ...page(query.read ?? "recent", anchor), held: true }
  }
  const chat: TendChatPort = {
    subscribe: (_id, handlers) => {
      listeners.add(handlers)
      queueMicrotask(() => {
        if (!listeners.has(handlers)) return
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: page("recent") })
      })
      return () => { listeners.delete(handlers) }
    },
    transcript: (_id, query) => read(query),
    draft: async (_id, value) => { draft = value; revision++; publish() },
    prompt: async () => { append() },
    fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => { revision++; publish() },
    respond: async () => {}, configure: async () => {}, programs: async () => ({ currentProgram: "", programs: [] }),
  }
  const client = createFakeTendClient({
    status: "ready", settings: { appearance: "light", contextsDirectory: "/synthetic/contexts" },
    snapshot: { revision: 1, contexts: [context] },
  }, { chat })
  return {
    client, chat, session, context, append,
    replace: () => { generation++; revision++; total = 260; draft = "New synthetic timeline."; publish() },
    interrupt: () => {
      revision++
      for (const listener of listeners) listener.onLine({ kind: "progress", revision, event: { kind: "interrupted", reason: "Synthetic interruption" } })
    },
  }
}
