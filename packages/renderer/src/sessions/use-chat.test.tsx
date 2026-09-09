import "../../test-support/test-dom"

import { expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "@testing-library/react"

import type { TendChatPort } from "../../../protocol/src/client"
import { createChatController } from "../chat/chat-session"
import { paletteOf, useAgentPalette, useChatController } from "./use-chat"

const portWithSubscriptions = () => {
  let subscriptions = 0
  const port: TendChatPort = {
    subscribe: () => {
      subscriptions += 1
      return () => {
        subscriptions -= 1
      }
    },
    transcript: async () => ({}),
    draft: async () => {},
    prompt: async () => {},
    fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {},
    respond: async () => {},
    configure: async () => {},
    agentInfo: async () => ({}),
  }
  return { port, subscriptions: () => subscriptions }
}

test("a fresh background chat stays warm briefly, then releases and reconnects on return", async () => {
  const chat = portWithSubscriptions()
  let pending:
    | {
        readonly run: () => void
        readonly delay: number
        cancelled: boolean
      }
    | undefined
  const timers = {
    setTimeout: (run: () => void, delay: number) => {
      pending = { run, delay, cancelled: false }
      return pending as unknown as ReturnType<typeof setTimeout>
    },
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => {
      const timer = handle as unknown as NonNullable<typeof pending>
      timer.cancelled = true
    },
  }
  const Harness = ({ active }: { readonly active: boolean }) => {
    const controller = useChatController(chat.port, "sess-1", active, {
      retentionMs: 300,
      timers,
    })
    return <span>{controller === null ? "cold" : "warm"}</span>
  }

  const view = render(<Harness active />)
  await waitFor(() => expect(chat.subscriptions()).toBe(1))

  view.rerender(<Harness active={false} />)
  expect(chat.subscriptions()).toBe(1)
  expect(pending?.delay).toBe(300)

  act(() => pending?.run())
  await waitFor(() => expect(chat.subscriptions()).toBe(0))
  expect(view.getByText("cold")).toBeDefined()

  view.rerender(<Harness active />)
  await waitFor(() => expect(chat.subscriptions()).toBe(1))
  expect(view.getByText("warm")).toBeDefined()

  cleanup()
  expect(chat.subscriptions()).toBe(0)
})

test("a tab that starts in the background does not open a cold conversation", async () => {
  const chat = portWithSubscriptions()
  const Harness = () => {
    const controller = useChatController(chat.port, "sess-1", false)
    return <span>{controller === null ? "cold" : "warm"}</span>
  }

  const view = render(<Harness />)
  expect(view.getByText("cold")).toBeDefined()
  expect(chat.subscriptions()).toBe(0)
  cleanup()
})


test("agent palette survives idle/running transitions while its request is pending", async () => {
  let resolve!: (answer: unknown) => void
  let calls = 0
  const response = new Promise<unknown>((done) => { resolve = done })
  const chat = portWithSubscriptions()
  const controller = createChatController({ ...chat.port, agentInfo: async () => {
    calls += 1
    return response
  } }, "sess-palette")
  const Harness = ({ status }: { readonly status: "idle" | "running" }) => {
    const { palette } = useAgentPalette(controller, { ...controller.getModel(), epoch: 1, connection: "live", status }, true)
    return <span>{palette.models.map((model) => model.name).join(",")}</span>
  }
  const view = render(<Harness status="idle" />)
  expect(calls).toBe(1)
  view.rerender(<Harness status="running" />)
  await act(async () => {
    resolve({ models: { models: [{ id: "model-1", name: "Model 1", provider: "test" }] } })
    await response
  })
  view.rerender(<Harness status="idle" />)
  expect(view.container.textContent).toBe("Model 1")
  expect(calls).toBe(1)
  cleanup()
})

test("the palette keeps each command's source metadata and carries the guidance fact", () => {
  const launched = `/state/conversations/sess-1.launch-files/${"b".repeat(64)}-tend-pairing.md`
  const palette = paletteOf({
    commands: { commands: [{ name: "skill:my-pairing", description: "Mine", source: "skill", location: "path", sourceInfo: { path: launched } }] },
  })
  expect(palette.commands[0]?.sourceInfo).toEqual({ path: launched })
  expect(palette.guidance?.supplied).toEqual(["my-pairing"])
  expect(paletteOf({}).guidance).toBeNull()
  expect(paletteOf({ commands: { commands: [] } }).guidance?.line).toContain("No skill guidance is registered")
})

test("the guidance fact refreshes through the palette's refresh path (what /reload calls)", async () => {
  const launched = `/state/conversations/sess-2.launch-files/${"c".repeat(64)}-tend-pairing.md`
  const answers: unknown[] = [
    { commands: { commands: [] } },
    { commands: { commands: [{ name: "skill:authored", source: "skill", location: "path", sourceInfo: { path: launched } }] } },
  ]
  const chat = portWithSubscriptions()
  const controller = createChatController({ ...chat.port, agentInfo: async () => answers.shift() }, "sess-refresh")
  let refresh: () => void = () => {}
  const Harness = () => {
    const asked = useAgentPalette(controller, { ...controller.getModel(), epoch: 1, connection: "live", status: "idle" }, true)
    refresh = asked.refresh
    return <span>{asked.palette.guidance?.line ?? "no fact"}</span>
  }
  const view = render(<Harness />)
  await waitFor(() => expect(view.container.textContent).toContain("No skill guidance is registered"))
  act(() => refresh())
  await waitFor(() => expect(view.container.textContent).toContain("authored"))
  expect(view.container.textContent).toContain("registration only")
  cleanup()
})
