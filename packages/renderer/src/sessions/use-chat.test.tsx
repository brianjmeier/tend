import "../../test-support/test-dom"

import { expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import type { TendChatPort } from "../../../protocol/src/client"
import { modelsFromInfo, paletteOf, useChatController } from "./use-chat"
import { testClock } from "../../../protocol/src/test-clock"
import { TimersContext } from "../../../kit/src/clock"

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
    programs: async () => ({ currentProgram: "", programs: [] }),
  }
  return { port, subscriptions: () => subscriptions }
}

test("a fresh background chat stays warm briefly, then releases and reconnects on return", async () => {
  const chat = portWithSubscriptions()
  const clock = testClock()
  const Harness = ({ active }: { readonly active: boolean }) => {
    const controller = useChatController(chat.port, "sess-1", active, 300)
    return <span>{controller === null ? "cold" : "warm"}</span>
  }
  const onClock = (active: boolean) => (
    <TimersContext.Provider value={{ ...clock.timers, now: clock.now }}>
      <Harness active={active} />
    </TimersContext.Provider>
  )

  const view = render(onClock(true))
  await waitFor(() => expect(chat.subscriptions()).toBe(1))

  view.rerender(onClock(false))
  expect(chat.subscriptions()).toBe(1)
  expect(clock.pending()).toEqual([300])

  await act(() => clock.advance(300))
  await waitFor(() => expect(chat.subscriptions()).toBe(0))
  expect(view.getByText("cold")).toBeDefined()

  view.rerender(onClock(true))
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

test("the palette is the program's description: the reserved choices as pickers, the commands as rows", () => {
  const palette = paletteOf({
    settings: [
      { id: "model", label: "Model", kind: "choice", value: "test/model-1", options: [{ value: "test/model-1", label: "Model 1" }, { value: "bare", label: "Bare" }] },
      { id: "effort", label: "Thinking", kind: "choice", value: "high", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }] },
      { id: "compact", label: "Compact", kind: "action" },
    ],
    commands: [{ id: "session-name", label: "/session-name", description: "Name it" }],
    chips: [],
  })
  expect(palette.models).toEqual([
    { id: "model-1", name: "Model 1", provider: "test", value: "test/model-1" },
    { id: "bare", name: "Bare", value: "bare" },
  ])
  expect(palette.levels).toEqual(["low", "high"])
  expect(palette.commands).toEqual([{ id: "session-name", label: "/session-name", description: "Name it" }])
  /* A program that keeps no palette of its own says nothing about guidance. */
  expect(palette.guidance).toBeNull()
  expect(paletteOf({ settings: [], commands: [], chips: [] })).toEqual({ commands: [], models: [], levels: [], guidance: null })
})

test("the guidance fact reads the program's own palette in its detail, and carries each command's source metadata", () => {
  const launched = `/state/conversations/sess-1.launch-files/${"b".repeat(64)}-tend-pairing.md`
  const palette = paletteOf({
    settings: [], commands: [{ id: "skill:my-pairing", label: "/skill:my-pairing" }], chips: [],
    detail: { commands: { commands: [{ name: "skill:my-pairing", description: "Mine", source: "skill", location: "path", sourceInfo: { path: launched } }] } },
  })
  expect(palette.guidance?.supplied).toEqual(["my-pairing"])
  expect(paletteOf({ settings: [], commands: [], chips: [], detail: { commands: { commands: [] } } }).guidance?.line).toContain("No skill guidance is registered")
})

test("the live Pi catalog keeps two identically named LiteLLM routes and their input/output rates", () => {
  const models = [
    { provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66, cacheRead: 0.007, cacheWrite: 0 } },
    { provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5, cacheRead: 0.0075, cacheWrite: 0 } },
  ]
  const choices = modelsFromInfo({ models: { models } })
  expect(choices.map(choice => [choice.value, choice.cost])).toEqual([
    ["litellm/fireworks/global/deepseek-v4-1-flash", { input: 0.22, output: 0.66 }],
    ["litellm/venice/us/deepseek-v4-1-flash", { input: 0.375, output: 1.5 }],
  ])
  const palette = paletteOf({ settings: [{ id: "model", kind: "choice", label: "Model", options: choices.map(choice => ({ value: choice.value, label: choice.name })) }], commands: [], chips: [], detail: { models: { models } } })
  expect(palette.models).toEqual(choices)
  expect(modelsFromInfo({ models: { models: [{ provider: "litellm", id: "bad", cost: { input: -1, output: 2 } }] } })[0]?.cost).toBeUndefined()
})

test("a qualified target catalog keeps exact choice values and optional route facts", () => {
  const choices = modelsFromInfo({ models: { models: [
    { value: "sonnet", label: "Sonnet 5", cost: { input: 3, output: 15 }, legacy: true },
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", cost: { input: 0.22, output: 0.66 }, image: true, legacy: false },
  ] } })
  expect(choices).toEqual([
    { value: "sonnet", name: "Sonnet 5", id: "sonnet", cost: { input: 3, output: 15 }, legacy: true },
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", cost: { input: 0.22, output: 0.66 }, images: true, legacy: false },
  ])
  const palette = paletteOf({ settings: [{ id: "model", kind: "choice", label: "Model", options: choices.map(choice => ({ value: choice.value, label: choice.name })) }], commands: [], chips: [], detail: { models: { models: [
    { value: "sonnet", label: "Sonnet 5", legacy: true },
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", legacy: false },
  ] } } })
  expect(palette.models.map(choice => choice.legacy)).toEqual([true, false])
})
