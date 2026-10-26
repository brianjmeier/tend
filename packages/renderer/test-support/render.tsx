import type { JSXElementConstructor, ReactNode } from "react"
import {
  act,
  render as renderDOM,
  renderHook as renderDOMHook,
  type RenderHookOptions,
  type RenderOptions,
} from "@testing-library/react"
import { testClock, type TestClock } from "../../protocol/src/test-clock"
import { makeMinuteClock, MINUTE_MS } from "../src/shell/clock"
import { RendererIOProvider, type RendererIO } from "../src/platform/renderer-io"

export * from "@testing-library/react"

let nextRoot = 0

const controlledIO = (clock: TestClock): RendererIO => {
  const rootId = ++nextRoot
  let nextId = 0
  return {
    timers: { ...clock.timers, now: clock.now },
    clock: makeMinuteClock({ timers: clock.timers, read: clock.now, period: MINUTE_MS }),
    mintId: () => `test-root-${rootId}-id-${++nextId}`,
    clipboard: { write: async () => { throw new Error("This test gave the renderer no clipboard.") } },
  }
}

const wrapped = (io: RendererIO, Wrapper: JSXElementConstructor<{ children: ReactNode }> | null) =>
  function IO({ children }: { children: ReactNode }) {
    return <RendererIOProvider io={io}>{Wrapper === null ? children : <Wrapper>{children}</Wrapper>}</RendererIOProvider>
  }

export const renderWithClock = (element: ReactNode, clock: TestClock, options?: RenderOptions) => {
  const io = controlledIO(clock)
  const view = renderDOM(element, { ...options, wrapper: wrapped(io, options?.wrapper ?? null) })
  return { view, clock, advance: (ms: number) => act(async () => clock.advance(ms)) }
}

export const renderOnIO = (element: ReactNode, options?: RenderOptions) => renderWithClock(element, testClock({ startsAt: 0 }), options)

export const render = (element: ReactNode, options?: RenderOptions) => renderOnIO(element, options).view

export const renderHook = <Result, Props>(hook: (props: Props) => Result, options?: RenderHookOptions<Props>) => {
  const io = controlledIO(testClock({ startsAt: 0 }))
  return renderDOMHook(hook, { ...options, wrapper: wrapped(io, options?.wrapper ?? null) })
}
