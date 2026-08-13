/**
 * The shared GitHub policy, tested where it now lives: rendered inside a
 * region with the runtime the app lends it, and read off the screen. It is
 * ordinary template-side source, so it is tested the way a context's own
 * view is — through `tend/ui`'s provider, never through the app.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"
import {
  TendViewProvider,
  type TendCanvasContext,
  type TendCanvasSession,
} from "tend/ui"

import { PullRequestStack, type PullRequest } from "./pull-request-stack"

afterEach(cleanup)

const aSession = (id: string, displayName: string): TendCanvasSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const aContext = (
  overrides: Partial<TendCanvasContext> = {},
): TendCanvasContext => ({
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

const inRegion = (children: ReactNode, context: TendCanvasContext) =>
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
    const babysitter: TendCanvasSession = {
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
        .querySelector(".card-stack__fire--critical"),
    ).not.toBeNull()
  })
})
