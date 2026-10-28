import { describe, expect, test } from "bun:test"

import type { ActionProps } from "../../tend/src/index"
import { agentCaller, conversationTestKit } from "../../tend/src/testing"
import { pinActions } from "./pin-actions"

const propsOf = (caller: ActionProps["caller"]): ActionProps => ({ caller } as ActionProps)

describe("the station's pin action", () => {
  test("pins the calling agent's own conversation to the ladder it names", async () => {
    const kit = conversationTestKit()
    const { id } = await kit.sessions.spawn({ displayName: "sensitive", conversation: { keepAlive: false } })
    expect(await pinActions.pinLadder.run(kit, { ladder: "us-only" }, propsOf(agentCaller(id)))).toEqual({ pinned: "us-only" })
    expect(kit.get(id).pinned).toBe("us-only")
  })

  test("is the agent's door alone: the person pins from the conversation", async () => {
    const kit = conversationTestKit()
    await expect(pinActions.pinLadder.run(kit, { ladder: "us-only" }, propsOf({ kind: "user" }))).rejects.toThrow("the person pins from the conversation's header")
  })
})
