import type { ReactNode } from "react"
import { render as renderDOM, type RenderOptions } from "@testing-library/react"
import { TimersContext } from "tend/kit"
import { testClock } from "tend/testing"

export * from "@testing-library/react"

export const render = (element: ReactNode, options?: RenderOptions) => {
  const clock = testClock({ now: 0 })
  const timers = { ...clock.timers, now: clock.now }
  const Parent = options?.wrapper ?? null
  return renderDOM(element, {
    ...options,
    wrapper: ({ children }) => <TimersContext.Provider value={timers}>{Parent === null ? children : <Parent>{children}</Parent>}</TimersContext.Provider>,
  })
}
