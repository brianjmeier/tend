import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { TendViewProvider, type TendCanvasContext } from "tend/ui"

import PlannerView from "./tend.view"
import type { PlannerRegion } from "./types"

afterEach(cleanup)

const region: PlannerRegion = {
  tickets: [
    {
      identifier: "TEN-16",
      title: "Ship planner",
      url: "https://linear.app/tend/issue/TEN-16",
      project: "Canvas",
    },
    {
      identifier: "TEN-17",
      title: "Unprojected",
      url: "https://linear.app/tend/issue/TEN-17",
      project: null,
    },
    {
      identifier: "TEN-18",
      title: "Named project",
      url: "https://linear.app/tend/issue/TEN-18",
      project: "No project",
    },
  ],
}

const context = (draw: PlannerRegion | null): TendCanvasContext => ({
  id: "planner",
  title: "Planner",
  updatedRevision: 0,
  draw,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
})

describe("the Planner view", () => {
  test("groups assigned tickets and keeps Plan separate from the Linear link", async () => {
    const dispatched: Array<[string, object]> = []
    const view = render(
      <TendViewProvider runtime={{ context: context(region), titleId: "planner-title" }}>
        <PlannerView
          draw={region}
          sessions={[]}
          frame={null}
          dispatch={async (command, input) => {
            dispatched.push([command, input])
            return {}
          }}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("Canvas").parentElement?.textContent).toContain(
      "Ship planner",
    )
    const noProjectGroups = view
      .getAllByText("No project")
      .map((heading) => heading.parentElement?.textContent)
    expect(noProjectGroups).toHaveLength(2)
    expect(noProjectGroups[0]).toContain("Unprojected")
    expect(noProjectGroups[0]).not.toContain("Named project")
    expect(noProjectGroups[1]).toContain("Named project")
    const links = view.getAllByRole("link", { name: "Linear ↗" })
    expect(links[0]?.getAttribute("href")).toBe(
      "https://linear.app/tend/issue/TEN-16",
    )
    fireEvent.click(view.getAllByRole("button", { name: "Plan" })[0]!)
    expect(dispatched).toEqual([["plan", { identifier: "TEN-16" }]])
    await waitFor(() =>
      expect(
        view.getAllByRole("button", { name: "Plan" })[0]?.hasAttribute(
          "disabled",
        ),
      ).toBe(false),
    )
  })

  test("shows the approved empty state without auto-spawn controls", () => {
    const empty = { tickets: [] }
    const view = render(
      <TendViewProvider runtime={{ context: context(empty), titleId: "planner-title" }}>
        <PlannerView
          draw={empty}
          sessions={[]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No assigned tickets.")).toBeDefined()
    expect(view.queryByRole("button", { name: "Plan" })).toBeNull()
  })

  test("keeps Plan pending through dispatch and prints its failure", async () => {
    let reject!: (failure: Error) => void
    const pending = new Promise<object>((_, fail) => {
      reject = fail
    })
    const view = render(
      <TendViewProvider runtime={{ context: context(region), titleId: "planner-title" }}>
        <PlannerView
          draw={region}
          sessions={[]}
          frame={null}
          dispatch={() => pending}
        />
      </TendViewProvider>,
    )

    const button = view.getAllByRole("button", { name: "Plan" })[0]!
    fireEvent.click(button)
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    reject(new Error("plan failed"))
    expect((await view.findByRole("alert")).textContent).toBe("plan failed")
    expect(button.hasAttribute("disabled")).toBe(false)
  })
})
