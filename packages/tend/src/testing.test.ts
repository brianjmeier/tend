import { describe, expect, test } from "bun:test"

import type { ActionCaller } from "./station-config"
import { type IdentityRevisionMoved, isIdentityRevisionMoved } from "./identity-revision"
import { agentCaller, conversationTestKit, fakeAgent, fakeAgentTransport, requestTestKit } from "./testing"
import { BUDGET_WINDOW, MODEL_MISSING_WINDOW, type UsageLimit } from "./handle"

test("an agent's call always names its callsign; a caller without one does not type", () => {
  // @ts-expect-error
  const unnamed: ActionCaller = { kind: "agent", sessionId: "sess-1" }
  expect(unnamed.kind).toBe("agent")
  expect(agentCaller("sess-1")).toEqual({ kind: "agent", sessionId: "sess-1", callsign: "called-sess-1", stationId: "workers", refs: [] })
  expect(agentCaller("sess-2", { stationId: "fixers", refs: [{ kind: "fixers-lead", id: "lead" }] })).toEqual({ kind: "agent", sessionId: "sess-2", callsign: "called-sess-2", stationId: "fixers", refs: [{ kind: "fixers-lead", id: "lead" }] })
})

describe("the conversation test kit", () => {
  test("a spawn is recorded whole and the props answer the glance", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "worker:one · fix the loop",
      subtitle: "fix the loop",
      conversation: {
        keepAlive: false,
        prompt: "the brief",
        cwd: "/tmp/checkout",
        model: { provider: "openai", modelId: "gpt-5.6-terra" },
        thinkingLevel: "xhigh",
      },
    })

    const lane = kit.get(id)
    expect(lane.details.cwd).toBe("/tmp/checkout")
    expect(lane.prompts).toEqual([{ message: "the brief", recall: null }])
    expect(kit.props()).toEqual([
      {
        machine: "local",
        id,
        callsign: `called-${id}`,
        displayName: "worker:one · fix the loop",
        subtitle: "fix the loop",
        alive: true,
        asks: [],
        inputRevision: 0,
        identityRevision: 0,
        conversation: {
          program: "test",
          status: "running",
          revision: 1,
          epoch: 1,
          pendingRequests: 0,
          asks: { waiting: 0, open: 0 },
          model: "openai/gpt-5.6-terra",
        },
      },
    ])
  })

  test("a send for a running turn steers or is refused: queued, it is refused with running-needs-steer and records nothing", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "builder", conversation: { keepAlive: false, prompt: "go" } })

    await expect(kit.sessions.send({ requestId: "note-queued", id, body: "a note", delivery: "queue", when: "running" })).rejects.toMatchObject({ code: "running-needs-steer", why: "queued" })
    expect(kit.get(id).sends).toEqual([])
    await kit.sessions.send({ requestId: "note-steered", id, body: "a note", delivery: "steer", when: "running" })
    expect(kit.get(id).sends).toEqual([expect.objectContaining({ body: "a note", delivery: "steer" })])
  })

  test("a send whose requestId the daemon would refuse is refused here too, and records nothing", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "supervisor", conversation: { keepAlive: false, prompt: "go" } })

    await expect(kit.sessions.send({ requestId: "rest-notice-slot-2026-10-16T21:27:16.531Z", id, body: "done", delivery: "queue", when: "now" })).rejects.toThrow("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
    expect(kit.get(id).sends).toEqual([])
  })

  test("a lane spawned resting is recorded resting, with no prompt and no turn, and wakes on a revive", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "lead", resting: { keepAlive: false, skills: { lead: "the brief" } } })

    expect(kit.get(id)).toMatchObject({ alive: false, begins: "resting", prompts: [], details: { skills: { lead: "the brief" } }, glance: { status: "exited" } })
    await kit.sessions.revive(id, { then: "continue" })
    expect(kit.get(id)).toMatchObject({ alive: true, prompts: [] })
  })

  test("a lane spawned on a subject carries its refs, and a rename replaces them whole", async () => {
    const kit = conversationTestKit()
    const onTicket = { kind: "ticket", id: "TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    const { id } = await kit.sessions.spawn({
      displayName: "builder",
      refs: [onTicket],
      conversation: { keepAlive: false, prompt: "go" },
    })
    expect(kit.props()[0]).toMatchObject({ refs: [onTicket] })
    await kit.sessions.rename(id, { displayName: "builder", expectedIdentityRevision: 0 })
    expect(kit.props()[0]).toMatchObject({ refs: [onTicket], identityRevision: 1 })
    await kit.sessions.rename(id, { displayName: "builder", refs: [onTicket, { kind: "pr", id: "41" }], expectedIdentityRevision: 1 })
    expect(kit.props()[0]!.refs).toEqual([onTicket, { kind: "pr", id: "41" }])
    await kit.sessions.rename(id, { displayName: "builder", subtitle: "on 41", refs: null, expectedIdentityRevision: 2 })
    expect(kit.props()[0]).toMatchObject({ subtitle: "on 41" })
    expect(kit.props()[0]).not.toHaveProperty("refs")
  })

  test("a rename naming a revision another rename moved past is refused with the identity that stands", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "builder", conversation: { keepAlive: false, prompt: "go" } })
    await kit.sessions.rename(id, { displayName: "builder", refs: [{ kind: "pr", id: "41" }], expectedIdentityRevision: 0 })
    const refused = await kit.sessions.rename(id, { displayName: "renamed", expectedIdentityRevision: 0 }).catch((error: unknown) => error)
    expect(isIdentityRevisionMoved(refused)).toBe(true)
    expect((refused as IdentityRevisionMoved).current).toEqual({ identityRevision: 1, displayName: "builder", subtitle: null, refs: [{ kind: "pr", id: "41" }] })
    expect(kit.props()[0]).toMatchObject({ displayName: "builder", identityRevision: 1 })
  })

  test("a prompt keeps the daemon's admission: an exact request id retry says nothing twice, a changed one or a moved revision is refused", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false } })
    await kit.sessions.prompt({ id, message: "Keep it.", delivery: "queue", recall: null, requestId: "reply-one", expectedInputRevision: 0 })
    await kit.sessions.prompt({ id, message: "Keep it.", delivery: "queue", recall: null, requestId: "reply-one", expectedInputRevision: 0 })
    expect(kit.get(id).prompts).toEqual([{ message: "Keep it.", delivery: "queue", recall: null }])
    expect(kit.props()[0]!.inputRevision).toBe(1)
    await expect(kit.sessions.prompt({ id, message: "Rename it.", delivery: "queue", recall: null, requestId: "reply-one" })).rejects.toThrow("changed on retry")
    await expect(kit.sessions.prompt({ id, message: "Default.", delivery: "queue", recall: null, expectedInputRevision: 0 })).rejects.toThrow("input revision changed")
    expect(kit.get(id).prompts).toHaveLength(1)
    await expect(kit.sessions.prompt({ id, message: "Unsaid.", recall: null } as never)).rejects.toThrow("needs delivery")
  })

  test("a revive expecting an input revision refuses one that moved, as the daemon does", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false } })
    kit.rest(id)
    await kit.sessions.revive(id, { then: "continue" })
    kit.rest(id)
    await expect(kit.sessions.revive(id, { then: "continue", expectedInputRevision: 0 })).rejects.toThrow("input revision changed; expected 0, current 1")
    expect(kit.get(id).alive).toBe(false)
    await kit.sessions.revive(id, { then: "continue", expectedInputRevision: 1 })
    expect(kit.props()[0]!.inputRevision).toBe(2)
  })

  test("settle and rest script a lane's life; revive raises the epoch", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: { keepAlive: false, prompt: "go" },
    })
    kit.settle(id, { statusLine: "tending" })
    expect(kit.get(id).glance).toMatchObject({
      status: "idle",
      revision: 2,
      statusLine: "tending",
    })

    kit.rest(id)
    expect(kit.props()[0]).toMatchObject({
      alive: false,
      conversation: { status: "exited" },
    })
    await expect(
      kit.sessions.prompt({ id, message: "anyone home?", delivery: "queue", recall: null }),
    ).rejects.toThrow(/resting/)

    await kit.sessions.revive(id, { then: "continue" })
    expect(kit.get(id).glance.epoch).toBe(2)
    expect(kit.get(id).revives).toEqual(["continue"])
  })

  test("a prompt records an already-uploaded machine file", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: { keepAlive: false },
    })
    const attachment = {
      type: "file" as const,
      machine: "dev@host",
      id: "file-1",
      name: "brief.pdf",
      mimeType: "application/pdf",
      sizeBytes: 42,
    }

    await kit.sessions.prompt({ id, message: "", attachments: [attachment], delivery: "steer", recall: null })

    expect(kit.get(id).prompts).toEqual([
      { message: "", attachments: [attachment], delivery: "steer", recall: null },
    ])
  })

  test("configure is recorded and moves the glance's model", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: { keepAlive: false },
    })
    await kit.sessions.configure({ id, setting: "model", value: "fireworks/kimi-k3" })
    await kit.sessions.configure({ id, setting: "effort", value: "low" })
    expect(kit.get(id).configures).toEqual([
      { setting: "model", value: "fireworks/kimi-k3" },
      { setting: "effort", value: "low" },
    ])
    expect(kit.get(id).glance.model).toBe("fireworks/kimi-k3")
  })

  test("fork is recorded and creates a branch without changing the source epoch", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: { keepAlive: false },
    })

    expect(await kit.sessions.fork({ id, entryId: "entry-1" })).toEqual({
      cancelled: false,
      text: "",
      id: "sess-test-2",
    })
    expect(kit.get(id).forks).toEqual([{ entryId: "entry-1" }])
    expect(kit.get(id).glance).toMatchObject({ epoch: 1, revision: 0 })
    expect(kit.get("sess-test-2").glance).toMatchObject({ epoch: 1, revision: 0, status: "idle" })
    expect(kit.get("sess-test-2").prompts).toEqual([])
  })

  test("an archived lane leaves the board but keeps its record", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "brief",
      conversation: { keepAlive: false },
    })
    await kit.sessions.archive(id)
    expect(kit.props()).toEqual([])
    expect(kit.conversations).toHaveLength(1)
    expect(() => kit.get(id)).toThrow(/not on the board/)
  })

  test("a lane deleted while it runs stops and leaves the board; an unknown one is refused", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "draft",
      conversation: { keepAlive: false },
    })
    await kit.sessions.delete(id)
    expect(kit.props()).toEqual([])
    expect(kit.conversations[0]!.alive).toBe(false)
    await expect(kit.sessions.delete("lane-missing")).rejects.toThrow(/lane-missing/)
  })

  test("a rested lane stops and stays on the board, revivable", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "draft",
      conversation: { keepAlive: false },
    })
    await kit.sessions.rest(id)
    expect(kit.get(id)).toMatchObject({ alive: false })
    await kit.sessions.revive(id, { then: "continue" })
    expect(kit.get(id)).toMatchObject({ alive: true })
  })
})

describe("the conversation test kit's ladder", () => {
  const RESETS = "2026-11-14T00:00:00.000Z"
  const work = { program: "claude-code", account: "work" }
  const own = { program: "claude-code", account: "own" }
  const base = { program: "pi", account: "tend-base" }
  const budgetSpent: UsageLimit = { window: BUDGET_WINDOW, resetsAt: RESETS, exhausted: true, detail: "402", reason: "out of credit" }

  test("a spawn that names no account lands on the first free rung and wears its account", async () => {
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [work, own] } })
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false, prompt: "fix it" } })
    expect(kit.ladder.rungOf(id)).toEqual(work)
    expect(kit.get(id).details.account).toBe("work")
    expect(kit.get(id).glance).toMatchObject({ program: "claude-code", status: "running" })
  })

  test("a spawn skips a rung marked spent up front", async () => {
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [work, own] } })
    kit.ladder.mark({ ...work, window: BUDGET_WINDOW, until: RESETS, reason: "out of credit" })
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false, prompt: "fix it" } })
    expect(kit.ladder.rungOf(id)).toEqual(own)
  })

  test("a budget limit on rung one moves the session to rung two, which replays its prompt", async () => {
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [work, own] } })
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false, prompt: "fix it" } })
    kit.limit(id, budgetSpent)
    expect(kit.ladder.rungOf(id)).toEqual(own)
    expect(kit.get(id).prompts).toEqual([{ message: "fix it", recall: null }, { message: "fix it", recall: null }])
    expect(kit.get(id).glance.status).toBe("running")
    expect(kit.get(id).glance.waitingForAgent).toBeUndefined()
  })

  test("when every rung is spent the session holds, waiting for an agent, and no turn runs", async () => {
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [work, own] } })
    kit.ladder.mark({ ...own, window: BUDGET_WINDOW, until: null, reason: null })
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false, prompt: "fix it" } })
    kit.limit(id, budgetSpent)
    expect(kit.get(id).glance).toMatchObject({ status: "idle", waitingForAgent: { until: RESETS } })
    expect(kit.get(id).prompts).toHaveLength(1)
    expect(kit.ladder.rungOf(id)).toEqual(work)
  })

  test("a missing model on an account leaves another model on that account free", async () => {
    const big = { ...work, model: { modelId: "big" } }
    const small = { ...work, model: { modelId: "small" } }
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [big, small] } })
    const { id } = await kit.sessions.spawn({ displayName: "worker", conversation: { keepAlive: false, prompt: "fix it" } })
    kit.limit(id, { window: MODEL_MISSING_WINDOW, exhausted: true, detail: "404", reason: "no such model" })
    expect(kit.ladder.rungOf(id)).toEqual(small)
    expect(await kit.stations.ladder({ stationId: "workers" })).toEqual({ name: "workers", rungs: [
      { program: "claude-code", account: "work", model: { modelId: "big" }, spent: { window: MODEL_MISSING_WINDOW, until: null, reason: "no such model" } },
      { program: "claude-code", account: "work", model: { modelId: "small" }, spent: null },
    ] })
  })

  test("stations.ladder reports each rung's mark, and no ladder answers null", async () => {
    const kit = conversationTestKit({ ladder: { name: "workers", rungs: [work, base] } })
    kit.ladder.mark({ ...work, window: BUDGET_WINDOW, until: RESETS, reason: "out of credit" })
    expect(await kit.stations.ladder({ stationId: "workers" })).toEqual({ name: "workers", rungs: [
      { program: "claude-code", account: "work", model: null, spent: { window: BUDGET_WINDOW, until: RESETS, reason: "out of credit" } },
      { program: "pi", account: "tend-base", model: null, spent: null },
    ] })
    expect(await conversationTestKit().stations.ladder({ stationId: "workers" })).toBeNull()
  })

  test("on the Workers ladder, a model-missing 404 on the work account moves the session to its own account", async () => {
    const opus = { modelId: "claude-opus-5-5" }
    const litellmOpus = { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }
    const rungs = [
      { program: "claude-code", account: "work", model: opus, effort: "medium" },
      { program: "claude-code", account: "own", model: opus, effort: "medium" },
      { program: "pi", account: "tend-base", model: litellmOpus, effort: "medium" },
      { program: "pi", account: "tend-backup", model: litellmOpus, effort: "medium" },
    ]
    const kit = conversationTestKit({ ladder: { name: "workers", rungs } })
    const { id } = await kit.sessions.spawn({ displayName: "worker:R-670", conversation: { keepAlive: false, prompt: "build the slice" } })
    expect(kit.ladder.rungOf(id)).toEqual(rungs[0])
    kit.limit(id, { window: MODEL_MISSING_WINDOW, exhausted: true, detail: "404", reason: "model claude-opus-5-5 not found" })
    expect(kit.ladder.rungOf(id)).toEqual(rungs[1])
    expect(kit.get(id).prompts.at(-1)).toEqual({ message: "build the slice", recall: null })
    expect(kit.get(id).glance).toMatchObject({ program: "claude-code", model: "claude-opus-5-5", status: "running" })
  })
})

describe("the fake agent (SDK-03's second program)", () => {
  test("it is a whole agent program whose child is a shipped program file", () => {
    const program = fakeAgent({ args: ["--old"] })
    expect(program.id).toBe("fake-agent")
    expect(Object.keys(program.files!)).toEqual(["fake-agent.mjs"])
    expect(program.transport?.kind).toBe("child")
    const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/private/sess-1", files: { "fake-agent.mjs": "/private/abc-fake-agent.mjs" } })
    expect(launch).toEqual({ executable: "bun", args: ["/private/abc-fake-agent.mjs", "--session", "/private/sess-1/fake-agent.jsonl", "--incarnation", "11111111-1111-4111-8111-111111111111", "--old"] })
    expect(program.transport.transcript?.file("/private/sess-1")).toBe(launch.args[2])
    const forked = { session: "/private/sess-1/fake-agent-fork-7-1.jsonl" }
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/private/sess-1", files: { "fake-agent.mjs": "/p.mjs" }, resume: forked }).args[2]).toBe("/private/sess-1/fake-agent-fork-7-1.jsonl")
    expect(program.transport.transcript?.file("/moved/sess-1", forked)).toBe("/moved/sess-1/fake-agent-fork-7-1.jsonl")
    for (const resume of [{ session: "/private/sess-1/" }, { session: ".." }, "x", null]) {
      expect(program.transport.transcript?.file("/private/sess-1", resume)).toBe("/private/sess-1/fake-agent.jsonl")
    }
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/private/sess-1" })).toThrow(/prepared/)
    expect(() => fakeAgent({ executable: "" })).toThrow(/executable/)
    expect(() => fakeAgent({ args: [1] as never })).toThrow(/args/)
    expect(program.transport.deliveries).toEqual(["queue"])
    expect(fakeAgent({ deliveries: [] }).transport.deliveries).toEqual([])
  })

  test("encode turns every verb into the fake wire, the command id riding along", () => {
    const transport = fakeAgentTransport()
    const station = { commandId: "c1" }
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "hi" }, station)).toEqual([{ do: "say", id: "c1", text: "hi" }])
    expect(transport.encode({ kind: "prompt", message: "hi", delivery: "queue", attachments: [{ name: "a.png", mimeType: "image/png", sizeBytes: 1, path: "/p", note: null }] }, station))
      .toEqual([{ do: "say", id: "c1", text: "hi [a.png]", mode: "later" }])
    expect(transport.encode({ kind: "prompt", delivery: "steer", message: "now" }, station)).toEqual([{ do: "say", id: "c1", text: "now", mode: "now" }])
    expect(transport.encode({ kind: "abort" }, station)).toEqual([{ do: "stop", id: "c1" }])
    expect(transport.encode({ kind: "respond", requestId: "q1", answer: { kind: "choice", value: "yes" }, detail: { text: "t" } }, station))
      .toEqual([{ do: "answer", id: "c1", ask: "q1", about: { text: "t" }, choice: "yes" }])
    expect(transport.encode({ kind: "respond", requestId: "q1", answer: { kind: "text", text: "own words" } }, station))
      .toEqual([{ do: "answer", id: "c1", ask: "q1", about: undefined, text: "own words" }])
    expect(transport.encode({ kind: "respond", requestId: "q1", answer: { kind: "choices", values: ["a", "b"] } }, station))
      .toEqual([{ do: "answer", id: "c1", ask: "q1", about: undefined, choices: ["a", "b"] }])
    expect(transport.encode({ kind: "respond", requestId: "q1", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
    ] } }, station)).toEqual([{ do: "answer", id: "c1", ask: "q1", about: undefined, answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
    ] }])
    expect(transport.encode({ kind: "respond", requestId: "q1", answer: { kind: "cancelled" } }, station))
      .toEqual([{ do: "answer", id: "c1", ask: "q1", about: undefined, cancel: true }])
    expect(transport.encode({ kind: "configure", setting: "model", value: "fake-2" }, station)).toEqual([{ do: "set", id: "c1", key: "model", value: "fake-2" }])
    expect(transport.encode({ kind: "describe" }, station)).toEqual([{ do: "who", id: "c1" }])
    expect(transport.encode({ kind: "history", cursor: "3" }, station)).toEqual([{ do: "log", id: "c1", from: "3" }])
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, station)).toEqual([{ do: "who", id: "c1" }])
  })

  test("decode is a pure fold: unknown frames yield nothing, the memo carries the open parts", () => {
    const transport = fakeAgentTransport()
    const memo0 = transport.memo0
    expect(transport.decode({ weather: "fine" }, memo0)).toEqual({ events: [], memo: { open: [] } })
    expect(transport.decode("not a frame", memo0)).toEqual({ events: [], memo: { open: [] } })
    expect(transport.decode({ ok: "c1" }, memo0).events).toEqual([{ kind: "accepted", commandId: "c1" }])
    expect(transport.decode({ no: "c1", why: "nope" }, memo0).events).toEqual([{ kind: "refused", commandId: "c1", message: "nope" }])
    expect(transport.decode({ is: "free", doing: "compacting" }, memo0).events).toEqual([{ kind: "status", status: "idle", busy: "compacting" }])
    expect(transport.decode({ turn: "done", at: "4" }, memo0).events).toEqual([{ kind: "settled", cursor: "4" }])
    expect(transport.decode({ queue: [{ mode: "now", message: "a" }, { mode: "later", message: "b" }] }, memo0).events)
      .toEqual([{ kind: "queue", queued: [{ delivery: "steer", message: "a" }, { delivery: "queue", message: "b" }] }])
    expect(transport.decode({ ask: { id: "q1", kind: "permission", options: [] } }, memo0).events)
      .toEqual([{ kind: "request", ask: { requestId: "q1", kind: "permission", options: [] } }])
    expect(transport.decode({ me: { label: "x" }, id: "c2" }, memo0).events).toEqual([{ kind: "described", program: { label: "x" }, commandId: "c2" }])
    expect(transport.decode({ log: [{ line: { who: "user", parts: [] }, at: "1" }, { bad: true }], more: "1", id: "c3" }, memo0).events)
      .toEqual([{ kind: "history", items: [{ item: { role: "user", parts: [] }, cursor: "1" }], next: "1", commandId: "c3" }])
    expect(transport.decode({ paint: { part: 1, add: "x" } }, memo0)).toEqual({ events: [], memo: { open: [] } })
    const opened = transport.decode({ paint: { part: 1, open: { kind: "text", text: "" } } }, memo0)
    expect(opened).toEqual({ events: [{ kind: "delta", delta: { part: 1, op: "open", body: { kind: "text", text: "" } } }], memo: { open: [1] } })
    expect(transport.decode({ paint: { part: 1, add: "x" } }, opened.memo).events).toEqual([{ kind: "delta", delta: { part: 1, op: "append", text: "x" } }])
    const closed = transport.decode({ paint: { part: 1, close: true } }, opened.memo)
    expect(closed).toEqual({ events: [{ kind: "delta", delta: { part: 1, op: "close" } }], memo: { open: [] } })
    expect(transport.decode({ paint: { part: 1, add: "x" } }, opened.memo)).toEqual(transport.decode({ paint: { part: 1, add: "x" } }, opened.memo))
    expect(opened.memo).toEqual({ open: [1] })
  })

  test("the resting transcript is paged by the transport's own select", () => {
    const transport = fakeAgentTransport()
    const lines = [{ n: 1, who: "user", parts: [] }, "garbage", { n: 2, who: "agent", parts: [] }, { n: 3, who: "note", parts: [] }]
    expect(transport.transcript!.select(lines, { limit: 2 })).toEqual({
      items: [{ item: { role: "user", parts: [] }, cursor: "1" }, { item: { role: "agent", parts: [] }, cursor: "2" }], next: "2" })
    expect(transport.transcript!.select(lines, { cursor: "2", limit: 2 })).toEqual({ items: [{ item: { role: "note", parts: [] }, cursor: "3" }] })
  })
})

describe("the request test kit", () => {
  test("the receiver's props hold what waits for it, the sender's what it asked, stamped as the sender", async () => {
    const kit = requestTestKit({ stations: ["backlog", "workers"], now: () => "2026-09-23T10:00:00.000Z" })
    const { id } = await kit.handle("backlog").open({ to: "workers", kind: "delegate", input: { goal: "g" }, id: "d-1" })
    expect(id).toBe("d-1")
    expect(kit.props("workers").requests).toEqual([{
      id: "d-1", from: { kind: "station", stationId: "backlog" }, to: "workers", kind: "delegate", input: { goal: "g" },
      openedAt: "2026-09-23T10:00:00.000Z", outcome: { state: "pending" },
    }])
    expect(kit.props("backlog").asked.map((request) => request.id)).toEqual(["d-1"])
    await expect(kit.handle("backlog").open({ to: "nowhere", kind: "delegate", input: {} })).rejects.toThrow("No station nowhere on this daemon")
  })

  test("the daemon's rules: the key answers what stands, only the receiver settles once, only the sender forgets an answer", async () => {
    const kit = requestTestKit()
    const backlog = kit.handle("backlog")
    const workers = kit.handle("workers")
    await backlog.open({ to: "workers", kind: "delegate", input: 1, id: "d-1" })
    expect(await backlog.open({ to: "workers", kind: "delegate", input: 1, id: "d-1" })).toEqual({ id: "d-1" })
    await expect(backlog.open({ to: "workers", kind: "delegate", input: 2, id: "d-1" })).rejects.toThrow(/already stands with another input/)
    await expect(backlog.open({ to: "workers", kind: "babysit", input: 2, id: "d-1" })).rejects.toThrow(/is a delegate request to workers/)
    await expect(workers.open({ to: "workers", kind: "delegate", input: 2, id: "d-1" })).rejects.toThrow(/another sender/)
    await expect(backlog.settle({ id: "d-1", result: 1 })).rejects.toThrow(/addressed to workers/)
    await expect(backlog.forget({ id: "d-1" })).rejects.toThrow(/still pending/)
    await workers.settle({ id: "d-1", result: { slot: "a" } })
    await expect(workers.settle({ id: "d-1", refusal: "late" })).rejects.toThrow(/already settled/)
    expect(kit.props("workers").requests).toEqual([])
    expect(kit.props("backlog").asked[0]!.outcome).toMatchObject({ state: "settled", result: { slot: "a" }, by: { kind: "station", stationId: "workers" } })
    await expect(workers.forget({ id: "d-1" })).rejects.toThrow(/another sender/)
    await backlog.forget({ id: "d-1" })
    await backlog.forget({ id: "d-1" })
    expect(kit.standing).toEqual([])
  })

  test("the daemon's bounds and checks, not a looser copy of them", async () => {
    const kit = requestTestKit()
    const backlog = kit.handle("backlog")
    await expect(backlog.open({ to: "workers", kind: "Delegate", input: {} })).rejects.toThrow(/kind/)
    await expect(backlog.open({ to: "workers", kind: "delegate", input: {}, id: "has space" })).rejects.toThrow(/id/)
    await expect(backlog.open({ to: "workers", kind: "delegate", input: { run: () => 1 } })).rejects.toThrow(/input\.run is a function, which JSON cannot carry/)
    await expect(backlog.open({ to: "workers", kind: "delegate", input: "x".repeat(16 * 1024) })).rejects.toThrow(/at most 16 KiB/)
    await backlog.open({ to: "workers", kind: "delegate", input: {}, id: "d-1" })
    await expect(kit.handle("workers").settle({ id: "d-1", refusal: "No\nroom." })).rejects.toThrow(/one line/)
    for (let index = 1; index < 64; index += 1) await backlog.open({ to: "workers", kind: "delegate", input: index })
    await expect(backlog.open({ to: "workers", kind: "delegate", input: "one more" })).rejects.toThrow("already has 64 requests waiting for workers")
    for (let index = 0; index < 192; index += 1) await backlog.open({ to: `reviews-${index % 3}`, kind: "note", input: index })
    await expect(backlog.open({ to: "planner", kind: "note", input: {} })).rejects.toThrow("already holds 256 requests it has not forgotten")
  })

  test("the person settles and forgets any request", async () => {
    const kit = requestTestKit()
    await kit.handle("backlog").open({ to: "workers", kind: "stray", input: {}, id: "stray" })
    await kit.handle("backlog").open({ to: "workers", kind: "stray", input: {}, id: "stuck" })
    await kit.person().settle({ id: "stray", refusal: "Nobody here reads stray." })
    expect(kit.props("backlog").asked[0]!.outcome).toMatchObject({ state: "refused", by: { kind: "user" } })
    await kit.person().forget({ id: "stuck" })
    expect(kit.standing.map((request) => request.id)).toEqual(["stray"])
  })

  test("a settle that names the station it read the request among answers only a request addressed to or opened by it", async () => {
    const kit = requestTestKit()
    await kit.handle("day").open({ to: "backlog", kind: "file-ticket", input: {}, id: "file-l-1" })
    await expect(kit.person().settle({ id: "file-l-1", stationId: "workers", refusal: "Later." })).rejects.toThrow('Request "file-l-1" is neither addressed to nor opened by workers.')
    expect(kit.props("day").asked[0]!.outcome).toEqual({ state: "pending" })
    await kit.person().settle({ id: "file-l-1", stationId: "day", refusal: "Later." })
    expect(kit.props("day").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Later.", by: { kind: "user" } })
    await kit.handle("day").open({ to: "backlog", kind: "file-ticket", input: {}, id: "file-l-2" })
    await kit.handle("backlog").settle({ id: "file-l-2", stationId: "backlog", result: { filed: true } })
    expect(kit.props("day").asked[1]!.outcome).toMatchObject({ state: "settled", result: { filed: true } })
  })
})
