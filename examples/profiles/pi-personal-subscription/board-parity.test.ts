import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { decodeArtifactDocument } from "../../../src/artifact"
import {
  BoardValidationError as CoreBoardValidationError,
  boardComponentTypes,
  compileBoardDocument as compileWithCore,
} from "../../../src/board"
import {
  BoardValidationError as ProfileBoardValidationError,
  compileBoardDocument as compileWithProfile,
} from "./pi-extension"

/* The pi profile cannot import the tend package — profiles are self-contained
   files copied into ~/.config — so it carries a structural copy of the board
   compiler. This suite is the parity ratchet: the same input must compile to
   the same document, and the same mistake must produce the same problems, in
   both copies. If one side gains a type, a property, an alias, or an error,
   this fails until the other side matches. */

type Component = {
  readonly type: string
  readonly properties?: Record<string, unknown>
  readonly children?: readonly Component[]
}

// One minimal valid instance of every type in the vocabulary. `covered` is
// checked against the exported vocabulary set so a new type cannot be added
// without extending this battery.
const minimalValid: Readonly<Record<string, Component>> = {
  note: { type: "note", properties: { text: "trying the board" } },
  plan: {
    type: "plan",
    properties: { items: [{ text: "one", state: "open" }] },
  },
  pin: { type: "pin", properties: { text: "receipt" } },
  sketch: { type: "sketch", properties: { idiom: "ring" } },
  ask: {
    type: "ask",
    properties: {
      question: "merge?",
      actions: [{ id: "merge", label: "Merge" }],
    },
  },
  "session-ref": {
    type: "session-ref",
    properties: { sessionId: "medic-141" },
  },
  "context-ref": {
    type: "context-ref",
    properties: { contextId: "workers" },
  },
  group: {
    type: "group",
    properties: { title: "Fleet" },
    children: [{ type: "note", properties: { text: "inside" } }],
  },
  stack: {
    type: "stack",
    children: [{ type: "note", properties: { text: "stacked" } }],
  },
  row: {
    type: "row",
    children: [
      { type: "note", properties: { text: "left", } },
      { type: "note", properties: { text: "right", weight: 2 } },
    ],
  },
  heading: { type: "heading", properties: { text: "Plan", level: 2 } },
  prose: { type: "prose", properties: { text: "words" } },
  markdown: { type: "markdown", properties: { text: "**words**" } },
  callout: {
    type: "callout",
    properties: { title: "Check the migration", tone: "warning" },
  },
  code: { type: "code", properties: { code: "const x = 1", language: "ts" } },
  table: {
    type: "table",
    properties: { columns: ["Step"], rows: [["Implement"]] },
  },
  list: { type: "list", properties: { items: ["a", "b"] } },
  metric: { type: "metric", properties: { label: "Sessions", value: 4 } },
  chart: {
    type: "chart",
    properties: { items: [{ label: "done", value: 3 }] },
  },
  diagram: {
    type: "diagram",
    properties: { nodes: ["daemon", "shell"] },
  },
  image: {
    type: "image",
    properties: { source: "data:image/png;base64,AAAA", alt: "a sketch" },
  },
  divider: { type: "divider" },
  "text-input": {
    type: "text-input",
    properties: { label: "Focus", binding: "focus" },
  },
  select: {
    type: "select",
    properties: { label: "Priority", binding: "priority", options: ["low"] },
  },
  checkbox: {
    type: "checkbox",
    properties: { label: "Approved", binding: "approved" },
  },
  button: {
    type: "button",
    properties: { label: "Go", actionId: "go" },
  },
}

const problemsOf = (compile: () => unknown): readonly string[] => {
  try {
    compile()
  } catch (error) {
    if (
      error instanceof CoreBoardValidationError ||
      error instanceof ProfileBoardValidationError
    ) {
      return error.problems
    }
    throw error
  }
  throw new Error("expected the board to be rejected")
}

/* `problemsOf` above can only compare boards refused through
   `BoardValidationError`; anything else it rethrows. The size cap is refused
   with a plain `Error`, so that whole axis was structurally unreachable from the
   battery — a case added there would have been rethrown rather than compared,
   which is how an off-by-one in one copy's boundary survived a ratchet built to
   catch exactly this. `rejectionOf` compares the channel as well as the content,
   so a copy that swaps one refusal for the other fails here too. */
type Rejection =
  | { readonly kind: "problems"; readonly problems: readonly string[] }
  | { readonly kind: "error"; readonly message: string }

const rejectionOf = (compile: () => unknown): Rejection => {
  try {
    compile()
  } catch (error) {
    if (
      error instanceof CoreBoardValidationError ||
      error instanceof ProfileBoardValidationError
    ) {
      return { kind: "problems", problems: error.problems }
    }
    if (error instanceof Error) return { kind: "error", message: error.message }
    throw error
  }
  throw new Error("expected the board to be rejected")
}

/* Both copies bound the *authored* components; the root stack they wrap the list
   in is not one of them. So a list of exactly this many compiles and one more is
   refused, and the cap cannot be read off either copy without agreeing with the
   other. Moving it in one copy fails both tests below.

   511, not 512, and the difference is the whole point: the compiled document
   carries the root stack too, and `decodeArtifactDocument` counts it against a
   maximum of 512. The core copy derives this (`maximumArtifactComponents - 1`);
   the profile cannot import from `src/`, which is why the copy exists at all,
   so it carries a literal — and this file is the only thing holding the two
   numbers together. */
const MAX_AUTHORED_COMPONENTS = 511

test("the battery covers every type in the vocabulary", () => {
  expect(Object.keys(minimalValid).sort()).toEqual(
    [...boardComponentTypes].sort(),
  )
})

test("every valid component compiles identically in both copies", () => {
  for (const [type, component] of Object.entries(minimalValid)) {
    const viaCore = compileWithCore([component] as never)
    const viaProfile = compileWithProfile([component] as never)
    expect({ type, document: viaProfile }).toEqual({ type, document: viaCore })
  }
})

test("the whole battery compiles identically as one board", () => {
  const components = Object.values(minimalValid) as never[]
  expect(compileWithProfile(components)).toEqual(compileWithCore(components))
})

/* `minimalValid` holds one instance per type, so the optional properties that
   carry meaning ride here instead. A `select` starts unselected in both copies;
   `value` is the only way an author preselects, and it has to survive
   compilation identically or the door and the board disagree. */
test("a select's preselected `value` compiles identically in both copies", () => {
  const components = [
    {
      type: "select",
      properties: {
        label: "Priority",
        binding: "priority",
        options: ["low", "high"],
        value: "high",
      },
    },
  ] as never[]

  const viaCore = compileWithCore(components)
  expect(compileWithProfile(components)).toEqual(viaCore)
  expect(viaCore.components[1]?.properties?.value).toBe("high")
})

describe("both copies reject the same boards with the same problems", () => {
  const invalid: Readonly<Record<string, readonly Component[]>> = {
    // The exact board a live agent authored on 2026-07-25: near-miss property
    // names and inputs nested under the ask. This failing identically in both
    // copies is the whole point of the ratchet.
    "the real-world near-miss board": [
      { type: "note", properties: { text: "trying the board" } },
      {
        type: "plan",
        properties: {
          title: "Plan",
          items: [
            { text: "Board note added", state: "done" },
            { text: "Choose focus area", state: "open" },
          ],
        },
      },
      {
        type: "ask",
        properties: { prompt: "what should I focus on?" },
        children: [
          { type: "text-input", properties: { label: "Focus", bind: "focus" } },
          { type: "button", properties: { label: "Go" } },
        ],
      },
    ],
    "an unknown component type": [{ type: "pull-request" }],
    "an aliased property": [{ type: "note", properties: { body: "x" } }],
    "a plan item in an unknown state": [
      {
        type: "plan",
        properties: { items: [{ text: "x", state: "started" }] },
      },
    ],
    "children on a leaf": [
      {
        type: "pin",
        properties: { text: "receipt" },
        children: [{ type: "note", properties: { text: "inner" } }],
      },
    ],
    "a select preselecting an option it does not offer": [
      {
        type: "select",
        properties: {
          label: "Priority",
          binding: "priority",
          options: ["low"],
          value: "high",
        },
      },
    ],
    "a select offering an option with no name": [
      {
        type: "select",
        properties: {
          label: "Priority",
          binding: "priority",
          options: ["", "high"],
        },
      },
    ],
    "a poisoned binding": [
      {
        type: "text-input",
        properties: { label: "x", binding: "__proto__" },
      },
    ],
  }

  for (const [name, components] of Object.entries(invalid)) {
    test(name, () => {
      const viaCore = problemsOf(() => compileWithCore(components as never))
      const viaProfile = problemsOf(() =>
        compileWithProfile(components as never),
      )
      expect(viaProfile).toEqual(viaCore)
      expect(viaCore.length).toBeGreaterThan(0)
    })
  }
})

describe("both copies bound a list at the same size", () => {
  const listOf = (count: number): readonly Component[] =>
    Array.from({ length: count }, (_unused, index) => ({
      type: "note",
      properties: { text: `component ${index}` },
    }))

  test(`a list of exactly ${MAX_AUTHORED_COMPONENTS} compiles identically, and decodes`, async () => {
    const components = listOf(MAX_AUTHORED_COMPONENTS) as never[]
    const viaCore = compileWithCore(components)
    expect(compileWithProfile(components)).toEqual(viaCore)
    // The root stack is the one component neither copy counts against the cap.
    expect(viaCore.components).toHaveLength(MAX_AUTHORED_COMPONENTS + 1)
    // The profile's boards cross the wire and are decoded by the daemon, so a
    // full one has to survive the decoder as well as the compiler. That is the
    // seam the cap was wrong on, and this copy is the one that actually sends.
    const decoded = await Effect.runPromise(
      Effect.either(decodeArtifactDocument(compileWithProfile(components))),
    )
    expect(decoded._tag).toBe("Right")
  })

  test("one component past the cap is refused the same way by both", () => {
    const components = listOf(MAX_AUTHORED_COMPONENTS + 1) as never[]
    const viaCore = rejectionOf(() => compileWithCore(components))
    expect(rejectionOf(() => compileWithProfile(components))).toEqual(viaCore)
    // Named in full: the cap is the one refusal a board author reads without a
    // problems list to guide them, so both copies must say the same sentence.
    expect(viaCore).toEqual({
      kind: "error",
      message: `A Tend component list carries at most ${MAX_AUTHORED_COMPONENTS} components.`,
    })
  })
})
