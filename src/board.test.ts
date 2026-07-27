import { expect, test } from "bun:test"
import { Effect } from "effect"

import { decodeArtifactDocument } from "./artifact"
import {
  BoardValidationError,
  boardComponentTypes,
  boardDocumentHasAsk,
  compileBoardDocument,
  maximumAuthoredBoardComponents,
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

test("a valid board compiles to a root stack with position ids", () => {
  const document = compileBoardDocument([
    { type: "note", properties: { text: "picking up the queue", tint: "green" } },
    {
      type: "group",
      properties: { title: "PR #141" },
      children: [
        { type: "session-ref", properties: { sessionId: "medic-141" } },
        { type: "ask", properties: { question: "Ship it?", actions: [{ id: "ship", label: "Ship" }] } },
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
  expect(boardDocumentHasAsk(document)).toBe(true)
})

/* The real-world failure this validation exists for: an agent asked to put a
   note, a plan, and an ask-with-a-text-input on its board guessed `prompt` for
   `question`, `bind` for `binding`, a button with no `actionId`, and nested the
   inputs under the ask. All four were stored verbatim and the board rendered a
   silent dashed box. The compiler now names each problem and its fix. */
test("the near-miss board a real agent wrote comes back as a correctable error", () => {
  const problems = problemsOf([
    { type: "note", properties: { text: "picking up the queue" } },
    { type: "plan", properties: { items: [{ text: "triage", state: "open" }] } },
    {
      type: "ask",
      properties: { prompt: "what should I focus on?" },
      children: [
        { type: "text-input", properties: { label: "Focus", bind: "focus" } },
        { type: "button", properties: { label: "Go" } },
      ],
    },
  ])

  expect(problems).toEqual([
    "ask at components[2]: missing required property `question` (did you mean `question`? got `prompt`).",
    "ask at components[2]: an `ask` takes no children — it renders its `actions` only. Put the text-input/select/checkbox components beside the ask as siblings in the same list; their bound values ride along with the answer.",
    "text-input at components[2].children[0]: missing required property `binding` (did you mean `binding`? got `bind`).",
    "button at components[2].children[1]: missing required property `actionId` (an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*)).",
  ])
})

test("an unknown property is reported with its nearest real name", () => {
  expect(
    problemsOf([{ type: "note", properties: { text: "hi", tinted: "green" } }]),
  ).toEqual(["note at components[0]: unknown property `tinted` (did you mean `tint`?)."])
  expect(
    problemsOf([{ type: "note", properties: { text: "hi", urgency: "high" } }]),
  ).toEqual([
    "note at components[0]: unknown property `urgency` — `note` takes `text`, `size`, `tint`.",
  ])
})

test("a property with the right name and the wrong shape is reported", () => {
  expect(
    problemsOf([
      { type: "plan", properties: { items: [{ text: "ship", state: "todo" }] } },
    ]),
  ).toEqual([
    "plan at components[0]: property `items` must be 1–64 items of { text, state: open | done | crossed, why?, actionId? }.",
  ])
  expect(problemsOf([{ type: "sketch", properties: { idiom: "spiral" } }])).toEqual([
    "sketch at components[0]: property `idiom` must be one of boxes-arrows | ring | underline | margin-arrow.",
  ])
})

test("only the container types take children", () => {
  expect(
    problemsOf([
      {
        type: "note",
        properties: { text: "hi" },
        children: [{ type: "note", properties: { text: "nested" } }],
      },
    ]),
  ).toEqual([
    "note at components[0]: `note` takes no children — only stack, row, group, prose, markdown, callout nest children.",
  ])
  // A container keeps nesting freely: layout is composition.
  expect(
    compileBoardDocument([
      {
        type: "row",
        children: [
          { type: "note", properties: { text: "left", weight: 2 } },
          { type: "note", properties: { text: "right" } },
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
  expect(problems[0]).toContain("session-ref")
  expect(boardComponentTypes.has("pull-request")).toBe(false)
})

test("a user-checkable plan item declares its own action id", () => {
  const document = compileBoardDocument([
    {
      type: "plan",
      properties: {
        items: [
          { text: "wire the flag", state: "done" },
          { text: "ramp to 100%", state: "open", actionId: "ramp", why: "after the soak" },
        ],
      },
    },
  ])
  expect(document.components[1]?.type).toBe("plan")
  // A malformed action id on an item is a rejected board, not a dead tick.
  expect(
    problemsOf([
      {
        type: "plan",
        properties: { items: [{ text: "ramp", state: "open", actionId: "-nope" }] },
      },
    ]).length,
  ).toBe(1)
})

test("an oversized list is still refused by the component budget", () => {
  expect(() =>
    compileBoardDocument(
      Array.from({ length: 5 }, () => ({
        type: "note" as const,
        properties: { text: "x" },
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
      type: "note" as const,
      properties: { text: `component ${index}` },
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
