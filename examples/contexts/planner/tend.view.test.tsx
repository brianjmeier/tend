import "../../../ui/src/test-dom"

import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"
import { TendViewProvider } from "tend/ui"

import {
  viewTestRuntime,
  viewTestSession,
} from "../view-test-runtime"
import type { PlannerViewData } from "./planner-view-data"
import PlannerView from "./tend.view"

afterEach(cleanup)

test("the view wears the tracker's own grouping — names and order included", () => {
  const data: PlannerViewData = {
    projects: [{ name: "Registro" }, { name: "Tend" }],
    tickets: [
      {
        sessionId: "plan-1",
        ticket: "MICH-42",
        title: "Wheel picker snaps",
        project: "Registro",
      },
      {
        sessionId: "plan-2",
        ticket: "TEND-7",
        title: "Region wears the view",
        project: "Tend",
      },
      {
        sessionId: "plan-3",
        ticket: "MICH-50",
        title: "Emotion slices press",
        project: "Registro",
      },
    ],
  }
  const view = render(
    <TendViewProvider
      runtime={viewTestRuntime(
        [
          viewTestSession("plan-1", "plan MICH-42"),
          viewTestSession("plan-2", "plan TEND-7"),
          viewTestSession("plan-3", "plan MICH-50"),
        ],
        data,
      )}
    >
      <PlannerView />
    </TendViewProvider>,
  )

  // Registro before Tend — the feed's order, not the alphabet's or Tend's.
  const groupTitles = [...view.container.querySelectorAll("p")]
    .map((paragraph) => paragraph.textContent ?? "")
    .filter((text) => text.includes("·"))
  expect(groupTitles).toEqual(["Registro · 2", "Tend · 1"])
  // Cards sit under their groups, tickets chipped on.
  const cards = [...view.container.querySelectorAll("[data-session-id]")].map(
    (card) => card.getAttribute("data-session-id"),
  )
  expect(cards).toEqual(["plan-1", "plan-3", "plan-2"])
  expect(view.getByText("MICH-42")).not.toBeNull()
})
