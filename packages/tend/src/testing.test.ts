import { describe, expect, test } from "bun:test"

import { conversationTestKit, requestTestKit } from "./testing"

describe("the conversation test kit", () => {
  test("a spawn is recorded whole and the props answer the glance", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "worker:one · fix the loop",
      subtitle: "fix the loop",
      conversation: {
        prompt: "the brief",
        cwd: "/tmp/checkout",
        model: { provider: "openai", modelId: "gpt-5.6-terra" },
        thinkingLevel: "xhigh",
      },
    })

    const lane = kit.get(id)
    expect(lane.details.cwd).toBe("/tmp/checkout")
    expect(lane.prompts).toEqual([{ message: "the brief" }])
    expect(kit.props()).toEqual([
      {
        machine: "local",
        id,
        displayName: "worker:one · fix the loop",
        subtitle: "fix the loop",
        alive: true,
        conversation: {
          program: "test",
          status: "running",
          revision: 1,
          epoch: 1,
          pendingRequests: 0,
          model: "openai/gpt-5.6-terra",
        },
      },
    ])
  })

  test("a lane spawned on a subject carries its refs, and a rename replaces them whole", async () => {
    const kit = conversationTestKit()
    const onTicket = { kind: "ticket", id: "TEN-12", target: { context: "backlog", desk: "TEN-12" } }
    const { id } = await kit.sessions.spawn({
      displayName: "builder",
      refs: [onTicket],
      conversation: { prompt: "go" },
    })
    expect(kit.props()[0]).toMatchObject({ refs: [onTicket] })
    await kit.sessions.rename(id, { displayName: "builder" })
    expect(kit.props()[0]).toMatchObject({ refs: [onTicket] })
    await kit.sessions.rename(id, { displayName: "builder", refs: [onTicket, { kind: "pr", id: "41" }] })
    expect(kit.props()[0]!.refs).toEqual([onTicket, { kind: "pr", id: "41" }])
    await kit.sessions.rename(id, { displayName: "builder", subtitle: "on 41", refs: null })
    expect(kit.props()[0]).toMatchObject({ subtitle: "on 41" })
    expect(kit.props()[0]).not.toHaveProperty("refs")
  })

  test("settle and rest script a lane's life; revive raises the epoch", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: { prompt: "go" },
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
    /* A resting lane refuses a prompt the way the daemon does. */
    await expect(
      kit.sessions.prompt({ id, message: "anyone home?" }),
    ).rejects.toThrow(/resting/)

    await kit.sessions.revive(id)
    expect(kit.get(id).glance.epoch).toBe(2)
    expect(kit.get(id).revives).toBe(1)
  })

  test("a prompt records an already-uploaded machine file", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: {},
    })
    const attachment = {
      type: "file" as const,
      machine: "dev@host",
      id: "file-1",
      name: "brief.pdf",
      mimeType: "application/pdf",
      sizeBytes: 42,
    }

    await kit.sessions.prompt({ id, message: "", attachments: [attachment] })

    expect(kit.get(id).prompts).toEqual([
      { message: "", attachments: [attachment] },
    ])
  })

  test("configure is recorded and moves the glance's model", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: {},
    })
    await kit.sessions.configure({
      id,
      model: { provider: "fireworks", modelId: "kimi-k3" },
    })
    await kit.sessions.configure({ id, thinkingLevel: "low" })
    expect(kit.get(id).configures).toEqual([
      { model: { provider: "fireworks", modelId: "kimi-k3" } },
      { thinkingLevel: "low" },
    ])
    expect(kit.get(id).glance.model).toBe("fireworks/kimi-k3")
  })

  test("fork is recorded and starts a fresh child epoch", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "lane",
      conversation: {},
    })

    expect(await kit.sessions.fork({ id, entryId: "entry-1" })).toEqual({
      cancelled: false,
      text: "",
    })
    expect(kit.get(id).forks).toEqual([{ entryId: "entry-1" }])
    expect(kit.get(id).glance).toMatchObject({ epoch: 2, revision: 0 })
  })

  test("a killed lane leaves the board but keeps its record", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({
      displayName: "brief",
      conversation: {},
    })
    await kit.sessions.kill(id)
    expect(kit.props()).toEqual([])
    expect(kit.conversations).toHaveLength(1)
    expect(() => kit.get(id)).toThrow(/not on the board/)
  })
})

describe("the request test kit", () => {
  test("the receiver's props hold what waits for it, the sender's what it asked, stamped as the sender", async () => {
    const kit = requestTestKit({ contexts: ["backlog", "workers"], now: () => "2026-09-23T10:00:00.000Z" })
    const { id } = await kit.handle("backlog").open({ to: "workers", kind: "delegate", input: { goal: "g" }, id: "d-1" })
    expect(id).toBe("d-1")
    expect(kit.props("workers").requests).toEqual([{
      id: "d-1", from: { kind: "context", contextId: "backlog" }, to: "workers", kind: "delegate", input: { goal: "g" },
      openedAt: "2026-09-23T10:00:00.000Z", outcome: { state: "pending" },
    }])
    expect(kit.props("backlog").asked.map((request) => request.id)).toEqual(["d-1"])
    await expect(kit.handle("backlog").open({ to: "nowhere", kind: "delegate", input: {} })).rejects.toThrow("No context nowhere on this daemon")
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
    expect(kit.props("backlog").asked[0]!.outcome).toMatchObject({ state: "settled", result: { slot: "a" }, by: { kind: "context", contextId: "workers" } })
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

  test("a settle that names the context it read the request among answers only a request addressed to or opened by it", async () => {
    const kit = requestTestKit()
    await kit.handle("day").open({ to: "backlog", kind: "file-ticket", input: {}, id: "file-l-1" })
    await expect(kit.person().settle({ id: "file-l-1", contextId: "workers", refusal: "Later." })).rejects.toThrow('Request "file-l-1" is neither addressed to nor opened by workers.')
    expect(kit.props("day").asked[0]!.outcome).toEqual({ state: "pending" })
    /* Read among the sender's rows or the receiver's, it is the one answered. */
    await kit.person().settle({ id: "file-l-1", contextId: "day", refusal: "Later." })
    expect(kit.props("day").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Later.", by: { kind: "user" } })
    await kit.handle("day").open({ to: "backlog", kind: "file-ticket", input: {}, id: "file-l-2" })
    await kit.handle("backlog").settle({ id: "file-l-2", contextId: "backlog", result: { filed: true } })
    expect(kit.props("day").asked[1]!.outcome).toMatchObject({ state: "settled", result: { filed: true } })
  })
})
