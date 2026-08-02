import "../../../ui/src/test-dom"

import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"
import { TendViewProvider } from "tend/ui"

import {
  viewTestRuntime,
  viewTestSession,
} from "../view-test-runtime"
import type { ReviewerViewData } from "./reviewer-view-data"
import ReviewersView from "./tend.view"

afterEach(cleanup)

test("the view labels each session with its assignment and leaves the unknown unlabeled", () => {
  const data: ReviewerViewData = {
    reviews: [{ sessionId: "reviewer-1", pr: "michiadas/tend#42" }],
  }
  const view = render(
    <TendViewProvider
      runtime={viewTestRuntime(
        [viewTestSession("reviewer-1"), viewTestSession("reviewer-before-restart")],
        data,
      )}
    >
      <ReviewersView />
    </TendViewProvider>,
  )

  expect(view.getByText("michiadas/tend#42")).not.toBeNull()
  // The session whose assignment this context does not know renders plain —
  // an honest card, not a guess.
  expect(view.container.querySelectorAll("[data-session-id]")).toHaveLength(2)
  expect(view.container.textContent).not.toContain("undefined")
})
