/**
 * The time left on something that ends by itself is a hairline that
 * shrinks from full to empty over its stand — never a number of seconds.
 * A bar drawn mid-stand opens part-way down and keeps its start however
 * often it is drawn again; a new stand starts it over; it holds still when
 * paused; with reduced motion it steps once a second. A screen reader
 * hears a progress bar with its label and the seconds left.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { renderOnClock } from "../test-support/render-on-clock"
import { TimeLeft, Toast, type Stand } from "./index"

const realMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
})

const reducedMotion = () => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

const barOf = (stand: Stand, isPaused: boolean) => {
  const clocked = renderOnClock(<div className="relative"><TimeLeft stand={stand} isPaused={isPaused} label="Pushing the fix" /></div>)
  const bar = () => clocked.view.getByRole("progressbar", { name: "Pushing the fix" })
  return { ...clocked, bar }
}

describe("the time left", () => {
  test("is a bar that shrinks over the whole stand, with no words on the page and the seconds left for a screen reader", () => {
    const { view, bar } = barOf({ startedAt: 0, ms: 5_000 }, false)
    expect(view.container.textContent).toBe("")
    expect(bar().style.animationDuration).toBe("5000ms")
    expect(bar().style.animationDelay).toBe("0ms")
    expect(bar().style.animationTimingFunction).toBe("linear")
    expect(bar().getAttribute("data-time-left")).toBe("running")
    expect(bar().getAttribute("aria-valuetext")).toBe("5 seconds left")
  })

  test("drawn mid-stand, it opens part-way down, and drawing it again later keeps its start", () => {
    const { clock, rerender, bar } = barOf({ startedAt: -2_000, ms: 5_000 }, false)
    expect(bar().style.animationDelay).toBe("-2000ms")
    expect(bar().getAttribute("aria-valuetext")).toBe("3 seconds left")
    const drawn = bar()
    clock.advance(1_000)
    rerender(<div className="relative"><TimeLeft stand={{ startedAt: -2_000, ms: 5_000 }} isPaused={false} label="Pushing the fix" /></div>)
    expect(bar()).toBe(drawn)
    expect(bar().style.animationDelay).toBe("-2000ms")
  })

  test("a new stand starts it over full", () => {
    const { clock, rerender, bar } = barOf({ startedAt: 0, ms: 5_000 }, false)
    const first = bar()
    clock.advance(3_000)
    rerender(<div className="relative"><TimeLeft stand={{ startedAt: 3_000, ms: 5_000 }} isPaused={false} label="Pushing the fix" /></div>)
    expect(bar()).not.toBe(first)
    expect(bar().style.animationDelay).toBe("0ms")
  })

  test("a stand already over draws an empty bar", () => {
    const { bar } = barOf({ startedAt: -9_000, ms: 5_000 }, false)
    expect(bar().style.animationDelay).toBe("-5000ms")
    expect(bar().getAttribute("aria-valuetext")).toBe("0 seconds left")
  })

  test("paused, it holds still where it stands", () => {
    const { bar } = barOf({ startedAt: 0, ms: 5_000 }, true)
    expect(bar().style.animationPlayState).toBe("paused")
    expect(bar().getAttribute("data-time-left")).toBe("paused")
  })

  test("with reduced motion it shrinks in one step a second", () => {
    reducedMotion()
    const { bar } = barOf({ startedAt: 0, ms: 5_000 }, false)
    expect(bar().style.animationTimingFunction).toBe("steps(5, end)")
  })
})

describe("a toast", () => {
  test("its caller lets go of after a while carries the shrinking hairline, and never a number", () => {
    const { view } = renderOnClock(<Toast standsMs={4_000}>Too narrow to split</Toast>)
    const bar = view.getByRole("progressbar", { name: "Time left" })
    expect(bar.style.animationDuration).toBe("4000ms")
    expect(view.getByRole("status").textContent).toBe("Too narrow to split")
  })

  test("that stands until its caller lets it go has no hairline", () => {
    const { view } = renderOnClock(<Toast standsMs={null}>The board could not be started.</Toast>)
    expect(view.queryByRole("progressbar")).toBeNull()
  })
})
