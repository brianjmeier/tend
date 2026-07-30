import "./test-dom"

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import {
  compileBoardDocument,
  maximumAuthoredBoardComponents,
} from "../../src/board"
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

/* The third leg of the same path. A board at the advertised maximum has to
   compile, decode, *and* render — and this renderer's 512 budget counts the root
   stack, exactly as the decoder does. `src/board.test.ts` covers the first two
   legs; if the authored budget ever stops leaving room for the root, the last
   component an author wrote is replaced by "the rest of this board was skipped"
   and nothing else goes red. The real compiler is used here on purpose: a
   hand-built fixture would be free to disagree with it. */
test("a board at the advertised maximum renders every component an author wrote", () => {
  const document = compileBoardDocument(
    Array.from({ length: maximumAuthoredBoardComponents }, (_unused, index) => ({
      type: "note" as const,
      properties: { text: `component ${index}` },
    })),
  ) as unknown as TendArtifactDocument

  const view = render(<ArtifactRenderer document={document} />)

  expect(view.container.querySelectorAll(".artifact-component-fallback")).toHaveLength(0)
  expect(view.getByText(`component ${maximumAuthoredBoardComponents - 1}`)).toBeTruthy()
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

test("a degraded component says which property it is missing", () => {
  const view = render(
    <ArtifactRenderer
      document={board(
        ["ask", "input", "note"],
        [
          // The near-miss board a real agent wrote: `prompt` for `question`,
          // `bind` for `binding`. The compiler refuses these now; a board
          // already stored this way still has to explain itself on screen.
          { id: "ask", type: "ask", properties: { prompt: "what should I focus on?" } },
          { id: "input", type: "text-input", properties: { label: "Focus", bind: "focus" } },
          { id: "note", type: "note", properties: {} },
        ],
      )}
    />,
  )

  expect(view.getByText("ask: needs `question`")).toBeTruthy()
  expect(view.getByText("text-input: needs `label` and `binding`")).toBeTruthy()
  expect(view.getByText("note: needs `text`")).toBeTruthy()
  // The generic line stays — the reason is added beside it, not instead of it.
  expect(
    view.getAllByText("This component could not be rendered.").length,
  ).toBe(3)
  // A reason never echoes what the author wrote.
  expect(view.queryByText(/what should I focus on/)).toBeNull()
})

const interactivePlan = (): readonly TendArtifactComponent[] => [
  {
    id: "plan",
    type: "plan",
    properties: {
      title: "rollout",
      items: [
        { text: "wire the flag", state: "done" },
        { text: "ramp to 100%", state: "open", actionId: "ramp" },
        { text: "big-bang cutover", state: "crossed", actionId: "cutover" },
        { text: "write the postmortem", state: "open" },
      ],
    },
  },
]

test("only an agent-declared, uncrossed plan item becomes a real checkbox", () => {
  const view = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={3}
      document={board(["plan"], interactivePlan())}
      onInteract={async () => {}}
    />,
  )

  // Declared and open: a real input carrying the item's own text as its name.
  expect(view.getByRole("checkbox", { name: "ramp to 100%" })).toBeTruthy()
  // Crossed out, and undeclared: still the authored hand-drawn state.
  expect(view.queryByRole("checkbox", { name: "big-bang cutover" })).toBeNull()
  expect(view.queryByRole("checkbox", { name: "write the postmortem" })).toBeNull()
  expect(view.queryByRole("checkbox", { name: "wire the flag" })).toBeNull()
  expect(view.container.querySelectorAll(".artifact-plan__item--checkable").length).toBe(1)
  // The drawn ticks and strikes the design pass landed are untouched.
  expect(
    view.container.querySelector(".artifact-plan__item--done .artifact-plan__tick"),
  ).not.toBeNull()
  expect(
    view.container.querySelector(".artifact-plan__item--crossed .artifact-plan__strike"),
  ).not.toBeNull()
})

test("a plan with no declared item stays entirely static", () => {
  const view = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={1}
      document={board(
        ["plan"],
        [
          {
            id: "plan",
            type: "plan",
            properties: { items: [{ text: "ramp to 100%", state: "open" }] },
          },
        ],
      )}
      onInteract={async () => {}}
    />,
  )

  expect(view.queryAllByRole("checkbox").length).toBe(0)
})

test("ticking a plan item answers on its own action id with the item and its new state", async () => {
  const interactions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      artifactId="board"
      artifactRevision={3}
      document={board(
        ["reply", "plan"],
        [
          {
            id: "reply",
            type: "text-input",
            properties: { label: "note back", binding: "note" },
          },
          ...interactivePlan(),
        ],
      )}
      onInteract={async (interaction) => {
        interactions.push(interaction)
      }}
    />,
  )

  fireEvent.input(view.getByLabelText("note back"), {
    target: { value: "soaked overnight" },
  })
  const item = view.getByRole("checkbox", { name: "ramp to 100%" }) as HTMLInputElement
  fireEvent.click(item)

  // The user's tick is immediate; the drawn tick follows it.
  expect(item.checked).toBe(true)
  expect(
    view.container.querySelectorAll(".artifact-plan__item--open .artifact-plan__tick").length,
  ).toBe(1)
  await waitFor(() =>
    expect(interactions).toEqual([
      {
        artifactId: "board",
        artifactRevision: 3,
        componentId: "plan",
        actionId: "ramp",
        data: { note: "soaked overnight", item: "ramp to 100%", checked: true },
      },
    ]),
  )
})

test("a plan tick on a context board rides the context action rails", async () => {
  const actions: unknown[] = []
  const view = render(
    <ArtifactRenderer
      // No artifactId/revision: a context board is not a session artifact.
      document={board(["plan"], interactivePlan())}
      dispatchAction={async (actionId, data) => {
        actions.push({ actionId, data })
      }}
    />,
  )

  fireEvent.click(view.getByRole("checkbox", { name: "ramp to 100%" }))

  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Sent."))
  expect(actions).toEqual([
    { actionId: "ramp", data: { item: "ramp to 100%", checked: true } },
  ])
})

test("a tick that does not land goes back the way the author had it", async () => {
  const view = render(
    <ArtifactRenderer
      document={board(["plan"], interactivePlan())}
      dispatchAction={async () => {
        throw new TendMutationError("context-action-failed", "The context is not listening.")
      }}
    />,
  )

  const item = view.getByRole("checkbox", { name: "ramp to 100%" }) as HTMLInputElement
  fireEvent.click(item)

  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toBe("The context is not listening."),
  )
  expect(
    (view.getByRole("checkbox", { name: "ramp to 100%" }) as HTMLInputElement).checked,
  ).toBe(false)
})

test("the authored document wins over a stale tick once the author revises the item", async () => {
  const document = board(["plan"], interactivePlan())
  const view = render(
    <ArtifactRenderer document={document} dispatchAction={async () => {}} />,
  )

  fireEvent.click(view.getByRole("checkbox", { name: "ramp to 100%" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Sent."))

  const revisedTo = (state: string) =>
    board(
      ["plan"],
      [
        {
          id: "plan",
          type: "plan",
          properties: { items: [{ text: "ramp to 100%", state, actionId: "ramp" }] },
        },
      ],
    )

  // The agent accepts the tick: the item is authored `done` now.
  view.rerender(
    <ArtifactRenderer document={revisedTo("done")} dispatchAction={async () => {}} />,
  )
  expect(
    (view.getByRole("checkbox", { name: "ramp to 100%" }) as HTMLInputElement).checked,
  ).toBe(true)

  // …then changes its mind and reopens it. The spent tick must not come back.
  view.rerender(
    <ArtifactRenderer document={revisedTo("open")} dispatchAction={async () => {}} />,
  )
  expect(
    (view.getByRole("checkbox", { name: "ramp to 100%" }) as HTMLInputElement).checked,
  ).toBe(false)

  // A crossed-out item drops the affordance altogether.
  view.rerender(
    <ArtifactRenderer document={revisedTo("crossed")} dispatchAction={async () => {}} />,
  )
  expect(view.queryAllByRole("checkbox").length).toBe(0)
  expect(view.container.querySelector(".artifact-plan__tick")).toBeNull()
  expect(view.container.querySelector(".artifact-plan__strike")).not.toBeNull()
})

test("a plan item is not checkable when no rail can answer", () => {
  const view = render(
    <ArtifactRenderer document={board(["plan"], interactivePlan())} />,
  )

  expect(view.queryAllByRole("checkbox").length).toBe(0)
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
      { kind: "text", x: 0, y: 0, text: "backoff here?", size: 16, color: "#1a1a1a" },
    ],
    removeIndexes: [],
  })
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

test("a canvas inside a legacy component document renders read-only among its neighbours", () => {
  const document = board(
    ["note", "sketchpad"],
    [
      { id: "note", type: "note", properties: { text: "still a component board" } },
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
