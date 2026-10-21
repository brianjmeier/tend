import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../packages/renderer/test-support/render"
import { TendViewProvider, type TendBoardStation } from "tend/kit"

import { PullRequestStack, stacksOf, type PullRequest } from "./pull-request-stack"

afterEach(cleanup)

const pr = (number: number, title: string, head: string, base = "main", checks: PullRequest["checks"] = { state: "passing", failing: [] }): PullRequest => ({
  number,
  title,
  url: `https://github.com/o/r/pull/${number}`,
  headRefName: head,
  baseRefName: base,
  isCrossRepository: false,
  checks,
})

const station = (sessions: TendBoardStation["sessions"] = []): TendBoardStation => ({
  id: "prs",
  title: "PRs",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})

const mount = (pullRequests: PullRequest[], sessions: TendBoardStation["sessions"] = []) =>
  render(
    <TendViewProvider runtime={{ station: station(sessions), titleId: "prs-title", now: 0 }}>
      <PullRequestStack pullRequests={pullRequests} act="babysit" cta="Babysit" empty="Nothing" dispatch={async () => ({})} />
    </TendViewProvider>,
  )

describe("the shared pull request stack", () => {
  test("a pull request built on another's head sits under it; a fork whose base collides never vanishes", () => {
    const rows = stacksOf([pr(1, "base", "feat/a"), pr(2, "on a", "feat/b", "feat/a"), pr(3, "loop", "x", "x")])
    expect(rows.map(({ pullRequest, depth }) => [pullRequest.number, depth])).toEqual([
      [1, 0],
      [2, 1],
      [3, 0],
    ])
  })

  test("the filter keeps only the pull requests that match; nothing says so and keeps the field", () => {
    const view = mount([pr(1, "Ship the parser", "feat/parser"), pr(2, "Fix the lexer", "fix/lexer")])
    const field = view.getByRole("searchbox", { name: "Filter pull requests" })
    fireEvent.input(field, { target: { value: "lexer" } })
    expect(view.container.querySelectorAll("[data-pr]").length).toBe(1)
    expect(view.getByText("Fix the lexer")).toBeDefined()
    fireEvent.input(field, { target: { value: "zzz" } })
    expect(view.getByText("No pull requests match “zzz”.")).toBeDefined()
    expect(view.getByRole("searchbox", { name: "Filter pull requests" })).toBeDefined()
  })

  test("a pull request a session works wears the session's state, not the call to action", () => {
    const session = { id: "s1", callsign: "called-s1", identityRevision: 0, displayName: "#1 · Ship the parser", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: { key: "1" }, agent: null }, conversation: { program: "pi", status: "running" as const, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }
    const view = mount([pr(1, "Ship the parser", "feat/parser"), pr(2, "Fix the lexer", "fix/lexer")], [session])
    expect(view.getAllByRole("button", { name: "Babysit" })).toHaveLength(1)
    expect(view.container.querySelector("[data-pr='1']")?.textContent).toContain("working")
  })
})
