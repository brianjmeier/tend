import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@ui/test-support/render"
import { TendViewProvider, type RegionProps, type TendBoardStation } from "tend/kit"

import PrReviewersView from "./tend.view"
import type { PullRequest, ReviewerCard, ReviewerRegion } from "./types"

afterEach(cleanup)

const pr = (number: number, title: string, head: string): PullRequest => ({
  number,
  title,
  url: `https://github.com/o/r/pull/${number}`,
  state: "OPEN",
  headRefName: head,
  baseRefName: "main",
  isCrossRepository: false,
  checks: { state: "running", failing: [] },
})

const station = (sessions: TendBoardStation["sessions"] = []): TendBoardStation => ({
  id: "pr-reviewers",
  title: "PR Reviewers",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})

const stage = { key: null, open: () => {}, close: () => {} }
const mount = (draw: ReviewerRegion | null, sessions: TendBoardStation["sessions"] = [], dispatch: (action: string, input: object) => Promise<object> = async () => ({})) =>
  render(
    <TendViewProvider runtime={{ station: station(sessions), titleId: "prs-title", now: 0 }}>
      <PrReviewersView draw={draw} sessions={[...sessions] as RegionProps<ReviewerRegion, ReviewerCard>["sessions"]} frame={null} stage={stage} dispatch={dispatch} />
    </TendViewProvider>,
  )

describe("the PR Reviewers view", () => {
  test("shows CI, Review and a GitHub link before any session; Review dispatches its number", () => {
    const dispatched: Array<[string, object]> = []
    const view = mount({ pullRequests: [pr(7, "a review", "feat/review")] }, [], async (action, input) => (dispatched.push([action, input]), {}))
    expect(view.container.querySelector("[data-pr='7']")?.textContent).toContain("CI running")
    expect(view.getByRole("link", { name: "#7 on GitHub" }).getAttribute("href")).toBe("https://github.com/o/r/pull/7")
    fireEvent.click(view.getByRole("button", { name: "Review" }))
    expect(dispatched).toEqual([["review", { number: 7 }]])
  })

  test("a reviewed pull request wears its session's state instead of the call to action", () => {
    const session = { id: "s7", callsign: "called-s7", identityRevision: 0, displayName: "#7 · a review", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: { title: "reviewing" as const, key: "7" }, agent: null }, conversation: { program: "pi", status: "running" as const, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }
    const view = mount({ pullRequests: [pr(7, "a review", "feat/review")] }, [session])
    expect(view.queryByRole("button", { name: "Review" })).toBeNull()
    expect(view.container.querySelector("[data-pr='7']")?.textContent).toContain("working")
  })

  test("shows the empty state", () => {
    expect(mount({ pullRequests: [] }).getByText("No pull requests waiting for review")).toBeDefined()
  })
})
