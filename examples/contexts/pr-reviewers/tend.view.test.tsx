import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import {
  TendViewProvider,
  type RegionProps,
  type SessionAffordances,
  type TendBoardContext,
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
    mail: { revision: 0, count: 0 },
    card: { context: { title: "reviewing", chips: ["#40"] }, agent: null },
  },
  {
    id: "review-42",
    displayName: "#42 · Top",
    alive: true,
    machine: "local",
    terminal: "zellij",
    mail: { revision: 0, count: 0 },
    card: {
      context: {
        title: "reviewing",
        chips: ["#42", "CI failing", "test"],
        tone: "critical",
      },
      agent: null,
    },
  },
]

const context: TendBoardContext = {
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
  messages: async (_session, afterRevision) => ({
    messages: [],
    nextRevision: afterRevision,
  }),
  send: async () => {},
  onPointerDown: () => {},
  isDragging: () => false,
  failureFor: () => undefined,
}

describe("the PR Reviewers view", () => {
  test("shows stacks, CI, Review, and a separate GitHub link before any session", async () => {
    const dispatched: Array<[string, object]> = []
    const empty = { ...context, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={region}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async (action, input) => {
            dispatched.push([action, input])
            return {}
          }}
        />
      </TendViewProvider>,
    )

    const stackArrow = view.getByRole("button", { name: "Stack #40" })
    expect(stackArrow.getAttribute("aria-expanded")).toBe("true")
    expect(view.getByText("on #40")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
    const links = view.getAllByRole("link", { name: "GitHub" })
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

    /* Pressing the stack flat leaves the count and the fire speaking. */
    fireEvent.click(stackArrow)
    const pressed = view.getByRole("button", { name: "Unstack #40" })
    expect(pressed.textContent).toContain("2")
    expect(pressed.querySelector(".tend-fire--critical")).not.toBeNull()
  })

  test("a reviewed pull request wears its session card instead of the call to action", () => {
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={region}
          sessions={sessions}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.queryByRole("button", { name: "Review" })).toBeNull()
    expect(view.getByText("#42 · Top")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
  })

  test("shows the approved empty state", () => {
    const empty = { ...context, draw: { pullRequests: [] }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={{ pullRequests: [] }}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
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
    const empty = { ...context, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={region}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={() => pending}
        />
      </TendViewProvider>,
    )

    const button = view.getAllByRole("button", { name: "Review" })[1]!
    fireEvent.click(button)
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    reject(new Error("Pull request #42 is no longer open."))
    expect((await view.findByRole("alert")).textContent).toBe(
      "Pull request #42 is no longer open.",
    )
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
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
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
      "GitHub",
      "Rename #42 · Top",
      "Archive #42 · Top",
      "Kill #42 · Top",
    ])
  })

  test("a branching tree becomes multiple stacks — a fork can't share one", () => {
    const tree = [
      region.pullRequests[0]!,
      region.pullRequests[1]!,
      {
        ...region.pullRequests[0]!,
        number: 43,
        title: "Fork",
        headRefName: "fork",
        baseRefName: "base",
      },
      {
        ...region.pullRequests[0]!,
        number: 44,
        title: "Fork top",
        headRefName: "fork-top",
        baseRefName: "fork",
      },
      {
        ...region.pullRequests[1]!,
        number: 45,
        title: "Trunk top",
        headRefName: "trunk-top",
        baseRefName: "top",
        checks: { state: "passing" as const, failing: [] },
      },
    ]
    const treeContext = { ...context, draw: { pullRequests: tree }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: treeContext, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={{ pullRequests: tree }}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    /* One tree, one section: the lowest child carries the line on, and the
       fork folds into a nested stack in place, its plate saying #43. */
    const labels = Array.from(
      view.container.querySelectorAll(".section-label"),
    ).map((label) => label.textContent)
    expect(labels).toEqual(["Stack #40", "#43"])
    expect(
      view.getByRole("button", { name: "Stack #40" }).textContent,
    ).toContain("5")

    /* The side branch starts sealed — navigation, not a second stack. */
    expect(view.getByText("Fork").closest("[inert]")).not.toBeNull()
    expect(view.getByText("Fork top").closest("[inert]")).not.toBeNull()
    const forkPlate = view.getByRole("button", { name: "Unstack #43" })
    expect(forkPlate.textContent).toContain("2")
    /* The failing #42 lives on the trunk, not in the branch. */
    expect(forkPlate.querySelector(".tend-fire--critical")).toBeNull()

    /* Dealing the branch opens its own line: 43 on 40, then 44 on 43. */
    fireEvent.click(forkPlate)
    expect(view.getByText("Fork").closest("[inert]")).toBeNull()
    expect(view.getByText("Fork top").closest("[inert]")).toBeNull()
    const crumbs = view
      .getAllByText(/^on #/)
      .map((crumb) => crumb.textContent)
    expect(crumbs).toEqual(["on #40", "on #43", "on #40", "on #42"])

    /* Pressing the whole section flat carries the trunk's fire. */
    fireEvent.click(view.getByRole("button", { name: "Stack #40" }))
    expect(
      view
        .getByRole("button", { name: "Unstack #40" })
        .querySelector(".tend-fire--critical"),
    ).not.toBeNull()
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
    const isolatedContext = { ...context, draw: { pullRequests }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: isolatedContext, titleId: "reviewers-title" }}>
        <PrReviewersView
          draw={{ pullRequests }}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.queryByText("Stack #39 · 2 PRs")).toBeNull()
  })
})
