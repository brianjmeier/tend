/**
 * The canvas's diagram cache (BD-53): one draw per source and appearance,
 * shared while it is in flight, sixty-four remembered and the oldest
 * forgotten, a failed load retried by forgetting; and the drawing read out
 * of Mermaid's SVG — its content and its box — mounted under the shape's
 * own id in place of the render token.
 */

import { describe, expect, test } from "bun:test"

import { mermaidDigest } from "../../../boards/src/board-mermaid"
import { diagramThemeOf } from "../../../kit/src/board-diagram-theme"
import { DIAGRAM_CACHE_SIZE, DiagramCache, drawingOf, mountDiagram, mountIdOf, renderTokenOf } from "./diagram-cache"
import type { DiagramRenderer, DiagramResult } from "./mermaid-render"

const light = diagramThemeOf({}, "light")
const dark = diagramThemeOf({}, "dark")

/** A renderer that answers by hand: each call is recorded, and the test
 *  settles it when it likes. */
const recording = () => {
  const calls: { id: string; source: string; appearance: string; settle: (result: DiagramResult) => void }[] = []
  const renderer: DiagramRenderer = {
    render: (id, source, theme) =>
      new Promise((resolve) => {
        calls.push({ id, source, appearance: theme.appearance, settle: resolve })
      }),
    parse: () => Promise.resolve(undefined),
    registered: () => Promise.resolve([]),
  }
  return { calls, renderer }
}

const svgOf = (id: string, box = "0 0 400 300") => `<svg id="${id}" width="100%" viewBox="${box}"><style>#${id} .node{fill:red}</style><g class="node"><rect/></g></svg>`

describe("the drawing read out of Mermaid's SVG", () => {
  test("the content and the viewBox; width and height when there is no viewBox; nothing for no svg or no size", () => {
    expect(drawingOf(svgOf("x"))).toEqual({ inner: '<style>#x .node{fill:red}</style><g class="node"><rect/></g>', box: { x: 0, y: 0, w: 400, h: 300 } })
    expect(drawingOf('<svg viewBox="-8, 4 120,60"><g/></svg>')!.box).toEqual({ x: -8, y: 4, w: 120, h: 60 })
    expect(drawingOf('<svg width="640" height="400px"><g/></svg>')!.box).toEqual({ x: 0, y: 0, w: 640, h: 400 })
    /* No usable box: the content stands, for a screen to measure. */
    expect(drawingOf('<svg width="100%" height="100%"><g/></svg>')).toEqual({ inner: "<g/>" })
    expect(drawingOf('<svg viewBox="0 0 0 10"><g/></svg>')).toEqual({ inner: "<g/>" })
    expect(drawingOf("<g/>")).toBeUndefined()
    expect(drawingOf("<svg>")).toBeUndefined()
    expect(drawingOf("<svg></svg>")).toBeUndefined()
  })

  test("the render token is swapped for the shape's selector-safe real id", () => {
    const digest = mermaidDigest("pie\n")
    const token = renderTokenOf(digest)
    expect(token).toBe(`tend-mmd_src_${digest.slice(0, 8)}`)
    expect(mountIdOf("preview-s-1")).toBe("tend-mmd-preview-s-1")
    expect(mountIdOf("flow.v2")).toBe("tend-mmd-flow_u2e_v2")
    const inner = `<style>#${token} .node{fill:red}</style><marker id="${token}_pointEnd"/><path marker-end="url(#${token}_pointEnd)"/>`
    expect(mountDiagram(inner, digest, "flow")).toBe(
      '<style>#tend-mmd-flow .node{fill:red}</style><marker id="tend-mmd-flow_pointEnd"/><path marker-end="url(#tend-mmd-flow_pointEnd)"/>',
    )
  })

  test("no shape id mounts under another source's render token: Mermaid selects its drawing by id across the document", () => {
    const digest = mermaidDigest("sequenceDiagram\n  A->>B: hi\n")
    const token = renderTokenOf(digest)
    /* A shape named after the token's tail, and every other spelling of
       it a shape id could take: none wears the token on the sheet. */
    for (const shapeId of [`src-${digest.slice(0, 8)}`, `src_${digest.slice(0, 8)}`, token, token.slice("tend-mmd-".length), `preview-src-${digest.slice(0, 8)}`, `_src_${digest.slice(0, 8)}`]) {
      expect(mountIdOf(shapeId)).not.toBe(token)
      expect(mountIdOf(shapeId).startsWith("tend-mmd-")).toBe(true)
    }
    expect(token.startsWith("tend-mmd-")).toBe(false)
  })

  test("distinct admitted shape ids keep distinct CSS and defs ids, including ids prefixed preview-", () => {
    const digest = mermaidDigest("venn\n")
    const token = renderTokenOf(digest)
    const inner = `<style>#${token} circle{stroke:#000}</style><marker id="${token}_end"/><path marker-end="url(#${token}_end)"/>`
    for (const [first, second] of [["a.b", "a_b"], ["preview-a", "a"], ["_u2e_", "."]]) {
      expect(mountIdOf(first)).not.toBe(mountIdOf(second))
      expect(mountDiagram(inner, digest, first)).not.toBe(mountDiagram(inner, digest, second))
    }
  })
})

describe("the diagram cache", () => {
  test("one draw per source and appearance, shared in flight, then held", async () => {
    const it = recording()
    const cache = new DiagramCache(it.renderer)
    const source = "sequenceDiagram\n  A->>B: hi\n"
    const digest = mermaidDigest(source)
    expect(cache.peek(digest, light)).toBeUndefined()
    const first = cache.draw(source, light)
    const again = cache.draw(source, light)
    expect(it.calls).toHaveLength(1)
    expect(it.calls[0]!.id).toBe(renderTokenOf(digest))
    expect(it.calls[0]!.appearance).toBe("light")
    expect(cache.peek(digest, light)).toEqual({ state: "drawing" })
    it.calls[0]!.settle({ svg: svgOf(renderTokenOf(digest)) })
    const drawn = await first
    expect(drawn.state).toBe("drawn")
    expect(await again).toBe(drawn)
    expect(cache.peek(digest, light)).toBe(drawn)
    expect(await cache.draw(source, light)).toBe(drawn)
    expect(it.calls).toHaveLength(1)
    /* The other appearance is its own draw. */
    void cache.draw(source, dark)
    expect(it.calls).toHaveLength(2)
    expect(it.calls[1]!.appearance).toBe("dark")
  })

  test("a drawing with no box takes the box a screen measured, once", async () => {
    const it = recording()
    const cache = new DiagramCache(it.renderer)
    const draw = cache.draw("info", light)
    it.calls[0]!.settle({ svg: "<svg><text>v12</text></svg>" })
    expect(await draw).toEqual({ state: "drawn", inner: "<text>v12</text>" })
    cache.measured(mermaidDigest("info"), light, { x: 0, y: 0, w: 60, h: 20 })
    expect(cache.peek(mermaidDigest("info"), light)).toEqual({ state: "drawn", inner: "<text>v12</text>", box: { x: 0, y: 0, w: 60, h: 20 } })
    /* A box that came with the drawing is never overwritten. */
    cache.measured(mermaidDigest("info"), light, { x: 1, y: 1, w: 1, h: 1 })
    expect(cache.peek(mermaidDigest("info"), light)).toMatchObject({ box: { w: 60, h: 20 } })
  })

  test("a broken source, a load failure and an SVG with no drawing are each their own entry; forgetting draws again", async () => {
    const it = recording()
    const cache = new DiagramCache(it.renderer)
    const broken = cache.draw("pie\n  oops", light)
    it.calls[0]!.settle({ error: { line: 2, message: "Expecting a slice" } })
    expect(await broken).toEqual({ state: "broken", error: { line: 2, message: "Expecting a slice" } })
    const failed = cache.draw("gantt\n", light)
    it.calls[1]!.settle({ failed: true })
    expect(await failed).toEqual({ state: "unavailable" })
    const empty = cache.draw("info", light)
    it.calls[2]!.settle({ svg: "<svg></svg>" })
    expect((await empty).state).toBe("broken")
    cache.forget(mermaidDigest("gantt\n"), light)
    expect(cache.peek(mermaidDigest("gantt\n"), light)).toBeUndefined()
    void cache.draw("gantt\n", light)
    expect(it.calls).toHaveLength(4)
  })

  test("a renderer that throws reads as unavailable, and a draw forgotten mid-flight is dropped when it lands", async () => {
    const throwing: DiagramRenderer = {
      render: () => Promise.reject(new Error("boom")),
      parse: () => Promise.resolve(undefined),
      registered: () => Promise.resolve([]),
    }
    expect(await new DiagramCache(throwing).draw("pie\n", light)).toEqual({ state: "unavailable" })
    const it = recording()
    const cache = new DiagramCache(it.renderer)
    const drawing = cache.draw("pie\n", light)
    cache.forget(mermaidDigest("pie\n"), light)
    it.calls[0]!.settle({ svg: svgOf("x") })
    await drawing
    expect(cache.peek(mermaidDigest("pie\n"), light)).toBeUndefined()
  })

  test("sixty-four drawings are kept and the least recently seen goes first", async () => {
    const it = recording()
    const cache = new DiagramCache(it.renderer)
    expect(DIAGRAM_CACHE_SIZE).toBe(64)
    for (let index = 0; index < DIAGRAM_CACHE_SIZE; index += 1) {
      const draw = cache.draw(`pie\n  "${index}" : 1\n`, light)
      it.calls[index]!.settle({ svg: svgOf("x") })
      await draw
    }
    expect(cache.size).toBe(DIAGRAM_CACHE_SIZE)
    /* Touching the first keeps it; the second is now the oldest. */
    expect(cache.peek(mermaidDigest('pie\n  "0" : 1\n'), light)?.state).toBe("drawn")
    const extra = cache.draw("pie\n  extra : 1\n", light)
    it.calls[DIAGRAM_CACHE_SIZE]!.settle({ svg: svgOf("x") })
    await extra
    expect(cache.size).toBe(DIAGRAM_CACHE_SIZE)
    expect(cache.peek(mermaidDigest('pie\n  "0" : 1\n'), light)?.state).toBe("drawn")
    expect(cache.peek(mermaidDigest('pie\n  "1" : 1\n'), light)).toBeUndefined()
  })
})
