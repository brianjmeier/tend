import "./test-dom"

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import { ArtifactRenderer } from "./ArtifactPanel"
import { TendMutationError, type TendArtifactDocument } from "./client"

afterEach(cleanup)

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
