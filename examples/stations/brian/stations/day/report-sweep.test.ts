import { expect, test } from "bun:test"

import type { ConversationTranscriptAnswer, SessionSummary, Tend } from "tend"

import type { DayDraw } from "./station"
import type { ReportInputs, ReportRun } from "./report"
import { createReportSweep } from "./report-sweep"

const at = Date.parse("2026-09-21T12:00:00Z")
const run: ReportRun = { key: "on-demand:2026-09-21:press-one", day: "2026-09-21", trigger: "on-demand", draftId: "on-demand:2026-09-21:press-one", requestedAt: at, status: "claimed", sweepSessionId: null }
const inputs: ReportInputs = {
  workerFeed: { status: "fresh", at }, backlog: { source: "Tracker · ONE", publishedAt: at },
  workers: [{ slot: "worker-one", sessionId: "worker-session", title: "Build Day", work: "working", ownNeeds: false, word: "working", hand: "Implementing the report", at: new Date(at).toISOString(), lifecycle: "running", children: [] }],
  items: { source: "Tracker · ONE", publishedAt: at, items: [{ kind: "ticket", id: "ticket-one", key: "ONE-1", title: "Build Day", isDone: false, url: "", repository: "tend" }] },
}
const transcript = (text: string): ConversationTranscriptAnswer => ({ inputRevision: 0, epoch: 1, revision: 1, draft: "", status: "idle", busy: null, held: true, items: [{ item: { role: "agent", parts: [{ kind: "text", text }] } }], pendingRequests: [], statusLine: null, chips: [], queue: [], deliveries: [], program: { label: "pi", settings: [], commands: [], chips: [] }, exit: null })

test("the report sweep uses published Worker facts and spawns one keyed report session", async () => {
  const calls: string[] = []
  const session: SessionSummary = { id: "report-session", displayName: "Day report · 2026-09-21", alive: true, refs: [{ kind: "report-run", id: run.key }] }
  let prompt = ""
  const tend = {
    sessions: {
      transcript: async ({ id }: { id: string }) => { calls.push(`read:${id}`); if (id !== "report-session") throw new Error("cross-station read refused"); return transcript(JSON.stringify({ recap: "One ticket needs review.", changes: [] })) },
      spawn: async (input: { refs?: Array<{ kind: string; id: string }>; conversation: { prompt?: string; model?: unknown } }) => { prompt = input.conversation.prompt ?? ""; calls.push(`spawn:${input.refs?.[0]?.id}:${input.conversation.model === undefined}`); return { id: session.id } },
      await: async () => ({ kind: "session", state: "resting" }), revive: async () => {},
    },
  } as unknown as Tend<DayDraw>
  let attached = ""
  const result = await createReportSweep().run({ tend, run, inputs, sessions: [], onSession: async (id) => { attached = id } })
  expect(calls).toEqual([`spawn:${run.key}:true`, "read:report-session"])
  expect(prompt).toContain("Implementing the report")
  expect(prompt).toContain("Day cannot read Workers' private transcripts")
  expect(attached).toBe(session.id)
  expect(result).toEqual({ sessionId: session.id, recap: "One ticket needs review.", changes: [] })
})

test("the total report prompt stays under 96 KiB and reports omitted source rows", async () => {
  const manyWorkers = Array.from({ length: 200 }, (_, index) => ({
    ...inputs.workers[0]!, slot: `worker-${index}`, title: "A long Worker title. ".repeat(8), word: "working ".repeat(20), hand: "A published projection detail. ".repeat(20),
  }))
  const manyItems = Array.from({ length: 500 }, (_, index) => ({
    kind: "ticket" as const, id: `ticket-${index}`, key: `ONE-${index}`, title: "A published Backlog ticket title. ".repeat(5), isDone: false, url: "", repository: "tend",
  }))
  const boundedInputs: ReportInputs = { ...inputs, workers: manyWorkers, items: { ...inputs.items, items: manyItems } }
  let prompt = ""
  const tend = { sessions: {
    spawn: async (input: { conversation: { prompt?: string } }) => { prompt = input.conversation.prompt ?? ""; return { id: "report-session" } },
    await: async () => ({ kind: "session", state: "resting" }),
    transcript: async () => transcript(JSON.stringify({ recap: "A bounded report.", changes: [] })),
  } } as unknown as Tend<DayDraw>
  await createReportSweep().run({ tend, run, inputs: boundedInputs, sessions: [], onSession: async () => {} })
  expect(Buffer.byteLength(prompt, "utf8")).toBeLessThanOrEqual(96 * 1_024)
  expect(prompt).toContain("omittedForPromptBound")
})

test("a stable report ref recovers the same sweep session after activation restart", async () => {
  const session: SessionSummary = { id: "report-session", displayName: "Day report · 2026-09-21", alive: true, refs: [{ kind: "report-run", id: run.key }] }
  const calls: string[] = []
  const tend = { sessions: {
    transcript: async ({ id }: { id: string }) => { calls.push(`read:${id}`); return transcript(JSON.stringify({ recap: "Recovered draft.", changes: [] })) },
    spawn: async () => { calls.push("spawn"); return { id: "duplicate" } },
    await: async ({ session: target }: { session: { id: string } }) => { calls.push(`await:${target.id}`); return { kind: "session", state: "resting" } },
    revive: async () => {},
  } } as unknown as Tend<DayDraw>
  const result = await createReportSweep().run({ tend, run, inputs: { ...inputs, workers: [] }, sessions: [session], onSession: async () => {} })
  expect(calls).toEqual(["await:report-session", "read:report-session"])
  expect(result.sessionId).toBe(session.id)
})

test("a returned Worker remains in the report evidence as landed work", async () => {
  let prompt = ""
  const tend = { sessions: {
    spawn: async (input: { conversation: { prompt?: string } }) => { prompt = input.conversation.prompt ?? ""; return { id: "report-session" } },
    await: async () => ({ kind: "session", state: "resting" }),
    transcript: async () => transcript(JSON.stringify({ recap: "A Worker returned.", changes: [] })),
  } } as unknown as Tend<DayDraw>
  const returned = { ...inputs.workers[0]!, lifecycle: "returned" as const, work: "done" as const, title: "Landed review", outcome: { at: new Date(at).toISOString(), summary: "Ready for Brian" } }
  await createReportSweep().run({ tend, run, inputs: { ...inputs, workers: [returned] }, sessions: [], onSession: async () => {} })
  expect(prompt).toContain("Landed review")
  expect(prompt).toContain("Ready for Brian")
})

test("recovered report reads the last agent answer after an earlier progress turn", async () => {
  const tend = { sessions: {
    spawn: async () => ({ id: "report-session" }),
    await: async () => ({ kind: "session", state: "resting" }),
    transcript: async () => ({ ...transcript("Working on the report."), items: [
      { item: { role: "agent", parts: [{ kind: "text", text: "Working on the report." }] } },
      { item: { role: "agent", parts: [{ kind: "text", text: JSON.stringify({ recap: "Final recap.", changes: [] }) }] } },
    ] }),
  } } as unknown as Tend<DayDraw>
  const result = await createReportSweep().run({ tend, run, inputs, sessions: [], onSession: async () => {} })
  expect(result.recap).toBe("Final recap.")
})
