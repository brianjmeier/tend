import "./test-dom"

import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import { ArtifactRenderer } from "./ArtifactPanel"
import type { TendArtifactDocument } from "./client"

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
