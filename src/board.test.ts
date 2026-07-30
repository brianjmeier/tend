import { expect, test } from "bun:test"
import { Effect } from "effect"

import { decodeArtifactDocument } from "./artifact"
import type { ArtifactJsonValue } from "./artifact"
import {
  BoardValidationError,
  boardComponentTypes,
  compileBoardDocument,
  maximumAuthoredBoardComponents,
  maximumCanvasElements,
} from "./board"

const problemsOf = (components: readonly unknown[]): readonly string[] => {
  try {
    compileBoardDocument(components as never)
  } catch (error) {
    if (error instanceof BoardValidationError) return error.problems
    throw error
  }
  throw new Error("expected the board to be rejected")
}

const canvas = (...elements: readonly ArtifactJsonValue[]) => ({
  type: "canvas" as const,
  properties: { elements },
})

test("a valid board compiles to a root stack with position ids", () => {
  const document = compileBoardDocument([
    canvas({ kind: "text", x: 20, y: 30, text: "picking up the queue" }),
    {
      type: "row",
      children: [
        { type: "text-input", properties: { label: "Focus", binding: "focus" } },
        { type: "button", properties: { label: "Ship", actionId: "ship" } },
      ],
    },
  ])

  expect(document.components.map((component) => component.id)).toEqual([
    "root",
    "c0",
    "c1-0",
    "c1-1",
    "c1",
  ])
})

/* The vocabulary is the whole teardown: what a perceiver reads is drawn on a
   canvas, and only the controls code reads back stay typed. A regrown semantic
   component is the failure this test exists to catch. */
test("the compiled vocabulary is the canvas, the containers, and the controls", () => {
  expect([...boardComponentTypes]).toEqual([
    "canvas",
    "stack",
    "row",
    "text-input",
    "select",
    "checkbox",
    "button",
  ])
})

/* The real-world failure this validation exists for: an agent asked to put a
   question and a text input on its board guessed `bind` for `binding` and wrote
   a button with no `actionId`. Both were stored verbatim and the board rendered
   a silent dashed box. The compiler now names each problem and its fix. */
test("the near-miss board a real agent wrote comes back as a correctable error", () => {
  const problems = problemsOf([
    canvas({ kind: "text", x: 10, y: 10, text: "what should I focus on?" }),
    { type: "text-input", properties: { label: "Focus", bind: "focus" } },
    { type: "button", properties: { label: "Go" } },
  ])

  expect(problems).toEqual([
    "text-input at components[1]: missing required property `binding` (did you mean `binding`? got `bind`).",
    "button at components[2]: missing required property `actionId` (an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*)).",
  ])
})

test("an unknown property is reported with its nearest real name", () => {
  expect(
    problemsOf([
      { type: "canvas", properties: { element: [], actionId: "hand-back" } },
    ]),
  ).toEqual([
    "canvas at components[0]: missing required property `elements` (did you mean `elements`? got `element`).",
  ])
  expect(
    problemsOf([
      { type: "button", properties: { label: "Go", actionId: "go", urgency: "high" } },
    ]),
  ).toEqual([
    "button at components[0]: unknown property `urgency` — `button` takes `label`, `actionId`.",
  ])
})

test("a property with the right name and the wrong shape is reported", () => {
  expect(
    problemsOf([canvas({ kind: "scribble", points: [[1, 1], [2, 2]] })]),
  ).toEqual([
    `canvas at components[0]: property \`elements\` must be at most ${maximumCanvasElements} elements of {kind: stroke|text|rect|ellipse|arrow, integer geometry, color?, author?: user|agent}.`,
  ])
  expect(
    problemsOf([{ type: "button", properties: { label: "Go", actionId: "-nope" } }]),
  ).toEqual([
    "button at components[0]: property `actionId` must be an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*).",
  ])
})

/* The element grammar is the board's whole content model now, so the compiler
   holds it to the same bounds the marks rail does — geometry inside the
   coordinate space, and nothing the renderer would have to guess at. */
test("a canvas admits the five element kinds and refuses geometry outside the space", () => {
  const document = compileBoardDocument([
    {
      type: "canvas",
      properties: {
        actionId: "canvas.hand-back",
        label: "sketching together",
        width: 800,
        height: 600,
        elements: [
          { kind: "stroke", points: [[4, 4], [40, 60]], width: 3, color: "#b3372f" },
          { kind: "text", x: 12, y: 20, text: "ship 141", size: 18, mono: true },
          { kind: "rect", x: 60, y: 90, w: 180, h: 90 },
          { kind: "ellipse", x: 10, y: 10, w: 40, h: 40, author: "user" },
          { kind: "arrow", x1: 0, y1: 0, x2: 90, y2: 90 },
        ],
      },
    },
  ])
  expect(document.components[1]?.type).toBe("canvas")

  // Off the coordinate space, and an unknown key on a known kind: both are the
  // author's mistake while it is still fixable.
  expect(problemsOf([canvas({ kind: "rect", x: -1, y: 0, w: 10, h: 10 })])).toHaveLength(1)
  expect(
    problemsOf([canvas({ kind: "text", x: 0, y: 0, text: "hi", tint: "green" })]),
  ).toHaveLength(1)
})

test("only the container types take children", () => {
  expect(
    problemsOf([
      {
        type: "canvas",
        properties: { elements: [] },
        children: [canvas()],
      },
    ]),
  ).toEqual([
    "canvas at components[0]: `canvas` takes no children — only stack, row nest children.",
  ])
  // A container keeps nesting freely: layout is composition.
  expect(
    compileBoardDocument([
      {
        type: "row",
        children: [
          { type: "checkbox", properties: { label: "left", binding: "l", weight: 2 } },
          { type: "checkbox", properties: { label: "right", binding: "r" } },
        ],
      },
    ]).components.length,
  ).toBe(4)
})

/* A `select` starts unselected, so the only way an author gets a preselected
   option is to say so. `value` is that word, and an option the list does not
   offer is a mistake the author can still fix. */
test("a select preselects with `value`, and only with an option it offers", () => {
  const document = compileBoardDocument([
    {
      type: "select",
      properties: {
        label: "changelog",
        binding: "changelog",
        options: ["draft", "full"],
        value: "full",
      },
    },
  ])
  expect(document.components[1]?.properties?.value).toBe("full")

  expect(
    problemsOf([
      {
        type: "select",
        properties: {
          label: "changelog",
          binding: "changelog",
          options: ["draft", "full"],
          value: "none",
        },
      },
    ]),
  ).toEqual([
    "select at components[0]: `value` preselects an option, so it must be one of `options`.",
  ])
})

/* An unselected select shows an empty option meaning "no answer yet", so an
   author's own empty option would be indistinguishable from it — picking the
   blank would submit the author's option and nobody could tell. An empty label
   names nothing anyway, so it is refused where it is still fixable. */
test("a select cannot offer an option with no name", () => {
  expect(
    problemsOf([
      {
        type: "select",
        properties: {
          label: "changelog",
          binding: "changelog",
          options: ["", "full"],
        },
      },
    ]),
  ).toEqual([
    "select at components[0]: property `options` must be a non-empty list of non-empty strings.",
  ])
})

test("a workflow-named component type is still refused, with the vocabulary", () => {
  const problems = problemsOf([{ type: "pull-request", properties: {} }])
  expect(problems[0]).toContain("components[0]: unknown component type `pull-request`")
  expect(problems[0]).toContain("canvas")
  expect(boardComponentTypes.has("pull-request")).toBe(false)
})

/* The retired vocabulary is refused the same way a workflow name always was —
   an old board handed back to the compiler is a rejection an author can read,
   not a document that quietly compiles into a box nothing draws. */
test("a retired semantic component is refused like any other unknown type", () => {
  for (const retired of ["note", "plan", "ask", "sketch", "session-ref", "table"]) {
    expect(boardComponentTypes.has(retired)).toBe(false)
    expect(problemsOf([{ type: retired, properties: {} }])[0]).toContain(
      `unknown component type \`${retired}\``,
    )
  }
})

test("an oversized list is still refused by the component budget", () => {
  expect(() =>
    compileBoardDocument(
      Array.from({ length: 5 }, () => ({
        type: "checkbox" as const,
        properties: { label: "x", binding: "x" },
      })),
      4,
    ),
  ).toThrow("at most 4 components")
})

/* The compiler is sugar over the artifact document, so its budget is only
   honest if what it accepts is what the decoder accepts. Both sides were tested
   and neither was wrong alone — the compiler's tests compiled, the artifact
   tests decoded, and nobody composed them, so a board of exactly the advertised
   maximum compiled happily and was then refused by `decodeArtifactDocument`
   with `context board is invalid` and no reason. This test lives across that
   seam on purpose, and reads the number from the compiler rather than restating
   it: whatever we advertise has to survive the whole path. */
test("a board at the advertised maximum compiles and decodes", async () => {
  const listOf = (count: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      type: "checkbox" as const,
      properties: { label: `component ${index}`, binding: `b${index}` },
    }))

  const document = compileBoardDocument(listOf(maximumAuthoredBoardComponents))
  // The root stack the compiler wraps the list in is the overhead the authored
  // budget has to leave room for.
  expect(document.components).toHaveLength(maximumAuthoredBoardComponents + 1)

  const decoded = await Effect.runPromise(
    Effect.either(decodeArtifactDocument(document)),
  )
  expect(decoded._tag).toBe("Right")

  // And the refusal quotes the number an author actually gets.
  expect(() =>
    compileBoardDocument(listOf(maximumAuthoredBoardComponents + 1)),
  ).toThrow(`at most ${maximumAuthoredBoardComponents} components`)
})
