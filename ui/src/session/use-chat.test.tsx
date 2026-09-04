import "../test-dom"

import { expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "@testing-library/react"

import type { TendChatPort } from "../client"
import { useChatController } from "./use-chat"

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
