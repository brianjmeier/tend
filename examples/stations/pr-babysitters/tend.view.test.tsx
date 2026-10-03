import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@ui/test-support/render"
import { TendViewProvider, type TendBoardStation } from "tend/kit"

import PrBabysittersView from "./tend.view"
import type { BabysitterRegion, PullRequest } from "./types"

afterEach(cleanup)

const pr = (number: number, title: string, head: string, base = "main", checks: PullRequest["checks"] = { state: "passing", failing: [] }): PullRequest => ({
  number,
  title,
  url: `https://github.com/o/r/pull/${number}`,
  state: "OPEN",
  headRefName: head,
  baseRefName: base,
  isCrossRepository: false,
  checks,
})

const station = (sessions: TendBoardStation["sessions"] = []): TendBoardStation => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const stage = { key: null, open: () => {}, close: () => {} }
const mount = (draw: BabysitterRegion | null, dispatch: (action: string, input: object) => Promise<object> = async () => ({})) =>
  render(
    <TendViewProvider runtime={{ station: station(), titleId: "prs-title", now: 0 }}>
      <PrBabysittersView draw={draw} sessions={[]} frame={null} stage={stage} dispatch={dispatch} />
    </TendViewProvider>,
  )

describe("the PR Babysitters view", () => {
  test("draws every authored pull request before any session exists; a failing CI is said", () => {
    const view = mount({ pullRequests: [pr(15, "registro auth", "feat/auth"), pr(16, "wheel focus", "feat/wheel", "main", { state: "failing", failing: ["lint"] })] })
    expect(view.getByText("registro auth")).toBeDefined()
    expect(view.container.querySelector("[data-pr='16']")?.textContent).toContain("CI failing · lint")
    expect(view.getAllByRole("button", { name: "Babysit" })).toHaveLength(2)
  })

  test("Babysit dispatches for the pull request it sits under, and prints its failure", async () => {
    const dispatched: Array<[string, object]> = []
    const view = mount({ pullRequests: [pr(15, "registro auth", "feat/auth")] }, async (action, input) => {
      dispatched.push([action, input])
      throw new Error("gh said no")
    })
    fireEvent.click(view.getByRole("button", { name: "Babysit" }))
    expect(dispatched).toEqual([["babysit", { number: 15 }]])
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("gh said no"))
  })

  test("shows the empty state", () => {
    expect(mount({ pullRequests: [] }).getByText("No open pull requests you authored")).toBeDefined()
    cleanup()
    expect(mount(null).getByText("No open pull requests you authored")).toBeDefined()
  })

  test("a branching tree becomes stacks: the child indents under its base", () => {
    const view = mount({ pullRequests: [pr(1, "base", "feat/a"), pr(2, "on a", "feat/b", "feat/a")] })
    expect(view.container.querySelector("[data-pr='2']")?.getAttribute("data-depth")).toBe("1")
  })
})
