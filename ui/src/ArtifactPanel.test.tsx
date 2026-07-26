import "./test-dom"

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import { ArtifactRenderer } from "./ArtifactPanel"
import {
  TendMutationError,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendSessionRefView,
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

test("the trusted catalog renders structure, prose, code, and tables without interpreting HTML", () => {
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      {
        id: "root",
        type: "stack",
        children: ["heading", "prose", "callout", "code", "table"],
      },
      {
        id: "heading",
        type: "heading",
        properties: { text: "Implementation plan", level: 2 },
      },
      {
        id: "prose",
        type: "markdown",
        properties: { text: "<img src=x onerror=alert(1)> Safe prose" },
      },
      {
        id: "callout",
        type: "callout",
        properties: { tone: "warning", title: "Check the migration" },
      },
      {
        id: "code",
        type: "code",
        properties: { language: "ts", code: "const safe = true" },
      },
      {
        id: "table",
        type: "table",
        properties: {
          columns: ["Step", "Owner"],
          rows: [["Implement", "Agent A"], ["Review", "Agent B"]],
        },
      },
    ],
    data: {},
  }

  const view = render(<ArtifactRenderer document={document} />)

  expect(view.getByRole("heading", { name: "Implementation plan" })).toBeTruthy()
  expect(view.getByText("<img src=x onerror=alert(1)> Safe prose")).toBeTruthy()
  expect(view.container.querySelector("img")).toBeNull()
  expect(view.getByText("Check the migration")).toBeTruthy()
  expect(view.getByText("const safe = true")).toBeTruthy()
  expect(view.getByRole("table").textContent).toContain("Agent B")
})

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

test("a shared-child DAG cannot expand beyond the trusted render budget", () => {
  const branchIds = Array.from({ length: 510 }, (_, index) => `branch-${index}`)
  const document: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: branchIds },
      { id: "shared", type: "prose", properties: { text: "Shared detail" } },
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
  expect(view.getByRole("status").textContent).toBe("Sent.")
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

test("a note is handwriting carrying its size and tint", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["note"],
        [
          {
            id: "note",
            type: "note",
            properties: { text: "ship it — one worry", size: "large", tint: "green" },
          },
        ],
      )}
    />,
  )

  const note = view.container.querySelector(".artifact-note")
  expect(note).not.toBeNull()
  expect(note?.className).toContain("artifact-note--large")
  expect(note?.className).toContain("artifact-note--green")
  expect(note?.textContent).toBe("ship it — one worry")
})

test("a plan draws a tick for done, a strike for crossed, and brick for open", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["plan"],
        [
          {
            id: "plan",
            type: "plan",
            properties: {
              title: "flag rollout",
              items: [
                { text: "wire the flag", state: "done" },
                { text: "big-bang cutover", state: "crossed", why: "too risky" },
                { text: "ramp to 100%", state: "open" },
              ],
            },
          },
        ],
      )}
    />,
  )

  expect(view.getByText("flag rollout").className).toContain("artifact-plan__title")
  const done = view.container.querySelector(".artifact-plan__item--done")
  const crossed = view.container.querySelector(".artifact-plan__item--crossed")
  const open = view.container.querySelector(".artifact-plan__item--open")
  expect(done?.querySelector(".artifact-plan__tick")).not.toBeNull()
  expect(open?.querySelector(".artifact-plan__tick")).toBeNull()
  expect(crossed?.querySelector(".artifact-plan__strike")).not.toBeNull()
  expect(view.getByText("too risky").className).toContain("artifact-plan__why")
})

test("an out-of-range plan degrades to the visible fallback", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["plan"],
        [
          {
            id: "plan",
            type: "plan",
            properties: {
              items: Array.from({ length: 65 }, () => ({ text: "x", state: "open" })),
            },
          },
        ],
      )}
    />,
  )

  expect(view.getByText("This component could not be rendered.")).toBeTruthy()
})

test("a pin is a mono print receipt that preserves its whitespace", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["pin"],
        [
          {
            id: "pin",
            type: "pin",
            properties: { title: "bun test · exit 1", text: "FAIL retry.test.ts\n  drift 6ms" },
          },
        ],
      )}
    />,
  )

  expect(view.getByText("bun test · exit 1").tagName).toBe("FIGCAPTION")
  const pre = view.container.querySelector(".artifact-pin pre")
  expect(pre?.textContent).toBe("FAIL retry.test.ts\n  drift 6ms")
})

test("sketch idioms render their labels and tolerate a wrong label count", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["chain", "ring", "margin"],
        [
          {
            id: "chain",
            type: "sketch",
            properties: { idiom: "boxes-arrows", labels: ["lb", "api", "worker"] },
          },
          // ring with no labels must not throw.
          { id: "ring", type: "sketch", properties: { idiom: "ring", labels: [] } },
          // margin-arrow only uses the first label.
          {
            id: "margin",
            type: "sketch",
            properties: { idiom: "margin-arrow", labels: ["primary", "ignored"] },
          },
        ],
      )}
    />,
  )

  expect(view.container.querySelectorAll(".artifact-sketch__box").length).toBe(3)
  expect(view.container.querySelectorAll(".artifact-sketch__arrow").length).toBe(2)
  expect(view.container.querySelector(".artifact-sketch--ring")).not.toBeNull()
  expect(view.getByText("primary")).toBeTruthy()
  expect(view.queryByText("ignored")).toBeNull()
})

test("an unknown sketch idiom degrades to the visible fallback", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["sketch"],
        [{ id: "sketch", type: "sketch", properties: { idiom: "spiral", labels: ["x"] } }],
      )}
    />,
  )

  expect(view.getByText("This component could not be rendered.")).toBeTruthy()
})

test("an ask dispatches its action id with empty data through the interaction path", async () => {
  const interactions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={6}
      document={board(
        ["ask"],
        [
          {
            id: "ask",
            type: "ask",
            properties: {
              question: "merge now or block?",
              actions: [
                { id: "merge-now", label: "Merge now" },
                { id: "block", label: "Block" },
              ],
            },
          },
        ],
      )}
      onInteract={async (interaction) => {
        interactions.push(interaction)
      }}
    />,
  )

  expect(view.getByText("Needs you").className).toContain("session-card__state--requires-attention")
  fireEvent.click(view.getByRole("button", { name: "Block" }))

  await waitFor(() =>
    expect(interactions).toEqual([
      {
        artifactId: "board",
        artifactRevision: 6,
        componentId: "ask",
        actionId: "block",
        data: {},
      },
    ]),
  )
})

/* The session-artifact rail carries an ask's bound inputs too, exactly as a
   `button` on that rail always has — an ask beside a text-input is a question
   with a typed answer whoever is listening. */
test("an ask on a session artifact carries its bound inputs to the agent", async () => {
  const interactions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={9}
      document={board(
        ["reply", "ask"],
        [
          {
            id: "reply",
            type: "text-input",
            properties: { label: "what changed?", binding: "summary" },
          },
          {
            id: "ask",
            type: "ask",
            properties: {
              question: "ready to hand back?",
              actions: [{ id: "hand-back", label: "Hand back" }],
            },
          },
        ],
      )}
      onInteract={async (interaction) => {
        interactions.push(interaction)
      }}
    />,
  )

  fireEvent.input(view.getByLabelText("what changed?"), {
    target: { value: "retried the flaky spec" },
  })
  fireEvent.click(view.getByRole("button", { name: "Hand back" }))

  await waitFor(() =>
    expect(interactions).toEqual([
      {
        artifactId: "board",
        artifactRevision: 9,
        componentId: "ask",
        actionId: "hand-back",
        data: { summary: "retried the flaky spec" },
      },
    ]),
  )
})

test("dispatchAction overrides the interaction path, routing only the action id", async () => {
  const actions: unknown[] = []
  const interactions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      // No artifactId/revision: a context board is not a session artifact.
      document={board(
        ["ask"],
        [
          {
            id: "ask",
            type: "ask",
            properties: {
              question: "land now?",
              actions: [{ id: "land", label: "Land" }],
            },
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

  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Sent."))
  expect(actions).toEqual([{ actionId: "land", data: {} }])
  // The artifact interaction path is never touched when dispatchAction is set.
  expect(interactions).toEqual([])
})

test("an ask beside a bound input answers with the typed reply, not an empty choice", async () => {
  const dispatched: unknown[] = []
  const view = render(
    <ArtifactRenderer
      document={board(
        ["reply", "ask"],
        [
          {
            id: "reply",
            type: "text-input",
            properties: { label: "what should it focus on?", binding: "focus" },
          },
          {
            id: "ask",
            type: "ask",
            properties: {
              question: "hand this one off?",
              actions: [{ id: "hand-off", label: "Hand off" }],
            },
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

test("a session-ref resolves to a live chip and opens the session on click", () => {
  const opened: string[] = []
  const resolveSessionRef = (sessionId: string): TendSessionRefView | undefined =>
    sessionId === "medic-141"
      ? { id: "medic-141", displayName: "medic-141 · ci", activity: "running", archived: false }
      : undefined
  const view = render(
    <ArtifactRenderer
      document={board(
        ["ref"],
        [
          {
            id: "ref",
            type: "session-ref",
            properties: { sessionId: "medic-141", label: "fixing ci" },
          },
        ],
      )}
      resolveSessionRef={resolveSessionRef}
      onOpenSession={(sessionId) => opened.push(sessionId)}
    />,
  )

  expect(view.getByText("medic-141 · ci")).toBeTruthy()
  expect(view.getByText("Running").className).toContain("session-card__state--running")
  expect(view.getByText("fixing ci").className).toContain("artifact-ref__label")
  fireEvent.click(view.getByRole("button", { name: /medic-141/ }))
  expect(opened).toEqual(["medic-141"])
})

test("a session-ref ghosts a missing, archived, or resolverless reference", () => {
  const document = board(
    ["ref"],
    [{ id: "ref", type: "session-ref", properties: { sessionId: "gone-1" } }],
  )

  const missing = render(
    <ArtifactRenderer document={document} resolveSessionRef={() => undefined} />,
  )
  expect(missing.getByText("gone").className).toContain("artifact-ref__ghost-state")
  expect(missing.container.querySelector(".artifact-ref__chip button")).toBeNull()
  cleanup()

  const archived = render(
    <ArtifactRenderer
      document={document}
      resolveSessionRef={() => ({ id: "gone-1", archived: true })}
    />,
  )
  expect(archived.getByText("archived")).toBeTruthy()
  cleanup()

  // No resolver at all (generic panel usage) must still render the ghost.
  const generic = render(<ArtifactRenderer document={document} />)
  expect(generic.getByText("gone")).toBeTruthy()
})

test("a group seeds its collapse from the author hint, then the user toggle wins", () => {
  const document = board(
    ["group"],
    [
      { id: "group", type: "group", properties: { title: "PR #141", collapsed: true }, children: ["note"] },
      { id: "note", type: "note", properties: { text: "rebase after #140" } },
    ],
  )
  const view = render(<ArtifactRenderer document={document} />)

  // Author hint collapsed → body hidden.
  expect(view.queryByText("rebase after #140")).toBeNull()
  const header = view.getByRole("button", { name: /PR #141/ })
  expect(header.getAttribute("aria-expanded")).toBe("false")

  fireEvent.click(header)
  expect(view.getByText("rebase after #140")).toBeTruthy()
  expect(
    view.getByRole("button", { name: /PR #141/ }).getAttribute("aria-expanded"),
  ).toBe("true")
})

test("layout is composition: nested row/stack/group render at any depth with no renderer zones", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["outer"],
        [
          { id: "outer", type: "row", children: ["g1", "aside"] },
          {
            id: "g1",
            type: "group",
            properties: { title: "left cluster" },
            children: ["inner"],
          },
          { id: "inner", type: "row", children: ["deep"] },
          { id: "deep", type: "note", properties: { text: "deep note" } },
          { id: "aside", type: "stack", children: ["side"] },
          { id: "side", type: "note", properties: { text: "side note" } },
        ],
      )}
    />,
  )

  // A row inside a group inside a row renders its content untouched.
  expect(view.getByText("deep note")).toBeDefined()
  expect(view.getByText("side note")).toBeDefined()
  expect(view.getByText("left cluster")).toBeDefined()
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
          { id: "wide", type: "note", properties: { text: "wide", weight: 3 } },
          { id: "narrow", type: "note", properties: { text: "narrow", weight: 1 } },
          { id: "column", type: "stack", children: ["stacked"] },
          { id: "stacked", type: "note", properties: { text: "stacked", weight: 5 } },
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
            type: "note",
            properties: { text: id },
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
