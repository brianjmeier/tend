import { describe, expect, test } from "bun:test"

import { conversationTestKit } from "./testing"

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
