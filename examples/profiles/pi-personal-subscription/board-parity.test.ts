import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { decodeArtifactDocument } from "../../../src/artifact"
import {
  compileBoardDocument as compileWithCore,
  isCanvasElement as coreAdmitsElement,
  mergeCanvasMarks,
} from "../../../src/board"
import {
  BoardValidationError,
  activeBoardCanvas,
  buildCanvasBoardDocument,
  isCanvasElement as profileAdmitsElement,
} from "./pi-extension"

/* The pi profile cannot import the tend package — profiles are self-contained
   files copied into ~/.config — so it carries a structural copy of the canvas
   element grammar. This suite is the parity ratchet, shrunk to the grammar the
   component vocabulary left behind: every element in the battery must be
   admitted or refused IDENTICALLY by both copies, and the document the profile
   builds must be the same document the daemon compiles and decodes. If one
   side widens a bound — more points, longer text, a new kind — this fails
   until the other side matches. */

const longText = "x".repeat(300)
const tooLongText = "x".repeat(301)
const points = (count: number): number[][] =>
  Array.from({ length: count }, (_, index) => [index % 4000, (index * 2) % 4000])

// Battery entries probe every kind and every boundary in the grammar. The
// verdict comes from the CORE copy at runtime; the assertion is only that the
// PROFILE copy always agrees — boundaries move in lockstep or not at all.
const battery: readonly unknown[] = [
  // strokes
  { kind: "stroke", points: [[0, 0], [4000, 4000]] },
  { kind: "stroke", points: [[0, 0], [1, 1]], width: 1, color: "#1a1a1a", author: "user" },
  { kind: "stroke", points: points(512) },
  { kind: "stroke", points: points(513) },
  { kind: "stroke", points: [[0, 0]] },
  { kind: "stroke", points: [[0, 0], [1, 1]], width: 25 },
  { kind: "stroke", points: [[0, 0], [1, 1.5]] },
  { kind: "stroke", points: [[0, 0], [1, -1]] },
  { kind: "stroke", points: [[0, 0], [1, 4001]] },
  // text
  { kind: "text", x: 0, y: 0, text: "hello" },
  { kind: "text", x: 40, y: 30, text: longText, size: 10, color: "#b3372f" },
  { kind: "text", x: 40, y: 30, text: tooLongText },
  { kind: "text", x: 40, y: 30, text: "" },
  { kind: "text", x: 40, y: 30, text: "control\u0000char" },
  { kind: "text", x: 40, y: 30, text: "hi", size: 9 },
  { kind: "text", x: 40, y: 30, text: "hi", size: 73 },
  { kind: "text", x: 40, y: 30, text: "hi", size: 72, author: "agent" },
  { kind: "text", x: 40, y: 30, text: "FAIL payments/retry.test.ts", mono: true },
  { kind: "text", x: 40, y: 30, text: "hi", mono: "yes" },
  { kind: "stroke", points: [[0, 0], [1, 1]], mono: true },
  // rect / ellipse
  { kind: "rect", x: 0, y: 0, w: 1, h: 1 },
  { kind: "rect", x: 0, y: 0, w: 0, h: 1 },
  { kind: "ellipse", x: 10, y: 10, w: 4000, h: 4000, color: "#2f7d44" },
  { kind: "ellipse", x: 10, y: 10, w: 4001, h: 10 },
  // arrows
  { kind: "arrow", x1: 0, y1: 0, x2: 100, y2: 100 },
  { kind: "arrow", x1: 0, y1: 0, x2: 100.5, y2: 100 },
  // colors and authors
  { kind: "rect", x: 0, y: 0, w: 5, h: 5, color: "#abc" },
  { kind: "rect", x: 0, y: 0, w: 5, h: 5, color: "#aabbccdd" },
  { kind: "rect", x: 0, y: 0, w: 5, h: 5, color: "red" },
  { kind: "rect", x: 0, y: 0, w: 5, h: 5, author: "someone" },
  // closed key sets
  { kind: "rect", x: 0, y: 0, w: 5, h: 5, extra: true },
  { kind: "stroke", points: [[0, 0], [1, 1]], x: 3 },
  { kind: "scribble", points: [[0, 0], [1, 1]] },
  { kind: "text", x: 0, y: 0 },
  "not an element",
  42,
  null,
  [],
  {},
]

describe("canvas grammar parity", () => {
  test("every battery element is admitted or refused identically by both copies", () => {
    for (const element of battery) {
      expect({
        element,
        profile: profileAdmitsElement(element),
      }).toEqual({ element, profile: coreAdmitsElement(element) })
    }
  })

  test("the battery exercises both verdicts", () => {
    const verdicts = new Set(battery.map((element) => coreAdmitsElement(element)))
    expect(verdicts).toEqual(new Set([true, false]))
  })

  test("the element budget moves in lockstep", () => {
    const element = { kind: "rect", x: 0, y: 0, w: 5, h: 5 }
    const atLimit = Array.from({ length: 256 }, () => element)
    const overLimit = [...atLimit, element]
    expect(() => buildCanvasBoardDocument(atLimit)).not.toThrow()
    expect(() => buildCanvasBoardDocument(overLimit)).toThrow(BoardValidationError)
    expect(() => compileWithCore([
      { type: "canvas", properties: { elements: atLimit } },
    ])).not.toThrow()
    expect(() => compileWithCore([
      { type: "canvas", properties: { elements: overLimit } },
    ])).toThrow()
  })

  test("the profile's board document is the daemon's board document", () => {
    const elements = [
      { kind: "text", x: 40, y: 28, text: "your move", size: 20, author: "agent" },
      { kind: "rect", x: 60, y: 90, w: 180, h: 90 },
      { kind: "stroke", points: [[10, 10], [50, 60], [90, 10]], color: "#b3372f", author: "user" },
    ]
    const options = { label: "sketching together", width: 800, height: 500 }
    const built = buildCanvasBoardDocument(elements, options)
    // The daemon's decoder accepts it as-is…
    const decoded = Effect.runSync(decodeArtifactDocument(built))
    expect(decoded.rootComponentId).toBe("root")
    // …and compiling the equivalent single-canvas list through the daemon's
    // own compiler yields the same document, id for id, property for property,
    // once the profile's fixed hand-back action is included.
    const canvasProperties = built.components.find(
      (component) => component.type === "canvas",
    )?.properties
    expect(canvasProperties).toBeDefined()
    const compiled = compileWithCore([
      { type: "canvas", properties: canvasProperties as never },
    ])
    const compiledCanvas = compiled.components.find(
      (component) => component.type === "canvas",
    )
    expect(compiledCanvas?.properties).toEqual(canvasProperties as never)
  })

  test("what the profile builds, the daemon's marks rail can merge into", () => {
    const built = buildCanvasBoardDocument(
      [{ kind: "rect", x: 60, y: 90, w: 180, h: 90 }],
      {},
    )
    const canvasId = built.components.find(
      (component) => component.type === "canvas",
    )!.id
    const merged = mergeCanvasMarks({
      document: Effect.runSync(decodeArtifactDocument(built)),
      componentId: canvasId,
      actionId: "canvas.hand-back",
      add: [{ kind: "stroke", points: [[1, 1], [2, 2]] }],
      removeIndexes: [0],
    })
    expect(merged.ok).toBe(true)
    if (merged.ok) {
      expect(merged.added).toBe(1)
      expect(merged.removed).toBe(1)
    }
  })

  test("the profile reads back the state it wrote", () => {
    const built = buildCanvasBoardDocument(
      [{ kind: "text", x: 1, y: 2, text: "hello", author: "agent" }],
      { label: "a caption", width: 640, height: 400 },
    )
    const state = activeBoardCanvas([
      {
        artifactId: "board",
        lifecycle: "active",
        revision: 7,
        document: built,
      },
    ])
    expect(state).toEqual({
      revision: 7,
      elements: [{ kind: "text", x: 1, y: 2, text: "hello", author: "agent" }],
      label: "a caption",
      width: 640,
      height: 400,
    })
  })
})
