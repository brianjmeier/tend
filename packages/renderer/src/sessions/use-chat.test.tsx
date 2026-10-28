import "../../test-support/test-dom"

import { expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import type { TendChatPort, TendChatStreamLine } from "../../../protocol/src/client"
import type { ChatController } from "../chat/chat-session"
import { modelsFromInfo, paletteOf, useChatController } from "./use-chat"
import { testClock } from "../../../protocol/src/test-clock"
import { TimersContext } from "../../../kit/src/clock"

const portWithSubscriptions = (overrides: Partial<TendChatPort> = {}) => {
  let subscriptions = 0
  let closes = 0
  let emit: (line: TendChatStreamLine) => void = () => {}
  const port: TendChatPort = {
    subscribe: (_id, handlers) => {
      emit = handlers.onLine
      subscriptions += 1
      return () => {
        closes += 1
        subscriptions -= 1
      }
    },
    transcript: async () => ({}),
    draft: async () => {},
    prompt: async () => ({ turn: "started" }),
    fork: async () => { throw new Error("Fork is unavailable in this fixture.") },
    abort: async () => {},
    withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {},
    respond: async () => {},
    configure: async () => {},
    programs: async () => ({ currentProgram: "", programs: [] }),
    ...overrides,
  }
  return { port, subscriptions: () => subscriptions, closes: () => closes, emit: (line: TendChatStreamLine) => emit(line) }
}

test("two views share one session owner and its last consumer closes the stream exactly once", async () => {
  const chat = portWithSubscriptions()
  const Harness = () => {
    const controller = useChatController(chat.port, "shared")
    return <span>{controller === null ? "cold" : "warm"}</span>
  }
  const first = render(<Harness />)
  const second = render(<Harness />)
  await waitFor(() => expect(chat.subscriptions()).toBe(1))
  first.unmount()
  expect(chat.subscriptions()).toBe(1)
  expect(chat.closes()).toBe(0)
  second.unmount()
  expect(chat.subscriptions()).toBe(0)
  expect(chat.closes()).toBe(1)
})

test("an explicit work lease retains an unmounted owner for a bounded interval and cleans up once", async () => {
  const chat = portWithSubscriptions()
  const clock = testClock({ startsAt: 0 })
  let current!: ChatController
  const Harness = () => {
    const controller = useChatController(chat.port, "leased", true, 300)
    if (controller !== null) current = controller
    return <span>{controller === null ? "cold" : "warm"}</span>
  }
  const view = render(<TimersContext.Provider value={{ ...clock.timers, now: clock.now }}><Harness /></TimersContext.Provider>)
  await waitFor(() => expect(chat.subscriptions()).toBe(1))
  const release = current.retainWork()
  view.unmount()
  await act(() => clock.advance(299))
  expect(chat.subscriptions()).toBe(1)
  await act(() => clock.advance(1))
  expect(chat.subscriptions()).toBe(0)
  expect(chat.closes()).toBe(1)
  release()
  release()
  current.stop()
  expect(chat.closes()).toBe(1)
})

for (const returnBeforeAnswer of [true, false]) {
  test(`a pending program change ${returnBeforeAnswer ? "reattaches to the current prompt route" : "preserves its admitted authored route after unmount"} and keeps its epoch gate`, async () => {
    const acknowledgement = Promise.withResolvers<void>()
    const calls: string[] = []
    const chat = portWithSubscriptions({ configure: () => acknowledgement.promise, prompt: async () => { calls.push("client"); return { turn: "started" } } })
    const clock = testClock({ startsAt: 0 })
    let current!: ChatController
    const firstRoute = { ...chat.port, prompt: async () => { calls.push("first view"); return { turn: "started" } } } satisfies TendChatPort
    const nextRoute = { ...chat.port, prompt: async (_id, input) => { calls.push(`next view:${input.message}`); return { turn: "started" } } } satisfies TendChatPort
    const firstPrepare = (input: Parameters<TendChatPort["prompt"]>[1]) => ({ ...input, message: `first:${input.message}` })
    const nextPrepare = (input: Parameters<TendChatPort["prompt"]>[1]) => ({ ...input, message: `next:${input.message}` })
    const Harness = ({ next = false }: { next?: boolean }) => {
      const controller = useChatController(next ? nextRoute : firstRoute, "switching", true, 300, next ? nextPrepare : firstPrepare, chat.port)
      if (controller !== null) current = controller
      return <span>{controller === null ? "cold" : "warm"}</span>
    }
    const element = (next = false) => <TimersContext.Provider value={{ ...clock.timers, now: clock.now }}><Harness next={next} /></TimersContext.Provider>
    const view = render(element())
    await waitFor(() => expect(chat.subscriptions()).toBe(1))
    act(() => chat.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: "", items: [] } }))
    let change!: Promise<boolean>
    act(() => { change = current.configure({ setting: "program", value: "codex" }) })
    const retained = current
    view.unmount()
    const reopened = returnBeforeAnswer ? render(element(true)) : undefined
    if (reopened !== undefined) await waitFor(() => expect(reopened.getByText("warm")).toBeDefined())
    expect(current).toBe(retained)
    expect(chat.subscriptions()).toBe(1)
    await act(() => current.prompt("held words", "held words"))
    expect(calls).toEqual([])
    await act(async () => { acknowledgement.resolve(); await change })
    await act(() => chat.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, status: "idle", draft: "stale echo", items: [] } }))
    expect(calls).toEqual([])
    await act(() => chat.emit({ kind: "hello", epoch: 2 }))
    expect(calls).toEqual([])
    await act(() => chat.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, status: "idle", draft: "", items: [] } }))
    expect(calls).toEqual(returnBeforeAnswer ? ["next view:next:held words"] : ["first view"])
    reopened?.unmount()
    await act(() => clock.advance(300))
    expect(chat.subscriptions()).toBe(0)
    expect(chat.closes()).toBe(1)
  })
}

test("a fresh background chat stays warm briefly, then releases and reconnects on return", async () => {
  const chat = portWithSubscriptions()
  const clock = testClock({ startsAt: 0 })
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
  expect(modelsFromInfo({ models: { models: [{ value: "litellm/pricey", name: "Pricey", refusal: "Pricey costs $10.00 per 1M input tokens; Safety allows at most $0.50." }] } })[0]?.refusal)
    .toBe("Pricey costs $10.00 per 1M input tokens; Safety allows at most $0.50.")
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
