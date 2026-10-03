/**
 * The Pencil probe's face (BD-42) on its own seams: the visual viewport it
 * is handed (the keyboard's fall is measured from the height at its mount,
 * and a pinch is not a keyboard), a scroll of an element that never reaches
 * the window's bubble, and — through the sample seam — that once unmounted
 * it hears nothing at all. What it prints on the board, and that the board
 * beneath sees every event, is BoardCanvas.test.tsx's.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "../../test-support/render"

import { PenProbe, type ProbeViewport } from "./PenProbe"
import type { ProbeSample } from "./pen-probe"

afterEach(cleanup)

/** A visual viewport as the probe reads it: a target with a scale and a size a test moves by hand. */
type HandViewport = ProbeViewport & { scale: number; width: number; height: number; dispatchEvent: (event: Event) => boolean }
const viewportOf = (height: number, width = 1194): HandViewport => Object.assign(new window.EventTarget(), { scale: 1, width, height }) as unknown as HandViewport
/** The viewport reports a change, as it does on a keyboard or a pinch. */
const resized = (viewport: HandViewport): void => {
  act(() => {
    viewport.dispatchEvent(new window.Event("resize"))
  })
}

const framesByHand = () => {
  let tick: ((t: number) => void) | null = null
  const frames = (onFrame: (t: number) => void) => {
    tick = onFrame
    return () => {
      tick = null
    }
  }
  return { frames, playing: () => tick !== null }
}

const line = (container: HTMLElement, key: string) => container.querySelector(`[data-probe="${key}"]`)?.textContent ?? null

const pen = { pointerId: 7, pointerType: "pen", button: 0, buttons: 1, clientX: 10, clientY: 10 }

describe("the Pencil probe's face", () => {
  test("the viewport's height at the mount is the keyboard's baseline: its first resize already reads the fall, and a pinch does not", () => {
    const viewport = viewportOf(760)
    const heard: ProbeSample[] = []
    const { container } = render(<PenProbe frames={framesByHand().frames} viewport={viewport} onSample={(sample) => heard.push(sample)} />)
    expect(heard).toEqual([{ kind: "viewport", t: expect.any(Number), scale: 1, width: 1194, height: 760 }])
    expect(line(container, "viewport")).toBe("0 px")
    /* The keyboard opens: the viewport's only event so far is the shrunken height. */
    viewport.height = 440
    resized(viewport)
    expect(line(container, "viewport")).toBe("320 px")
    /* It closes, then the chrome is pinched: the pinch's smaller height is not a keyboard. */
    viewport.height = 760
    resized(viewport)
    viewport.scale = 2.5
    viewport.height = 304
    resized(viewport)
    expect(line(container, "viewport")).toBe("320 px")
    expect(line(container, "pinched")).toBe("yes · scale 2.50")
    /* Unpinched and rotated to portrait: a viewport taller than at the mount is no keyboard, and the fall stands as it was. */
    viewport.scale = 1
    viewport.width = 834
    viewport.height = 1194
    resized(viewport)
    expect(line(container, "viewport")).toBe("320 px")
    /* A WebKit gesture the page cancelled: the fingers pinched, the chrome did not zoom. */
    const gestured = render(<PenProbe frames={framesByHand().frames} viewport={viewportOf(760)} />)
    act(() => {
      fireEvent(window, Object.assign(new window.Event("gesturechange"), { scale: 1.8 }))
    })
    expect(line(gestured.container, "gesture")).toBe("yes · scale 1.80")
    expect(line(gestured.container, "pinched")).toBe("no · scale 1.00")
  })

  test("without a visual viewport the line says so", () => {
    const { container } = render(<PenProbe frames={framesByHand().frames} viewport={null} />)
    expect(line(container, "viewport")).toBe("no visualViewport")
  })

  test("a scrolling element's scroll is heard, though it bubbles to nothing: the mobile page's root rubber-bands without a window scroll", () => {
    const { container } = render(<PenProbe frames={framesByHand().frames} viewport={viewportOf(760)} />)
    const root = document.createElement("div")
    Object.defineProperty(root, "scrollHeight", { value: 1400 })
    Object.defineProperty(root, "clientHeight", { value: 760 })
    document.body.appendChild(root)
    try {
      root.scrollTop = 120
      act(() => {
        fireEvent.scroll(root)
      })
      expect(line(container, "rubber-band")).toBe("no · 0 px · scrolled")
      root.scrollTop = -48
      act(() => {
        fireEvent.scroll(root)
      })
      expect(line(container, "rubber-band")).toBe("yes · 48 px · scrolled")
    } finally {
      root.remove()
    }
  })

  test("off the sheet, nothing is heard any more: no pointer, viewport, scroll or frame reaches the probe once it has unmounted", () => {
    const viewport = viewportOf(760)
    const hand = framesByHand()
    const heard: ProbeSample[] = []
    const view = render(<PenProbe frames={hand.frames} viewport={viewport} onSample={(sample) => heard.push(sample)} />)
    fireEvent.pointerDown(document.body, pen)
    fireEvent.pointerUp(document.body, { ...pen, buttons: 0 })
    resized(viewport)
    act(() => {
      fireEvent.scroll(document)
    })
    const before = heard.length
    expect(heard.map((sample) => sample.kind)).toEqual(["viewport", "pointer", "pointer", "viewport", "scroll"])
    expect(hand.playing()).toBe(true)
    view.unmount()
    expect(hand.playing()).toBe(false)
    fireEvent.pointerDown(document.body, pen)
    fireEvent.pointerUp(document.body, { ...pen, buttons: 0 })
    fireEvent.dblClick(document.body)
    resized(viewport)
    fireEvent.scroll(document)
    fireEvent(window, Object.assign(new window.Event("gesturechange"), { scale: 1.5 }))
    expect(heard.length).toBe(before)
  })
})
