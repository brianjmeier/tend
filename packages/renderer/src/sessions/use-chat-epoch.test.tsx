import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "@testing-library/react"
import type { TendChatPort } from "../../../protocol/src/client"
import { createChatController } from "../chat/chat-session"
import { useAgentPalette } from "./use-chat"

test("a revived process does not claim its predecessor's registered guidance", async () => {
  let calls = 0
  let answer!: (value: unknown) => void
  const response = new Promise((resolve) => { answer = resolve })
  const port: TendChatPort = {
    subscribe: () => () => {}, transcript: async () => ({}), draft: async () => {}, prompt: async () => {},
    fork: async () => ({ cancelled: true, text: "" }), abort: async () => {}, respond: async () => {}, configure: async () => {},
    agentInfo: async () => {
      calls += 1
      if (calls > 1) return response
      return { commands: { commands: [{ name: "skill:old-preferences", source: "skill", sourceInfo: { path: "/state/conversations/sess-1.launch-files/hash-tend-pairing.md" } }] } }
    },
  }
  const controller = createChatController(port, "sess-1")
  const Harness = ({ epoch }: { epoch: number }) => {
    const { palette } = useAgentPalette(controller, { ...controller.getModel(), epoch, connection: "live", status: "idle" }, true)
    return <span>{palette.guidance?.line ?? "No current process fact"}</span>
  }
  const view = render(<Harness epoch={1} />)
  try {
    await waitFor(() => expect(view.container.textContent).toContain("old-preferences"))
    view.rerender(<Harness epoch={2} />)
    expect(calls).toBe(2)
    expect(view.container.textContent).not.toContain("old-preferences")
    expect(view.container.textContent).toBe("No current process fact")
    await act(async () => { answer({ commands: { commands: [] } }); await response })
    expect(view.container.textContent).toContain("No skill guidance is registered")
  } finally { cleanup() }
})

test("a replacement controller with the same epoch waits for its own guidance", async () => {
  const port: TendChatPort = {
    subscribe: () => () => {}, transcript: async () => ({}), draft: async () => {}, prompt: async () => {},
    fork: async () => ({ cancelled: true, text: "" }), abort: async () => {}, respond: async () => {}, configure: async () => {},
    agentInfo: async () => ({ commands: { commands: [] } }),
  }
  const first = createChatController(port, "sess-1")
  let calls = 0
  const replacement = createChatController({ ...port, agentInfo: async () => {
    calls += 1
    throw new Error("process still starting")
  } }, "sess-2")
  const Harness = ({ controller }: { controller: typeof first }) => {
    const { palette } = useAgentPalette(controller, { ...controller.getModel(), epoch: 1, connection: "live", status: "idle" }, true)
    return <span>{palette.guidance?.line ?? "No current process fact"}</span>
  }
  const view = render(<Harness controller={first} />)
  try {
    await waitFor(() => expect(view.container.textContent).toContain("No skill guidance is registered"))
    await act(async () => { view.rerender(<Harness controller={replacement} />) })
    expect(calls).toBe(1)
    expect(view.container.textContent).toBe("No current process fact")
  } finally { cleanup() }
})
