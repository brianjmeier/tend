/**
 * The frame router on its own (BD-06): what a live gesture asks of the
 * frames and of the router, move by move, with both injected and counted.
 */

import { describe, expect, test } from "bun:test"

import { BOARD_MAX_HTML_CHARS, type BoardShape } from "../../../boards/src/board-geometry"
import { routeArrow } from "../../../boards/src/board-route"
import { frameRouter, liveBoardOf, type ArrowRouter } from "./live-edit"

const counted = () => {
  const waiting: (() => void)[] = []
  const routed: string[] = []
  let asked = 0
  let painted = 0
  const route: ArrowRouter = (arrow, shapes) => {
    routed.push(arrow.id)
    return routeArrow(arrow, shapes)
  }
  const frame = (callback: () => void) => {
    asked += 1
    waiting.push(callback)
    return () => {
      const at = waiting.indexOf(callback)
      if (at >= 0) waiting.splice(at, 1)
    }
  }
  /* The paint a frame asks for renders the board as it stands. */
  let render = () => {}
  const router = frameRouter({ route, frame, onStale: () => { painted += 1; render() } })
  const play = () => { for (const callback of waiting.splice(0)) callback() }
  return {
    router,
    routed,
    play,
    onPaint: (next: () => void) => { render = next },
    asked: () => asked,
    painted: () => painted,
    waiting: () => waiting.length,
  }
}

const page = (x: number): BoardShape => ({ id: "page", kind: "html", x, y: 0, w: 400, h: 300, html: "x".repeat(BOARD_MAX_HTML_CHARS) })

describe("the frame router", () => {
  test("a board with no routed arrow on the held shapes asks for no frame and routes nothing, however large the held page", () => {
    const it = counted()
    const note: BoardShape = { id: "note", kind: "rect", x: 600, y: 0, w: 100, h: 40 }
    const plain: BoardShape = { id: "a1", kind: "arrow", from: "page", to: "note" }
    const shapes = [page(0), note, plain]
    for (let x = 1; x <= 20; x += 1) expect(it.router.routes(shapes, [page(x)]).size).toBe(0)
    expect(it.asked()).toBe(0)
    expect(it.routed).toEqual([])
  })

  test("the same geometry handed again as fresh objects is never routed again, and asks for no frame", () => {
    const it = counted()
    const note: BoardShape = { id: "note", kind: "rect", x: 600, y: 200, w: 100, h: 40 }
    const routed: BoardShape = { id: "r1", kind: "arrow", from: "page", to: "note", route: "auto" }
    const shapes = [page(0), note, routed]
    let held = [page(40)]
    it.onPaint(() => it.router.routes(shapes, held))
    expect(it.router.routes(shapes, held).size).toBe(0)
    it.play()
    expect(it.routed).toEqual(["r1"])
    /* Every render builds the held shapes anew; standing still is still. */
    held = [page(40)]
    expect(it.router.routes(shapes, held).get("r1")).toBeDefined()
    expect(it.waiting()).toBe(0)
    expect(it.routed).toEqual(["r1"])
  })

  test("a frame whose paint shows no gesture routes nothing, and the next gesture asks for a frame of its own", () => {
    const it = counted()
    const box: BoardShape = { id: "box", kind: "rect", x: 0, y: 0, w: 100, h: 40 }
    const far: BoardShape = { id: "far", kind: "rect", x: 400, y: 300, w: 100, h: 40 }
    const routed: BoardShape = { id: "r1", kind: "arrow", from: "box", to: "far", route: "auto" }
    const shapes = [box, far, routed]
    let held: BoardShape[] = [{ ...box, x: 10 }]
    it.onPaint(() => (held.length === 0 ? it.router.reset() : it.router.routes(shapes, held)))
    it.router.routes(shapes, held)
    expect(it.waiting()).toBe(1)
    /* Released before the frame: the release's render resets the router. */
    held = []
    it.router.reset()
    expect(it.waiting()).toBe(0)
    it.play()
    expect(it.painted()).toBe(0)
    held = [{ ...box, x: 30 }]
    it.router.routes(shapes, held)
    expect(it.waiting()).toBe(1)
    it.play()
    expect(it.routed).toEqual(["r1"])
  })

  test("an auto-routed arrow held without its route — an end being re-pointed (BD-08) — is routed for where it now goes, once a frame", () => {
    const it = counted()
    const a: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40 }
    const block: BoardShape = { id: "block", kind: "rect", x: 150, y: -20, w: 40, h: 200 }
    const c: BoardShape = { id: "c", kind: "rect", x: 300, y: 100, w: 100, h: 40 }
    const r1: BoardShape = { id: "r1", kind: "arrow", from: "a", to: { x: 60, y: 300 }, route: "auto", points: [{ x: 50, y: 170 }] }
    const shapes = [a, block, c, r1]
    const repointed: BoardShape = { id: "r1", kind: "arrow", from: "a", to: "c", route: "auto" }
    let live = liveBoardOf(shapes, [repointed], it.router.routes(shapes, [repointed]))
    it.onPaint(() => { live = liveBoardOf(shapes, [repointed], it.router.routes(shapes, [repointed])) })
    expect(it.routed).toEqual([])
    it.play()
    expect(it.routed).toEqual(["r1"])
    const drawn = live.shapes.find((shape) => shape.id === "r1")
    expect(drawn?.kind === "arrow" ? drawn.points?.length ?? 0 : 0).toBeGreaterThan(0)
    expect(drawn).toEqual({ ...repointed, points: routeArrow(repointed, shapes)! })
    /* A held arrow that carries its route (a move) is not routed. */
    const moved: BoardShape = { ...r1, from: { x: 10, y: 10 } }
    it.router.reset()
    expect(it.router.routes(shapes, [moved]).size).toBe(0)
    expect(it.waiting()).toBe(0)
  })
})
