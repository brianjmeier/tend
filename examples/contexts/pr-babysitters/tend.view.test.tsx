import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import {
  TendViewProvider,
  type RegionProps,
  type TendCanvasContext,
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
    card: {
      context:
        pullRequest.number === 42
          ? { chips: ["#42", "CI failing", "test"], tone: "critical" }
          : { chips: ["#40"] },
      agent: null,
    },
  }),
)

const context: TendCanvasContext = {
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
  test("reads a dependent pull request as a stack and leaves CI on its card", () => {
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={region}
          sessions={[...sessions]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("Stack #40 · 2 PRs")).toBeDefined()
    expect(view.getByText("on #40")).toBeDefined()
    expect(view.getByText("CI failing").closest(".session-card--critical")).not.toBeNull()
    expect(view.getByText("test").className).toContain("tend-chip")
  })

  test("shows the approved empty state", () => {
    const empty = { ...context, draw: { pullRequests: [] }, sessions: [] }
    const view = render(
      <TendViewProvider runtime={{ context: empty, titleId: "babysitters-title" }}>
        <PrBabysittersView
          draw={{ pullRequests: [] }}
          sessions={[]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No watched pull requests.")).toBeDefined()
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
      id: `session-${pullRequest.number}`,
      displayName: `#${pullRequest.number} · ${pullRequest.title}`,
    }))
    const isolatedContext = {
      ...context,
      draw: { pullRequests },
      sessions: isolatedSessions,
    }
    const view = render(
      <TendViewProvider runtime={{ context: isolatedContext, titleId: "babysitters-title" }}>
        <PrBabysittersView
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
