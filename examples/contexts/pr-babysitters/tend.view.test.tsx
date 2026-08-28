import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import {
  TendViewProvider,
  type RegionProps,
  type TendBoardContext,
} from "tend/ui"

import PrBabysittersView from "./tend.view"
import type { BabysitterCard, BabysitterRegion } from "./types"

afterEach(cleanup)

const region: BabysitterRegion = {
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

const sessions: RegionProps<
  BabysitterRegion,
  BabysitterCard
>["sessions"] = region.pullRequests.map(
  (pullRequest) => ({
    id: `session-${pullRequest.number}`,
    displayName: `#${pullRequest.number} · ${pullRequest.title}`,
    alive: true,
    machine: "local",
    terminal: "zellij",
    mail: { revision: 0, count: 0 },
    card: {
      context:
        pullRequest.number === 42
          ? {
              title: "babysitting",
              chips: ["#42", "CI failing", "test"],
              tone: "critical",
            }
          : { title: "babysitting", chips: ["#40"] },
      agent: null,
    },
  }),
)

const context: TendBoardContext = {
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 0,
  draw: region,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
}

describe("the PR Babysitters view", () => {
  test("draws every authored pull request before any session exists", () => {
    const empty = { ...context, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={region}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByRole("button", { name: /Stack #40/ })).toBeDefined()
    expect(view.getByText("Top")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
    expect(view.getAllByRole("button", { name: "Babysit" })).toHaveLength(2)
    expect(
      view.getAllByRole("link", { name: "GitHub" })[1]?.getAttribute("href"),
    ).toBe("https://github.com/brianjmeier/michiadas/pull/42")
  })

  test("Babysit dispatches for the pull request it sits under", async () => {
    const dispatched: Array<[string, object]> = []
    const empty = { ...context, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "babysitters-title" }}>
        <PrBabysittersView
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

    fireEvent.click(view.getAllByRole("button", { name: "Babysit" })[1]!)
    expect(dispatched).toEqual([["babysit", { number: 42 }]])
    await waitFor(() =>
      expect(
        view.getAllByRole("button", { name: "Babysit" })[1]?.hasAttribute("disabled"),
      ).toBe(false),
    )
  })

  test("keeps Babysit pending through dispatch and prints its failure", async () => {
    let reject!: (failure: Error) => void
    const pending = new Promise<object>((_, fail) => {
      reject = fail
    })
    const empty = { ...context, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={region}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={() => pending}
        />
      </TendViewProvider>,
    )

    const button = view.getAllByRole("button", { name: "Babysit" })[1]!
    fireEvent.click(button)
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    reject(new Error("Pull request #42 is no longer open."))
    expect((await view.findByRole("alert")).textContent).toBe(
      "Pull request #42 is no longer open.",
    )
    expect(button.hasAttribute("disabled")).toBe(false)
  })

  test("a started pull request wears its session card instead of the call to action", () => {
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={region}
          sessions={[...sessions]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByRole("button", { name: /Stack #40/ })).toBeDefined()
    expect(view.getByText("on #40")).toBeDefined()
    expect(view.queryByRole("button", { name: "Babysit" })).toBeNull()
    expect(view.getByText("#42 · Top")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
  })

  test("shows the approved empty state", () => {
    const empty = { ...context, draw: { pullRequests: [] }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={{ pullRequests: [] }}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No open pull requests you authored.")).toBeDefined()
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
    ]
    const treeContext = { ...context, draw: { pullRequests: tree }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: treeContext, titleId: "babysitters-title" }}>
        <PrBabysittersView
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
       fork folds into a nested stack in place. Its side starts sealed —
       navigation, not a second stack — and deals open on its own. */
    const labels = Array.from(
      view.container.querySelectorAll(".section-label"),
    ).map((label) => label.textContent)
    expect(labels).toEqual(["Stack #40", "#43"])
    expect(view.getByText("Fork").closest("[inert]")).not.toBeNull()
    expect(view.getByText("Fork top").closest("[inert]")).not.toBeNull()
    const forkPlate = view.getByRole("button", { name: "Unstack #43" })
    expect(forkPlate.textContent).toContain("2")
    fireEvent.click(forkPlate)
    expect(view.getByText("Fork top").closest("[inert]")).toBeNull()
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
    const isolatedContext = {
      ...context,
      draw: { pullRequests },
      sessions: [],
    }
    const view = render(
      <TendViewProvider runtime={{ context: isolatedContext, titleId: "babysitters-title" }}>
        <PrBabysittersView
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
