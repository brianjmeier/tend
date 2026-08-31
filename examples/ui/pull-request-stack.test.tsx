/**
 * The shared GitHub policy, tested where it now lives: rendered inside a
 * region with the runtime the app lends it, and read off the screen. It is
 * ordinary template-side source, so it is tested the way a context's own
 * view is — through `tend/ui`'s provider, never through the app.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"
import {
  TendViewProvider,
  type TendBoardContext,
  type TendBoardSession,
} from "tend/ui"

import { PullRequestStack, type PullRequest } from "./pull-request-stack"

afterEach(cleanup)

const aSession = (id: string, displayName: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const aContext = (
  overrides: Partial<TendBoardContext> = {},
): TendBoardContext => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
  ...overrides,
})

const inRegion = (children: ReactNode, context: TendBoardContext) =>
  render(
    <TendViewProvider runtime={{ context, titleId: "context-title-0" }}>
      {children}
    </TendViewProvider>,
  )

const aPullRequest = (number: number, baseRefName: string): PullRequest => ({
  number,
  title: `PR #${number}`,
  url: `https://github.com/tend/tend/pull/${number}`,
  headRefName: `pr-${number}`,
  baseRefName,
  isCrossRepository: false,
  checks: { state: "passing", failing: [] },
})

describe("the shared pull request stack", () => {
  test("a PR stack's plate carries the fire its session card wears", () => {
    const babysitter: TendBoardSession = {
      ...aSession("sess-41", "#41 · babysitting"),
      card: {
        context: null,
        agent: { title: "CodeRabbit will not re-review", tone: "critical" },
      },
    }
    const view = inRegion(
      <PullRequestStack
        pullRequests={[aPullRequest(40, "main"), aPullRequest(41, "pr-40")]}
        act="babysit"
        cta="Babysit"
        empty="No open pull requests."
        dispatch={() => Promise.resolve({})}
      />,
      aContext({ sessions: [babysitter] }),
    )

    /* The card is critical although CI is green — the plate has to say the
       same thing, or stacking hides the agent that is stuck. */
    expect(
      view.container.querySelector('[data-session-id="sess-41"]')?.className,
    ).toContain("session-card--critical")
    expect(
      view
        .getByRole("button", { name: "Stack #40" })
        .querySelector(".tend-fire--critical"),
    ).not.toBeNull()
  })

  test("the filter keeps only the pull requests that match", () => {
    const view = inRegion(
      <PullRequestStack
        pullRequests={[
          { ...aPullRequest(40, "main"), title: "Add a filter field" },
          { ...aPullRequest(41, "pr-40"), title: "Fix the flaky test" },
        ]}
        act="babysit"
        cta="Babysit"
        empty="No open pull requests."
        dispatch={() => Promise.resolve({})}
      />,
      aContext(),
    )

    const field = () =>
      view.getByRole("searchbox", { name: "Filter pull requests" })

    fireEvent.input(field(), { target: { value: "filter" } })
    expect(view.queryByText("Add a filter field")).not.toBeNull()
    expect(view.queryByText("Fix the flaky test")).toBeNull()

    /* Case and the number sign are the user's business. */
    fireEvent.input(field(), { target: { value: "#41" } })
    expect(view.queryByText("Fix the flaky test")).not.toBeNull()
    expect(view.queryByText("Add a filter field")).toBeNull()

    /* Clearing the field deals the whole list again. */
    fireEvent.input(field(), { target: { value: "" } })
    expect(view.queryByText("Add a filter field")).not.toBeNull()
    expect(view.queryByText("Fix the flaky test")).not.toBeNull()
  })

  test("a filtered-out pull request keeps its session out of the tail", () => {
    const babysitter = aSession("sess-41", "#41 · babysitting")
    const view = inRegion(
      <PullRequestStack
        pullRequests={[aPullRequest(40, "main"), aPullRequest(41, "pr-40")]}
        act="babysit"
        cta="Babysit"
        empty="No open pull requests."
        dispatch={() => Promise.resolve({})}
      />,
      aContext({ sessions: [babysitter] }),
    )

    /* Unfiltered, the session stands in for its pull request. */
    expect(
      view.container.querySelector('[data-session-id="sess-41"]'),
    ).not.toBeNull()

    fireEvent.input(
      view.getByRole("searchbox", { name: "Filter pull requests" }),
      { target: { value: "main" } },
    )

    /* The tail is for sessions the draw never knew — a hidden pull request's
       session goes with it, it does not wash up unplaced. */
    expect(
      view.container.querySelector('[data-session-id="sess-41"]'),
    ).toBeNull()
    expect(view.queryByText("PR #40")).not.toBeNull()
  })

  test("a filter that matches nothing says so and keeps the field", () => {
    const view = inRegion(
      <PullRequestStack
        pullRequests={[aPullRequest(40, "main")]}
        act="babysit"
        cta="Babysit"
        empty="No open pull requests."
        dispatch={() => Promise.resolve({})}
      />,
      aContext(),
    )

    fireEvent.input(
      view.getByRole("searchbox", { name: "Filter pull requests" }),
      { target: { value: "zzz" } },
    )

    expect(
      view.getByRole("searchbox", { name: "Filter pull requests" }),
    ).toBeDefined()
    expect(view.getByText(/No pull requests match/)).toBeDefined()
    expect(view.queryByText("PR #40")).toBeNull()
  })
})
