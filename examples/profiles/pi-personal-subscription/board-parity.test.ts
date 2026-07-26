import { describe, expect, test } from "bun:test"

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
