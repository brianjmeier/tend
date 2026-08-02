import "../../../ui/src/test-dom"

import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"
import { TendViewProvider } from "tend/ui"

import {
  viewTestRuntime,
  viewTestSession,
} from "../view-test-runtime"
import type { BabysitterViewData } from "./babysitter-view-data"
import PrBabysittersView from "./tend.view"

afterEach(cleanup)

test("the view draws which stack, which position, and red CI as a stamp", () => {
  const data: BabysitterViewData = {
    pullRequests: [
      {
        sessionId: "sitter-a",
        number: 10,
        state: "OPEN",
        headRefName: "feat-a",
        baseRefName: "main",
        checks: "failing",
        failingChecks: ["checks"],
        stack: { root: 10, position: 1, size: 2 },
      },
      {
        sessionId: "sitter-b",
        number: 11,
        state: "OPEN",
        headRefName: "feat-b",
        baseRefName: "feat-a",
        checks: "pending",
        failingChecks: [],
        stack: { root: 10, position: 2, size: 2, onNumber: 10 },
      },
      {
        sessionId: "sitter-c",
        number: 20,
        state: "OPEN",
        checks: "passing",
        failingChecks: [],
      },
    ],
  }
  const view = render(
    <TendViewProvider
      runtime={viewTestRuntime(
        [
          viewTestSession("sitter-a", "watch #10"),
          viewTestSession("sitter-b", "watch #11"),
          viewTestSession("sitter-c", "watch #20"),
          viewTestSession("sitter-new", "just arrived"),
        ],
        data,
      )}
    >
      <PrBabysittersView />
    </TendViewProvider>,
  )

  // The stack is a named lane…
  expect(view.getByText("stack on #10 · 2 PRs")).not.toBeNull()
  // …its second member says what it sits on and is indented under the root…
  const connective = view.getByText("└ on #10")
  expect((connective.parentElement as HTMLElement).style.paddingLeft).toBe(
    "22px",
  )
  // …and a red check wears the same critical stamp geometry as "needs you",
  // the failing check named beside it.
  expect(view.getByText("CI failing").className).toContain(
    "session-card__state--error",
  )
  expect(view.getByText("checks").className).toContain("tend-chip--critical")
  // Region edge turns red too: the authored margin note outranks status.
  expect(view.getByText("1 of 3 PRs red").className).toContain(
    "context-region__margin-note--critical",
  )
  // Green CI says nothing; the session the poll has not spoken about leads.
  expect(view.queryByText("CI green")).toBeNull()
  const cards = [...view.container.querySelectorAll("[data-session-id]")].map(
    (card) => card.getAttribute("data-session-id"),
  )
  expect(cards).toEqual(["sitter-new", "sitter-a", "sitter-b", "sitter-c"])
})
