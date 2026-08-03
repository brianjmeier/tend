import "./test-dom"

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import {
  ArtifactRenderer,
  type CanvasInkTheme,
  canvasMarkVoice,
  resolveCanvasInk,
} from "./ArtifactPanel"
import {
  TendMutationError,
  type TendArtifactComponent,
  type TendArtifactDocument,
} from "./client"

afterEach(cleanup)

// A board rooted in a stack; the first argument is the root's child order.
const board = (
  rootChildren: readonly string[],
  components: readonly TendArtifactComponent[],
): TendArtifactDocument => ({
  version: 1,
  rootComponentId: "root",
  components: [{ id: "root", type: "stack", children: rootChildren }, ...components],
  data: {},
})

/* The renderer's own budget, and what it leaves an author after the root stack
   takes its place. Restated here because the board compiler that used to hand
   both numbers over went with the daemon; the renderer-side fact these guard is
   still the renderer's. */
const maximumRenderedComponents = 512
const maximumAuthoredComponents = maximumRenderedComponents - 1

test("a cyclic or unknown component fails locally without exposing properties", () => {
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      {
        id: "root",
        type: "stack",
        children: ["root", "future"],
      },
      {
        id: "future",
        type: "future-widget",
        properties: { secret: "must stay hidden" },
      },
    ],
    data: {},
  }

  const view = render(<ArtifactRenderer document={document} />)

  expect(
    view.getAllByText("This component could not be rendered.").length,
  ).toBeGreaterThan(0)
  expect(view.getByText("Unsupported component: future-widget")).toBeTruthy()
  expect(view.queryByText("must stay hidden")).toBeNull()
})

/* The retired component vocabulary leaves stored boards behind. They must
   degrade the way any unknown type does — a fallback box naming the type, never
   a blank surface and never the author's own words — because the next thing the
   agent draws replaces the document wholesale. */
test("a board stored in the retired vocabulary degrades to fallback boxes naming each type", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["note", "plan"],
        [
          { id: "note", type: "note", properties: { text: "ship it — one worry" } },
          {
            id: "plan",
            type: "plan",
            properties: { items: [{ text: "wire the flag", state: "done" }] },
          },
        ],
      )}
    />,
  )

  expect(view.getByText("Unsupported component: note")).toBeTruthy()
  expect(view.getByText("Unsupported component: plan")).toBeTruthy()
  expect(
    view.container.querySelectorAll(".artifact-component-fallback").length,
  ).toBe(2)
  // A fallback never echoes what the author wrote.
  expect(view.queryByText(/ship it/)).toBeNull()
  expect(view.queryByText(/wire the flag/)).toBeNull()
})

test("a shared-child DAG cannot expand beyond the trusted render budget", () => {
  const branchIds = Array.from({ length: 510 }, (_, index) => `branch-${index}`)
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: branchIds },
      {
        id: "shared",
        type: "checkbox",
        properties: { label: "Shared detail", binding: "shared" },
      },
      ...branchIds.map((id) => ({
        id,
        type: "stack",
        children: ["shared"],
      })),
    ],
    data: {},
  }

  const view = render(<ArtifactRenderer document={document} />)

  expect(
    view.getAllByText("This component could not be rendered.").length,
  ).toBeGreaterThan(0)
  expect(view.getAllByText("Shared detail").length).toBeLessThanOrEqual(510)
})

test("repeated back-edges consume the trusted render budget", () => {
  const repeatedBranch = Array.from({ length: 64 }, () => "branch")
  const repeatedRoot = Array.from({ length: 64 }, () => "root")
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: repeatedBranch },
      { id: "branch", type: "stack", children: repeatedRoot },
    ],
    data: {},
  }

  const view = render(<ArtifactRenderer document={document} />)
  const fallbacks = view.container.querySelectorAll(
    ".artifact-component-fallback",
  )

  expect(fallbacks.length).toBeGreaterThan(0)
  expect(fallbacks.length).toBeLessThanOrEqual(512)
})

test("fixed form controls keep state local until one explicit typed dispatch", async () => {
  const interactions: unknown[] = []
  let finishInteraction!: () => void
  const pendingInteraction = new Promise<void>((resolve) => {
    finishInteraction = resolve
  })
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      {
        id: "root",
        type: "stack",
        children: ["summary", "priority", "approved", "apply"],
      },
      {
        id: "summary",
        type: "text-input",
        properties: { label: "Summary", binding: "summary" },
      },
      {
        id: "priority",
        type: "select",
        properties: {
          label: "Priority",
          binding: "priority",
          options: ["low", "high"],
        },
      },
      {
        id: "approved",
        type: "checkbox",
        properties: { label: "Approved", binding: "approved" },
      },
      {
        id: "apply",
        type: "button",
        properties: { label: "Apply plan", actionId: "apply-plan" },
      },
    ],
    data: {
      summary: "Draft",
      priority: "low",
      approved: false,
    },
  }

  const view = render(
    <ArtifactRenderer
      artifactId="plan"
      artifactRevision={3}
      document={document}
      onInteract={async (interaction) => {
        interactions.push(interaction)
        await pendingInteraction
      }}
    />,
  )

  fireEvent.input(view.getByRole("textbox", { name: "Summary" }), {
    target: { value: "Ready" },
  })
  fireEvent.change(view.getByRole("combobox", { name: "Priority" }), {
    target: { value: "high" },
  })
  fireEvent.click(view.getByRole("checkbox", { name: "Approved" }))
  expect(interactions).toEqual([])

  fireEvent.click(view.getByRole("button", { name: "Apply plan" }))

  await waitFor(() => expect(interactions).toEqual([
    {
      artifactId: "plan",
      artifactRevision: 3,
      componentId: "apply",
      actionId: "apply-plan",
      data: {
        summary: "Ready",
        priority: "high",
        approved: true,
      },
    },
  ]))
  expect((view.getByRole("textbox", { name: "Summary" }) as HTMLInputElement).disabled).toBe(true)
  expect((view.getByRole("combobox", { name: "Priority" }) as HTMLSelectElement).disabled).toBe(true)
  expect((view.getByRole("checkbox", { name: "Approved" }) as HTMLInputElement).disabled).toBe(true)
  finishInteraction()
  await waitFor(() => expect((
    view.getByRole("button", { name: "Apply plan" }) as HTMLButtonElement
  ).disabled).toBe(false))
  // Success is silent: no "Sent." under the button — the effect is the receipt.
  expect(view.queryByRole("status")).toBeNull()
})

test("an exact stale-revision failure tells the user to reopen the artifact", async () => {
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "apply",
    components: [{
      id: "apply",
      type: "button",
      properties: { label: "Apply plan", actionId: "apply-plan" },
    }],
    data: {},
  }
  const view = render(
    <ArtifactRenderer
      artifactId="plan"
      artifactRevision={3}
      document={document}
      onInteract={async () => {
        throw new TendMutationError(
          "artifact-revision-conflict",
          "That artifact changed. Reopen it before sending the action.",
        )
      }}
    />,
  )

  fireEvent.click(view.getByRole("button", { name: "Apply plan" }))

  await waitFor(() => expect(view.getByRole("alert").textContent).toBe(
    "That artifact changed. Reopen it before sending the action.",
  ))
})

test("dispatchAction overrides the interaction path, routing only the action id", async () => {
  const actions: unknown[] = []
  const interactions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      // No artifactId/revision: a context board is not a session artifact.
      document={board(
        ["land"],
        [
          {
            id: "land",
            type: "button",
            properties: { label: "Land", actionId: "land" },
          },
        ],
      )}
      onInteract={async (interaction) => {
        interactions.push(interaction)
      }}
      dispatchAction={async (actionId, data) => {
        actions.push({ actionId, data })
      }}
    />,
  )

  fireEvent.click(view.getByRole("button", { name: "Land" }))

  await waitFor(() => expect(actions).toEqual([{ actionId: "land", data: {} }]))
  // Success is silent; the artifact interaction path is never touched when
  // dispatchAction is set.
  expect(view.queryByRole("status")).toBeNull()
  expect(interactions).toEqual([])
})

test("a button carries the bound inputs beside it, not an empty answer", async () => {
  const dispatched: unknown[] = []
  const view = render(
    <ArtifactRenderer
      document={board(
        ["reply", "hand-off"],
        [
          {
            id: "reply",
            type: "text-input",
            properties: { label: "what should it focus on?", binding: "focus" },
          },
          {
            id: "hand-off",
            type: "button",
            properties: { label: "Hand off", actionId: "hand-off" },
          },
        ],
      )}
      dispatchAction={async (actionId, data) => {
        dispatched.push({ actionId, data })
      }}
    />,
  )

  fireEvent.input(view.getByLabelText("what should it focus on?"), {
    target: { value: "the flaky suite" },
  })
  fireEvent.click(view.getByRole("button", { name: "Hand off" }))

  await waitFor(() =>
    expect(dispatched).toEqual([
      { actionId: "hand-off", data: { focus: "the flaky suite" } },
    ]),
  )
})

test("a button with no rail to answer on cannot be pressed", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["go"],
        [{ id: "go", type: "button", properties: { label: "Go", actionId: "go" } }],
      )}
    />,
  )

  expect(
    (view.getByRole("button", { name: "Go" }) as HTMLButtonElement).disabled,
  ).toBe(true)
})

/* A document at the advertised maximum has to decode *and* render, and this
   renderer's 512 budget counts the root stack. If the budget ever stops leaving
   room for the root, the last component an author wrote is replaced by "the rest
   of this board was skipped" and nothing else goes red. The producing half of
   this pair — a compiler that filled the same budget, covered by its own suite —
   went with the daemon, so what stands here is the half the renderer owns: hand
   the renderer its own maximum and watch nothing fall off the end. */
test("a document at the advertised maximum renders every component it carries", () => {
  const components = Array.from(
    { length: maximumAuthoredComponents },
    (_unused, index) => ({
      id: `component-${index}`,
      type: "checkbox" as const,
      properties: { label: `component ${index}`, binding: `binding-${index}` },
    }),
  )

  const view = render(
    <ArtifactRenderer
      document={board(
        components.map(({ id }) => id),
        components,
      )}
    />,
  )

  expect(view.container.querySelectorAll(".artifact-component-fallback")).toHaveLength(0)
  expect(view.getByText(`component ${maximumAuthoredComponents - 1}`)).toBeTruthy()
})

/* A `select` used to answer with its first option whether or not anyone had
   looked at it, so a door that asked "which PR?" reported the top of the list as
   the user's choice. It starts unselected instead — board and door alike — and
   an author who wants an answer already in the box says so with `value`. */
test("a bound select answers nothing until it is chosen", async () => {
  const dispatched: unknown[] = []
  const reported: unknown[] = []
  const view = render(
    <ArtifactRenderer
      document={board(
        ["priority", "apply"],
        [
          {
            id: "priority",
            type: "select",
            properties: {
              label: "Priority",
              binding: "priority",
              options: ["low", "high"],
            },
          },
          {
            id: "apply",
            type: "button",
            properties: { label: "Apply", actionId: "apply" },
          },
        ],
      )}
      dispatchAction={async (actionId, data) => {
        dispatched.push({ actionId, data })
      }}
      onDataChange={(data) => reported.push(data)}
    />,
  )

  const field = view.getByRole("combobox", { name: "Priority" }) as HTMLSelectElement
  expect(field.value).toBe("")
  expect(reported.at(-1)).toEqual({})

  fireEvent.click(view.getByRole("button", { name: "Apply" }))
  await waitFor(() => expect(dispatched).toEqual([{ actionId: "apply", data: {} }]))

  fireEvent.change(field, { target: { value: "high" } })
  expect(reported.at(-1)).toEqual({ priority: "high" })

  // And back to unanswered: the blank stays in the list, so a user who picked by
  // accident can take it back rather than being stuck with a choice.
  fireEvent.change(field, { target: { value: "" } })
  expect(reported.at(-1)).toEqual({})
})

/* The board compiler refuses an option with no name, but a session artifact
   reaches this renderer without passing through it. Two options carrying the
   same empty value would make the unselected blank and the author's own option
   indistinguishable — picking "no answer" would submit theirs. The renderer
   refuses the list instead of rendering something it cannot report honestly. */
test("a select offering an option with no name renders nothing to mistake it for", () => {
  const reported: unknown[] = []
  const view = render(
    <ArtifactRenderer
      document={board(
        ["priority"],
        [
          {
            id: "priority",
            type: "select",
            properties: {
              label: "Priority",
              binding: "priority",
              options: ["", "high"],
            },
          },
        ],
      )}
      onDataChange={(data) => reported.push(data)}
    />,
  )

  expect(view.container.querySelector("select")).toBeNull()
  expect(
    view.container.querySelector(".artifact-component-fallback")?.textContent,
  ).toContain("options")
  expect(reported.at(-1)).toEqual({})
})

test("a select the author preselected with `value` starts on it", () => {
  const reported: unknown[] = []
  const view = render(
    <ArtifactRenderer
      document={board(
        ["priority"],
        [
          {
            id: "priority",
            type: "select",
            properties: {
              label: "Priority",
              binding: "priority",
              options: ["low", "high"],
              value: "high",
            },
          },
        ],
      )}
      onDataChange={(data) => reported.push(data)}
    />,
  )

  expect(
    (view.getByRole("combobox", { name: "Priority" }) as HTMLSelectElement).value,
  ).toBe("high")
  expect(reported.at(-1)).toEqual({ priority: "high" })
})

test("layout is composition: nested row/stack render at any depth with no renderer zones", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["outer"],
        [
          { id: "outer", type: "row", children: ["left", "aside"] },
          { id: "left", type: "stack", children: ["inner"] },
          { id: "inner", type: "row", children: ["deep"] },
          {
            id: "deep",
            type: "checkbox",
            properties: { label: "deep control", binding: "deep" },
          },
          { id: "aside", type: "stack", children: ["side"] },
          {
            id: "side",
            type: "checkbox",
            properties: { label: "side control", binding: "side" },
          },
        ],
      )}
    />,
  )

  // A row inside a stack inside a row renders its content untouched.
  expect(view.getByText("deep control")).toBeDefined()
  expect(view.getByText("side control")).toBeDefined()
  // No renderer-imposed placement zones exist anywhere in the tree.
  expect(view.container.querySelector("[class*='artifact-area']")).toBeNull()
})

test("a row child's weight becomes its proportional flex-grow, and only inside rows", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["split", "column"],
        [
          { id: "split", type: "row", children: ["wide", "narrow"] },
          {
            id: "wide",
            type: "text-input",
            properties: { label: "wide", binding: "wide", weight: 3 },
          },
          {
            id: "narrow",
            type: "text-input",
            properties: { label: "narrow", binding: "narrow", weight: 1 },
          },
          { id: "column", type: "stack", children: ["stacked"] },
          {
            id: "stacked",
            type: "text-input",
            properties: { label: "stacked", binding: "stacked", weight: 5 },
          },
        ],
      )}
    />,
  )

  const row = view.container.querySelector(".artifact-row")
  expect(row).not.toBeNull()
  const [wide, narrow] = Array.from(row!.children) as HTMLElement[]
  expect(wide.style.flexGrow).toBe("3")
  expect(narrow.style.flexGrow).toBe("1")
  // Weight is a row knob, not a general layout property.
  const stack = view.container.querySelectorAll(".artifact-stack")
  const stackedChild = Array.from(stack).flatMap((candidate) =>
    Array.from(candidate.children),
  ).find((child) => child.textContent === "stacked") as HTMLElement | undefined
  expect(stackedChild?.style.flexGrow ?? "").toBe("")
})

test("a row places every child as a direct flex child so they wrap on narrow widths", () => {
  const ids = Array.from({ length: 6 }, (_, index) => `chip-${index}`)
  const view = render(
    <ArtifactRenderer
      document={board(
        ["strip"],
        [
          { id: "strip", type: "row", children: ids },
          ...ids.map((id) => ({
            id,
            type: "checkbox",
            properties: { label: id, binding: id },
          })),
        ],
      )}
    />,
  )

  const row = view.container.querySelector(".artifact-row")
  expect(row).not.toBeNull()
  // Each child is a direct flex child of the row; `flex-wrap` in .artifact-row
  // then wraps them at narrow widths (the wrap itself is CSS, verified in the
  // browser-QC captures — happy-dom does not run layout).
  expect(row!.children.length).toBe(ids.length)
  for (const id of ids) expect(view.getByText(id)).toBeTruthy()
})

test("a degraded control says which property it is missing", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["input", "box", "go"],
        [
          // The near-miss board a real agent wrote: `bind` for `binding`. The
          // compiler refuses these now; a board already stored this way still
          // has to explain itself on screen.
          { id: "input", type: "text-input", properties: { label: "Focus", bind: "focus" } },
          { id: "box", type: "checkbox", properties: { label: "Ready" } },
          { id: "go", type: "button", properties: { label: "Go" } },
        ],
      )}
    />,
  )

  expect(view.getByText("text-input: needs `label` and `binding`")).toBeTruthy()
  expect(view.getByText("checkbox: needs `label` and `binding`")).toBeTruthy()
  expect(
    view.getByText(
      "button: needs `label` and an `actionId` of [A-Za-z0-9][A-Za-z0-9._-]*",
    ),
  ).toBeTruthy()
  // The generic line stays — the reason is added beside it, not instead of it.
  expect(
    view.getAllByText("This component could not be rendered.").length,
  ).toBe(3)
  // A reason never echoes what the author wrote.
  expect(view.queryByText(/focus/)).toBeNull()
})

// ————— the canvas board —————

const canvasBoard = (
  elements: readonly Record<string, unknown>[],
  actionId?: string,
): TendArtifactDocument =>
  board(
    ["surface"],
    [
      {
        id: "surface",
        type: "canvas",
        properties: {
          ...(actionId === undefined ? {} : { actionId }),
          elements: elements as never,
        },
      },
    ],
  )

test("a sole-canvas board renders the drawing surface with tools when the marks rail is present", () => {
  const marks: unknown[] = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={3}
      document={canvasBoard(
        [{ kind: "rect", x: 0, y: 0, w: 10, h: 10, author: "agent" }],
        "canvas.hand-back",
      )}
      onCanvasMarks={async (input) => {
        marks.push(input)
      }}
    />,
  )
  expect(container.querySelector(".artifact-canvas__surface")).not.toBeNull()
  expect(container.querySelector(".artifact-canvas__tools")).not.toBeNull()
  const handBack = getByRole("button", { name: "hand back" }) as HTMLButtonElement
  expect(handBack.disabled).toBe(true)
  expect(marks.length).toBe(0)
})

test("typing on the canvas and handing back sends the marks with the declared action", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  fireEvent.click(getByRole("button", { name: "text" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  const entry = container.querySelector(
    ".artifact-canvas__text-entry",
  ) as HTMLInputElement
  expect(entry).not.toBeNull()
  fireEvent.input(entry, { target: { value: "backoff here?" } })
  fireEvent.keyDown(entry, { key: "Enter" })
  const handBack = getByRole("button", { name: "hand back (1)" })
  fireEvent.click(handBack)
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]).toEqual({
    artifactId: "board",
    artifactRevision: 3,
    componentId: "surface",
    actionId: "canvas.hand-back",
    add: [
      {
        kind: "text",
        x: 0,
        y: 0,
        text: "backoff here?",
        size: 16,
        color: "#1a1a1a",
        author: "user",
      },
    ],
    removeIndexes: [],
  })
})

test("the surface cancels the mousedown that would steal the note entry's focus", () => {
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-steal"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async () => undefined}
    />,
  )
  fireEvent.click(getByRole("button", { name: "text" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  expect(container.querySelector(".artifact-canvas__text-entry")).not.toBeNull()
  // In a real browser a compat mousedown trails the pointerdown, and its
  // default action moves focus to the body — blurring the entry the press
  // just opened, whose blur then unmounts it before a key can land. The
  // surface must cancel it: fireEvent reports false when it was.
  expect(fireEvent.mouseDown(surface, { clientX: 0, clientY: 0 })).toBe(false)
  expect(container.querySelector(".artifact-canvas__text-entry")).not.toBeNull()
})

test("a still canvas leaves mousedown alone — there is no entry to guard", () => {
  const { container } = render(
    <ArtifactRenderer
      document={canvasBoard([{ kind: "rect", x: 0, y: 0, w: 5, h: 5 }])}
    />,
  )
  const surface = container.querySelector(".artifact-canvas__surface")!
  expect(fireEvent.mouseDown(surface)).toBe(true)
})

test("a second press settles the open note; the entry moves on without losing it", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-notes"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  fireEvent.click(getByRole("button", { name: "text" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  const entry = container.querySelector(
    ".artifact-canvas__text-entry",
  ) as HTMLInputElement
  fireEvent.input(entry, { target: { value: "first note" } })
  // With the focus steal cancelled, no blur commits the note any more — the
  // next press on the canvas is what settles it now.
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  getByRole("button", { name: "hand back (1)" })
  const reopened = container.querySelector(
    ".artifact-canvas__text-entry",
  ) as HTMLInputElement
  expect(reopened).not.toBeNull()
  expect(reopened.value).toBe("")
  fireEvent.input(reopened, { target: { value: "second note" } })
  fireEvent.keyDown(reopened, { key: "Enter" })
  fireEvent.click(getByRole("button", { name: "hand back (2)" }))
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]!.add).toEqual([
    {
      kind: "text",
      x: 0,
      y: 0,
      text: "first note",
      size: 16,
      color: "#1a1a1a",
      author: "user",
    },
    {
      kind: "text",
      x: 0,
      y: 0,
      text: "second note",
      size: 16,
      color: "#1a1a1a",
      author: "user",
    },
  ])
})

test("a pen press settles an open note before the stroke begins", () => {
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-pen"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async () => undefined}
    />,
  )
  fireEvent.click(getByRole("button", { name: "text" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  const entry = container.querySelector(
    ".artifact-canvas__text-entry",
  ) as HTMLInputElement
  fireEvent.input(entry, { target: { value: "held thought" } })
  fireEvent.click(getByRole("button", { name: "pen" }))
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  getByRole("button", { name: "hand back (1)" })
  expect(container.querySelector(".artifact-canvas__text-entry")).toBeNull()
})

// The headless surface has a zero-sized box, and every pointer collapses to
// canvas (0,0) — a drag that never moves cannot make a shape. Giving the
// surface a real box maps client coordinates 1:1 onto the 800×500 canvas.
const measureSurface = (surface: Element): void => {
  ;(surface as HTMLCanvasElement).getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 800,
      bottom: 500,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
}

test("a dragged rectangle hands back a user-authored rect, wherever the drag started", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-rect"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  fireEvent.click(getByRole("button", { name: "rect" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  measureSurface(surface)
  // Dragged up and to the left: the stored rect must still be normalized
  // to its top-left corner.
  fireEvent.pointerDown(surface, { clientX: 220, clientY: 140 })
  fireEvent.pointerMove(surface, { clientX: 100, clientY: 80 })
  fireEvent.pointerUp(surface)
  fireEvent.click(getByRole("button", { name: "hand back (1)" }))
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]!.add).toEqual([
    { kind: "rect", x: 100, y: 80, w: 120, h: 60, color: "#1a1a1a", author: "user" },
  ])
})

test("a dragged ellipse and arrow hand back the agent's own element kinds", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-shapes"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  const surface = container.querySelector(".artifact-canvas__surface")!
  measureSurface(surface)
  fireEvent.click(getByRole("button", { name: "ellipse" }))
  fireEvent.pointerDown(surface, { clientX: 10, clientY: 10 })
  fireEvent.pointerMove(surface, { clientX: 60, clientY: 40 })
  fireEvent.pointerUp(surface)
  fireEvent.click(getByRole("button", { name: "arrow" }))
  fireEvent.pointerDown(surface, { clientX: 40, clientY: 40 })
  fireEvent.pointerMove(surface, { clientX: 200, clientY: 120 })
  fireEvent.pointerUp(surface)
  fireEvent.click(getByRole("button", { name: "hand back (2)" }))
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]!.add).toEqual([
    { kind: "ellipse", x: 10, y: 10, w: 50, h: 30, color: "#1a1a1a", author: "user" },
    { kind: "arrow", x1: 40, y1: 40, x2: 200, y2: 120, color: "#1a1a1a", author: "user" },
  ])
})

test("a bare press with a shape tool leaves nothing to hand back", () => {
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-shape-tap"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async () => undefined}
    />,
  )
  fireEvent.click(getByRole("button", { name: "rect" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  measureSurface(surface)
  fireEvent.pointerDown(surface, { clientX: 50, clientY: 50 })
  fireEvent.pointerUp(surface)
  const handBack = getByRole("button", { name: "hand back" }) as HTMLButtonElement
  expect(handBack.disabled).toBe(true)
})

test("hotkeys pick tools and inks on the board, and the note entry keeps its letters", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board-keys"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  const wrap = container.querySelector(".artifact-canvas__wrap")!
  fireEvent.keyDown(wrap, { key: "r" })
  expect(
    (getByRole("button", { name: "rect" }) as HTMLButtonElement).getAttribute(
      "aria-pressed",
    ),
  ).toBe("true")
  fireEvent.keyDown(wrap, { key: "2" })
  fireEvent.keyDown(wrap, { key: "t" })
  const surface = container.querySelector(".artifact-canvas__surface")!
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  const entry = container.querySelector(
    ".artifact-canvas__text-entry",
  ) as HTMLInputElement
  // Letters typed INTO the note are words, not hotkeys — the entry's keys
  // never reach the board.
  fireEvent.keyDown(entry, { key: "p" })
  expect(
    (getByRole("button", { name: "text" }) as HTMLButtonElement).getAttribute(
      "aria-pressed",
    ),
  ).toBe("true")
  fireEvent.input(entry, { target: { value: "in brick" } })
  fireEvent.keyDown(entry, { key: "Enter" })
  fireEvent.click(getByRole("button", { name: "hand back (1)" }))
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]!.add).toEqual([
    {
      kind: "text",
      x: 0,
      y: 0,
      text: "in brick",
      size: 16,
      color: "#b3372f",
      author: "user",
    },
  ])
})

test("the ink picker opens beside the island, picks, and closes", () => {
  const { container, getByRole, queryByRole } = render(
    <ArtifactRenderer
      artifactId="board-picker"
      artifactRevision={3}
      document={canvasBoard([], "canvas.hand-back")}
      onCanvasMarks={async () => undefined}
    />,
  )
  expect(queryByRole("group", { name: "Inks" })).toBeNull()
  fireEvent.click(getByRole("button", { name: "Ink color" }))
  getByRole("group", { name: "Inks" })
  fireEvent.click(getByRole("button", { name: "Ink #2f7d44" }))
  expect(queryByRole("group", { name: "Inks" })).toBeNull()
  expect(container.querySelector(".artifact-canvas__ink-toggle")).not.toBeNull()
})

test("erasing a drawn element travels as its index, and erasing is undone by nothing", async () => {
  const marks: Array<Record<string, unknown>> = []
  const { container, getByRole } = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={9}
      document={canvasBoard(
        [
          { kind: "rect", x: 0, y: 0, w: 10, h: 10, author: "agent" },
          { kind: "text", x: 500, y: 400, text: "far away", author: "agent" },
        ],
        "canvas.hand-back",
      )}
      onCanvasMarks={async (input) => {
        marks.push(input as unknown as Record<string, unknown>)
      }}
    />,
  )
  fireEvent.click(getByRole("button", { name: "erase" }))
  const surface = container.querySelector(".artifact-canvas__surface")!
  // The headless box is zero-sized, so the pointer lands at canvas (0,0) —
  // inside the rect at index 0, far from the text at index 1.
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 })
  fireEvent.click(getByRole("button", { name: "hand back (1)" }))
  await waitFor(() => expect(marks.length).toBe(1))
  expect(marks[0]!.removeIndexes).toEqual([0])
  expect(marks[0]!.add).toEqual([])
})

test("without the marks rail the canvas is a still drawing — no tools", () => {
  const { container } = render(
    <ArtifactRenderer
      document={canvasBoard(
        [{ kind: "stroke", points: [[1, 1], [2, 2]] }],
        "canvas.hand-back",
      )}
    />,
  )
  expect(container.querySelector(".artifact-canvas__surface")).not.toBeNull()
  expect(container.querySelector(".artifact-canvas__tools")).toBeNull()
})

test("a canvas beside typed controls renders read-only among them", () => {
  const document = board(
    ["ready", "sketchpad"],
    [
      {
        id: "ready",
        type: "checkbox",
        properties: { label: "still a component board", binding: "ready" },
      },
      {
        id: "sketchpad",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          elements: [{ kind: "rect", x: 0, y: 0, w: 5, h: 5 }] as never,
        },
      },
    ],
  )
  const { container, getByText } = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={1}
      document={document}
      onCanvasMarks={async () => undefined}
    />,
  )
  getByText("still a component board")
  expect(container.querySelector(".artifact-canvas__surface")).not.toBeNull()
  expect(container.querySelector(".artifact-canvas__tools")).toBeNull()
})

// ————— texture is authorship —————

test("only the agent's stamped marks sketch — user and unsigned marks print", () => {
  expect(canvasMarkVoice({ kind: "stroke", author: "user" })).toBe("print")
  expect(canvasMarkVoice({ kind: "rect", author: "agent" })).toBe("sketch")
  // An element that never declared its author prints: context-authored
  // presentation carries no stamp, and the hand voice is the agent's alone —
  // an agent that wants its mark read as its hand says so (the shipped agent
  // path stamps `agent` on every element).
  expect(canvasMarkVoice({ kind: "text" })).toBe("print")
})

// ————— the canvas ink theme —————

const darkInkTheme: CanvasInkTheme = {
  paper: "#2b2822",
  grid: "rgb(117 110 97 / 22%)",
  inks: {
    "#1a1a1a": "#f4ead9",
    "#b3372f": "#d99a7c",
    "#2a5aa8": "#d8ab66",
    "#2f7d44": "#9cc184",
  },
}

const lightInkTheme: CanvasInkTheme = {
  paper: "#fffdf8",
  grid: "rgb(93 90 86 / 14%)",
  inks: {
    "#1a1a1a": "#202022",
    "#b3372f": "#a2543f",
    "#2a5aa8": "#2653c5",
    "#2f7d44": "#386b34",
  },
}

test("the stored palette resolves to the theme's inks, default included", () => {
  expect(resolveCanvasInk(darkInkTheme, "#1a1a1a")).toBe("#f4ead9")
  expect(resolveCanvasInk(darkInkTheme, "#2A5AA8")).toBe("#d8ab66")
  expect(resolveCanvasInk(darkInkTheme, undefined)).toBe("#f4ead9")
  expect(resolveCanvasInk(lightInkTheme, "#b3372f")).toBe("#a2543f")
})

test("an authored hex that would sink into the paper falls back to the theme ink", () => {
  // Near-black vanishes on obsidian; saturated red does not. The inverse
  // holds on light paper.
  expect(resolveCanvasInk(darkInkTheme, "#221f1b")).toBe("#f4ead9")
  expect(resolveCanvasInk(darkInkTheme, "#ff0000")).toBe("#ff0000")
  expect(resolveCanvasInk(lightInkTheme, "#ffffff")).toBe("#202022")
  expect(resolveCanvasInk(lightInkTheme, "#7722aa")).toBe("#7722aa")
})

// ————— the glance —————

test("a still canvas of nothing but text renders glance lines, not a bitmap", () => {
  const { container } = render(
    <ArtifactRenderer
      document={canvasBoard([
        { kind: "text", x: 10, y: 10, text: "reading the diff now" },
        {
          kind: "text",
          x: 10,
          y: 40,
          text: "bun test · 14 passing",
          mono: true,
        },
      ])}
    />,
  )
  expect(container.querySelector(".artifact-canvas__surface")).toBeNull()
  const lines = container.querySelectorAll(".artifact-canvas__glance")
  expect(lines.length).toBe(2)
  expect(lines[0]!.textContent).toBe("reading the diff now")
  expect(lines[0]!.classList.contains("artifact-canvas__glance--mono")).toBe(
    false,
  )
  expect(lines[1]!.classList.contains("artifact-canvas__glance--mono")).toBe(
    true,
  )
})

test("an empty still canvas renders nothing at all", () => {
  const { container } = render(<ArtifactRenderer document={canvasBoard([])} />)
  expect(container.querySelector(".artifact-canvas")).toBeNull()
})

test("text among drawn marks stays a bitmap", () => {
  const { container } = render(
    <ArtifactRenderer
      document={canvasBoard([
        { kind: "text", x: 10, y: 10, text: "the whole problem" },
        { kind: "rect", x: 0, y: 0, w: 10, h: 10 },
      ])}
    />,
  )
  expect(container.querySelector(".artifact-canvas__surface")).not.toBeNull()
  expect(container.querySelector(".artifact-canvas__glance")).toBeNull()
})

test("a text-only board with the marks rail keeps its drawing surface", () => {
  const { container } = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={1}
      document={canvasBoard(
        [{ kind: "text", x: 1, y: 1, text: "draw here" }],
        "canvas.hand-back",
      )}
      onCanvasMarks={async () => undefined}
    />,
  )
  expect(container.querySelector(".artifact-canvas__surface")).not.toBeNull()
  expect(container.querySelector(".artifact-canvas__glance")).toBeNull()
})

// The bitmap reads its paper off the theme tokens at repaint time, so the
// dark theme must define its own — a dark block that loses these lines
// would put the white card back without failing any DOM assertion.
test("the dark theme paints its own canvas paper", async () => {
  const css = await Bun.file(
    new URL("./styles.css", import.meta.url).pathname,
  ).text()
  const darkStart = css.indexOf(':root[data-appearance="dark"]')
  expect(darkStart).toBeGreaterThan(0)
  const light = css.slice(0, darkStart)
  const dark = css.slice(darkStart, css.indexOf("}", darkStart) + 1)
  const token = (block: string, name: string) =>
    new RegExp(`${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim()
  for (const name of ["--canvas-paper", "--canvas-grid"]) {
    expect(token(light, name)).toBeDefined()
    expect(token(dark, name)).toBeDefined()
    expect(token(dark, name)).not.toBe(token(light, name))
  }
})
