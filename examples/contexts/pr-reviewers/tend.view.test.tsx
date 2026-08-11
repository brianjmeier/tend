import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import {
  TendViewProvider,
  type RegionProps,
  type SessionAffordances,
  type TendCanvasContext,
} from "tend/ui"

import PrReviewersView from "./tend.view"
import type { ReviewerCard, ReviewerRegion } from "./types"

afterEach(cleanup)

const region: ReviewerRegion = {
  pullRequests: [
    {
      number: 40,
      title: "Base",
      url: "https://github.com/brianjmeier/michiadas/pull/40",
      state: "OPEN",
      headRefName: "base",
      baseRefName: "main",
      isCrossRepository: false,
      checks: { state: "passing", failing: [] },
    },
    {
      number: 42,
      title: "Top",
      url: "https://github.com/brianjmeier/michiadas/pull/42",
      state: "OPEN",
      headRefName: "top",
      baseRefName: "base",
      isCrossRepository: false,
      checks: { state: "failing", failing: ["test"] },
    },
  ],
}

const sessions: RegionProps<ReviewerRegion, ReviewerCard>["sessions"] = [
  {
    id: "review-40",
    displayName: "#40 · Base",
    alive: true,
    machine: "local",
    terminal: "zellij",
    card: { context: { title: "waiting", chips: ["#40"] }, agent: null },
  },
  {
    id: "review-42",
    displayName: "#42 · Top",
    alive: true,
    machine: "local",
    terminal: "zellij",
    card: {
      context: {
        title: "waiting",
        chips: ["#42", "CI failing", "test"],
        tone: "critical",
      },
      agent: null,
    },
  },
]

const context: TendCanvasContext = {
  id: "pr-reviewers",
  title: "PR Reviewers",
  updatedRevision: 0,
  draw: region,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
}

const affordances: SessionAffordances = {
  takeOver: () => {},
  kill: () => {},
  revive: () => {},
  move: () => {},
  archive: () => {},
  rename: async () => {},
  onPointerDown: () => {},
  isDragging: () => false,
  failureFor: () => undefined,
}

describe("the PR Reviewers view", () => {
  test("shows stacks, CI, Review, and a separate GitHub link", async () => {
    const dispatched: Array<[string, object]> = []
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={region}
          sessions={sessions}
          frame={null}
          dispatch={async (command, input) => {
            dispatched.push([command, input])
            return {}
          }}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("Stack #40 · 2 PRs")).toBeDefined()
    expect(view.getByText("on #40")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
    const links = view.getAllByRole("link", { name: "GitHub ↗" })
    expect(links[1]?.getAttribute("href")).toBe(
      "https://github.com/brianjmeier/michiadas/pull/42",
    )
    fireEvent.click(view.getAllByRole("button", { name: "Review" })[1]!)
    expect(dispatched).toEqual([["review", { number: 42 }]])
    await waitFor(() =>
      expect(
        view.getAllByRole("button", { name: "Review" })[1]?.hasAttribute(
          "disabled",
        ),
      ).toBe(false),
    )
  })

  test("shows the approved empty state", () => {
    const empty = { ...context, draw: { pullRequests: [] }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={{ pullRequests: [] }}
          sessions={[]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No pull requests waiting for review.")).toBeDefined()
  })

  test("keeps Review pending through dispatch and prints its failure", async () => {
    let reject!: (failure: Error) => void
    const pending = new Promise<object>((_, fail) => {
      reject = fail
    })
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={region}
          sessions={sessions}
          frame={null}
          dispatch={() => pending}
        />
      </TendViewProvider>,
    )

    const button = view.getAllByRole("button", { name: "Review" })[1]!
    fireEvent.click(button)
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    reject(new Error("review failed"))
    expect((await view.findByRole("alert")).textContent).toBe("review failed")
    expect(button.hasAttribute("disabled")).toBe(false)
  })

  test("keeps crowded reviewer actions in visual and keyboard order", () => {
    const view = render(
      <TendViewProvider
        runtime={{ context, titleId: "reviewers-title", affordances }}
      >
        <PrReviewersView
          draw={region}
          sessions={sessions}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )
    const card = view.getByText("#42 · Top").closest(".session-card")
    expect(card?.querySelector(".session-card__trailing")).not.toBeNull()
    const focusOrder = Array.from(
      card?.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>(
        "button:not([disabled]), a[href]",
      ) ?? [],
    ).map((element) => element.getAttribute("aria-label") ?? element.textContent)
    expect(focusOrder).toEqual([
      "Open #42 · Top",
      "Review",
      "GitHub ↗",
      "Rename #42 · Top",
      "Archive #42 · Top",
      "Kill #42 · Top",
    ])
  })

  test("does not stack a fork branch that collides with a base branch name", () => {
    const pullRequests = [
      {
        ...region.pullRequests[0]!,
        number: 39,
        headRefName: "main",
        baseRefName: "main",
        isCrossRepository: true,
      },
      {
        ...region.pullRequests[1]!,
        number: 40,
        headRefName: "feature",
        baseRefName: "main",
        isCrossRepository: false,
      },
    ]
    const isolatedSessions = pullRequests.map((pullRequest) => ({
      ...sessions[0]!,
      id: `review-${pullRequest.number}`,
      displayName: `#${pullRequest.number} · ${pullRequest.title}`,
    }))
    const isolatedContext = {
      ...context,
      draw: { pullRequests },
      sessions: isolatedSessions,
    }
    const view = render(
      <TendViewProvider runtime={{ context: isolatedContext, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={{ pullRequests }}
          sessions={isolatedSessions}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.queryByText("Stack #39 · 2 PRs")).toBeNull()
  })
})
