import type { ReactNode } from "react"
import { render as renderDOM, type RenderOptions } from "@testing-library/react"
import { IdsContext, TimersContext } from "tend/kit"
import { testClock } from "tend/testing"

export * from "@testing-library/react"

let nextRoot = 0

export const render = (element: ReactNode, options?: RenderOptions) => {
  const clock = testClock({ startsAt: 0 })
  const rootId = ++nextRoot
  let nextId = 0
  const mint = () => `template-root-${rootId}-id-${++nextId}`
  const timers = { ...clock.timers, now: clock.now }
  const Parent = options?.wrapper ?? null
  return renderDOM(element, {
    ...options,
    wrapper: ({ children }) => <TimersContext.Provider value={timers}><IdsContext.Provider value={mint}>{Parent === null ? children : <Parent>{children}</Parent>}</IdsContext.Provider></TimersContext.Provider>,
  })
}
