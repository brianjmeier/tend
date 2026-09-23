/**
 * The leaf, tested as a screen meets it: what it announces and when, the
 * wait's cosmetic life beside the operation's truth, the fixed boxes, and
 * the stylesheet carrying exactly the motion source's keyframes.
 *
 * Polls inside `waitFor` assert a boolean, never a DOM node: a failing
 * `expect(node).toBeNull()` formats the happy-dom node and was measured at
 * 300–640 ms per failure, which starved the very timers the poll waits on.
 */

import "../../renderer/test-support/test-dom"
import { setScreenWidth } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import type { ReactElement } from "react"

import { manualClock } from "../test-support/manual-timers"
import { TimersContext } from "./clock"
import { ClockBusy, Loader, LOADER_SIZES, Wait, WAIT_DELAY_MS, WAIT_MINIMUM_MS } from "./loader"
import { GUST, GUST_FRAMES, DRIFT, DRIFT_FRAMES, SETTLE_MS, leafKeyframesCss } from "../motion/leaf-loader"
import { stylesheet } from "./stylesheet-reading"

afterEach(cleanup)
afterEach(() => setScreenWidth(1440))

/** A wait on a clock the test steps: the delay, the stay and the settle
 *  are the product's numbers, run on the injected timers (clock.ts). */
const waitOn = (element: ReactElement) => {
  const clock = manualClock()
  const on = (next: ReactElement) => <TimersContext.Provider value={clock.timers}>{next}</TimersContext.Provider>
  const view = render(on(element))
  return {
    view,
    rerender: (next: ReactElement) => act(() => view.rerender(on(next))),
    /** Move the clock on inside React's act, so what the tick sets shows. */
    pass: (ms: number) => act(() => clock.advance(ms)),
    clock,
  }
}

/** The wait's leaf and its container, as booleans (see the header). */
const leafShown = (container: HTMLElement): boolean => container.querySelector("[data-loader]") !== null
const waitShown = (container: HTMLElement): boolean => container.querySelector("[data-wait]") !== null
const waitPhase = (container: HTMLElement): string | null => container.querySelector("[data-wait]")?.getAttribute("data-wait") ?? null

/** A `matchMedia` for these tests: reduced motion answers `reduce`, every
 *  list records its listeners so a preference change can be fired and
 *  subscriptions counted. A fresh function each call, so screen.ts's cache
 *  re-reads it. */
type FakeList = MediaQueryList & { readonly listeners: Array<() => void>; matches: boolean }
const installMatchMedia = (reduce: boolean): Map<string, FakeList> => {
  const lists = new Map<string, FakeList>()
  window.matchMedia = ((query: string) => {
    const held = lists.get(query)
    if (held !== undefined) return held
    const list = {
      matches: query.includes("prefers-reduced-motion") ? reduce : false,
      media: query,
      onchange: null,
      listeners: [] as Array<() => void>,
      addEventListener(_type: string, listener: () => void) {
        list.listeners.push(listener)
      },
      removeEventListener(_type: string, listener: () => void) {
        list.listeners.splice(list.listeners.indexOf(listener), 1)
      },
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    } as unknown as FakeList
    lists.set(query, list)
    return list
  }) as typeof window.matchMedia
  return lists
}

describe("the leaf", () => {
  test("announces its label while waiting, and never while settling or still", () => {
    const view = render(<Loader label="Waking…" />)
    expect(view.getByRole("status", { name: "Waking…" })).toBeDefined()
    view.rerender(<Loader label="Waking…" phase="settling" />)
    expect(view.queryByRole("status")).toBeNull()
    expect(view.container.querySelector("[data-loader]")?.getAttribute("aria-hidden")).toBe("true")
    view.rerender(<Loader label="Waking…" phase="still" />)
    expect(view.queryByRole("status")).toBeNull()
  })

  test("a quiet leaf is paint only", () => {
    const view = render(<Loader quiet />)
    expect(view.queryByRole("status")).toBeNull()
    expect(view.container.querySelector("[data-loader]")?.getAttribute("aria-hidden")).toBe("true")
  })

  test("four fixed boxes, the leaf inside each; the XS leaf fits a 16px switch track", () => {
    for (const [size, { box, leaf }] of Object.entries(LOADER_SIZES)) {
      const view = render(<Loader size={size as keyof typeof LOADER_SIZES} quiet />)
      const held = view.container.querySelector("[data-loader]") as HTMLElement
      expect(held.style.width).toBe(`${box}px`)
      expect(held.style.height).toBe(`${box}px`)
      expect(held.querySelector("svg")?.getAttribute("width")).toBe(String(leaf))
      expect(leaf).toBeLessThan(box)
      cleanup()
    }
    expect(LOADER_SIZES.xs.box).toBeLessThanOrEqual(16)
  })

  test("the stem and the blade are two parts with their own anchors, moving only while waiting", () => {
    const view = render(<Loader />)
    const [stem, blade] = view.container.querySelectorAll("[data-leaf-part=stem], [data-leaf-part=blade]")
    expect(stem?.getAttribute("style")).toContain("transform-origin: 25% 90%")
    expect(blade?.getAttribute("style")).toContain("transform-origin: 20% 100%")
    expect(stem?.getAttribute("class")).toContain("animate-leaf-gust")
    expect(blade?.getAttribute("class")).toContain("animate-leaf-bend")
    view.rerender(<Loader phase="still" />)
    const restingStem = view.container.querySelector("[data-leaf-part=stem]")
    expect(restingStem?.getAttribute("class") ?? "").not.toContain("animate-leaf-gust")
    expect(restingStem?.getAttribute("style")).toContain("rotate(-4deg)")
    /* Settling keeps the wind's classes on the parts so the settle can read
       the pose the wind left them in before it takes over. */
    view.rerender(<Loader phase="settling" />)
    const settlingStem = view.container.querySelector("[data-leaf-part=stem]")
    expect(settlingStem?.getAttribute("class")).toContain("animate-leaf-gust")
    expect(settlingStem?.getAttribute("style") ?? "").not.toContain("rotate(-4deg)")
  })

  test("the retired busy clock draws the XS leaf — in the wind while busy, still when lost", () => {
    const view = render(<ClockBusy busy size={12} />)
    expect(view.container.querySelector("[data-loader='xs'][data-phase='waiting']")).not.toBeNull()
    view.rerender(<ClockBusy busy={false} size={12} />)
    expect(view.container.querySelector("[data-loader='xs'][data-phase='still']")).not.toBeNull()
  })

  test("a settle stops where it stands when reduced motion turns on, and leaks neither its animations nor its listener", () => {
    const lists = installMatchMedia(false)
    const cancelled: number[] = []
    const animate = function (this: Element) {
      const id = cancelled.length
      cancelled.push(0)
      return { cancel: () => (cancelled[id] = (cancelled[id] ?? 0) + 1) } as unknown as Animation
    }
    const proto = (window as unknown as { Element: typeof Element }).Element.prototype
    const original = proto.animate
    proto.animate = animate as typeof proto.animate
    try {
      const view = render(<Loader phase="waiting" />)
      view.rerender(<Loader phase="settling" />)
      /* Three parts settle: the stem, the blade and the drift. */
      expect(cancelled.length).toBe(3)
      const list = lists.get("(prefers-reduced-motion: reduce)")!
      expect(list.listeners.length).toBe(1)
      list.matches = true
      act(() => {
        for (const listener of list.listeners) listener()
      })
      expect(cancelled).toEqual([1, 1, 1])
      view.unmount()
      /* Cancelled once more by the cleanup (idempotent), listener gone. */
      expect(cancelled).toEqual([2, 2, 2])
      expect(list.listeners.length).toBe(0)
    } finally {
      proto.animate = original
    }
  })
})

describe("the wait's life beside the truth", () => {
  test("the words and the one announcement stand the instant the work is busy; a quick answer never shows a leaf", () => {
    const { view, rerender, pass } = waitOn(<Wait busy label="Waking…">Waking…</Wait>)
    /* At once: the words, the status; not the leaf — its place is held. */
    expect(view.getByRole("status").textContent).toBe("Waking…")
    expect(leafShown(view.container)).toBe(false)
    expect(waitPhase(view.container)).toBe("hidden")
    const held = view.container.querySelector("[data-wait] > span") as HTMLElement
    expect(held.style.width).toBe(`${LOADER_SIZES.sm.box}px`)
    rerender(<Wait busy={false} label="Waking…">Waking…</Wait>)
    expect(waitShown(view.container)).toBe(false)
    pass(WAIT_DELAY_MS + 40)
    expect(waitShown(view.container)).toBe(false)
  })

  test("a wait past the delay shows the leaf — not a moment before; with no words the label is the announcement; a full-page wait's leaf shows at once", () => {
    const { view, pass } = waitOn(<Wait busy label="Waking…" />)
    expect(view.getByRole("status", { name: "Waking…" })).toBeDefined()
    expect(leafShown(view.container)).toBe(false)
    pass(WAIT_DELAY_MS - 1)
    expect(leafShown(view.container)).toBe(false)
    pass(1)
    expect(leafShown(view.container)).toBe(true)
    expect(waitPhase(view.container)).toBe("waiting")
    cleanup()
    const page = waitOn(<Wait busy immediate>Opening Tend…</Wait>)
    expect(page.view.getByRole("status").textContent).toBe("Opening Tend…")
    expect(leafShown(page.view.container)).toBe(true)
  })

  test("when the work ends the words go at once and the leaf settles without announcing, then leaves", () => {
    const { view, rerender, pass } = waitOn(<Wait busy immediate label="Waking…">Waking…</Wait>)
    expect(view.getByText("Waking…")).toBeDefined()
    rerender(<Wait busy={false} immediate label="Waking…">Waking…</Wait>)
    /* The truth changed synchronously: no words, no live region, paint
       settling — the phase flips in the same act as the rerender. */
    expect(view.queryByText("Waking…")).toBeNull()
    expect(view.queryByRole("status")).toBeNull()
    expect(waitPhase(view.container)).toBe("settling")
    expect(view.container.querySelector("[data-wait]")?.getAttribute("aria-hidden")).toBe("true")
    /* Then the leaf leaves after the 900 ms settle: not before, and on the
       tick itself. */
    pass(SETTLE_MS - 1)
    expect(waitPhase(view.container)).toBe("settling")
    pass(1)
    expect(waitShown(view.container)).toBe(false)
  })

  test("a wait that returns while the leaf settles picks the wind back up", () => {
    const { view, rerender } = waitOn(<Wait busy immediate />)
    rerender(<Wait busy={false} immediate />)
    expect(waitPhase(view.container)).toBe("settling")
    rerender(<Wait busy immediate />)
    expect(waitPhase(view.container)).toBe("waiting")
  })

  test("an immediate wait that ends quickly under reduced motion keeps its minimum stay, then leaves; unmounting mid-stay is clean", () => {
    installMatchMedia(true)
    const { view, rerender, pass, clock } = waitOn(<Wait busy immediate label="Waking…" />)
    expect(waitPhase(view.container)).toBe("waiting")
    pass(100)
    rerender(<Wait busy={false} immediate label="Waking…" />)
    /* No settle without motion: still waiting (paint only), and still
       there until the 600 ms minimum from its first showing is up. */
    expect(waitPhase(view.container)).toBe("waiting")
    expect(view.container.querySelector("[data-wait]")?.getAttribute("aria-hidden")).toBe("true")
    pass(WAIT_MINIMUM_MS - 100 - 1)
    expect(waitShown(view.container)).toBe(true)
    pass(1)
    expect(waitShown(view.container)).toBe(false)
    /* And a wait taken down mid-stay leaves no timer behind to set state
       on an unmounted component. */
    const second = waitOn(<Wait busy immediate label="Waking…" />)
    second.rerender(<Wait busy={false} immediate label="Waking…" />)
    expect(waitPhase(second.view.container)).toBe("waiting")
    expect(second.clock.pending()).toEqual([WAIT_MINIMUM_MS])
    second.view.unmount()
    expect(second.clock.pending()).toEqual([])
    expect(clock.pending()).toEqual([])
  })
})

describe("the motion source", () => {
  test("design-system.css carries exactly the leaf's keyframes from motion/leaf-loader.ts", () => {
    expect(stylesheet).toContain(leafKeyframesCss())
  })

  test("the gust and the drift keep their own periods — 156 and 270 frames, never one loop", () => {
    expect(GUST_FRAMES).toBe(156)
    expect(DRIFT_FRAMES).toBe(270)
    expect(GUST[GUST.length - 1]?.frame).toBe(GUST_FRAMES)
    expect(DRIFT[DRIFT.length - 1]?.frame).toBe(DRIFT_FRAMES)
    /* Two gusts, one large (+14) and one small (+8), from a −4 rest. */
    const peaks = GUST.filter((key) => key.value > 0).map((key) => key.value)
    expect(Math.max(...peaks)).toBe(14)
    expect(peaks).toContain(8)
    expect(GUST[0]?.value).toBe(-4)
  })

  test("the busy clock's hands and the old sway are gone from the sheet", () => {
    expect(stylesheet).not.toContain("tend-clock-")
    expect(stylesheet).not.toContain("tend-leaf-sway")
  })
})
