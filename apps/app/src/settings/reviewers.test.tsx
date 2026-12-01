import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { LadderName, ProgramName, RoleId, TendyId, type TendyHosting } from "../../../../packages/protocol/src/index"
import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { Reviewers } from "./reviewers"

afterEach(cleanup)

const SEDGE = TendyId.spelled("t-still-sedge")

const HOSTING: TendyHosting = {
  displayName: "Alder",
  alive: true,
  role: RoleId.spelled("safety-reviewer"),
  pinned: null,
  ladders: [LadderName.spelled("default")],
  worktree: false,
  facts: [],
  limit: null,
  runsOn: { program: ProgramName.spelled("claude-code"), model: "opus-mid", effort: null },
  programs: [{ name: ProgramName.spelled("claude-code"), kind: "claude-code", shown: "Claude Code" }],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  interrupted: false,
}

const oneReviewer = (data: Data): Data => ({ ...data, tendies: data.tendies.filter((one) => one.id !== TendyId.spelled("t-pale-rush")) })

const drawn = (data: Data) => {
  const opened: TendyId[] = []
  const client = fakeClient({ live: [], reachable: true, stream: [], script: { "tendies.hosting": () => answered(HOSTING) } })
  const view = render(<Reviewers data={data} now={FIXTURE_NOW} call={client.call} onOpen={(tendy) => void opened.push(tendy)} />)
  return { view, opened }
}

test("Reviewers lists one row per reviewer, named for the Tendy it reviews, with where it runs, its program and model, and when it last judged", async () => {
  const { view } = drawn(oneReviewer(fixture()))
  const rows = view.getAllByRole("listitem")
  expect(rows.length).toBe(1)
  expect(rows[0]!.textContent).toContain("Fern")
  expect(rows[0]!.textContent).not.toContain("Alder")
  expect(rows[0]!.textContent).toContain("On the machine you sit at")
  expect(rows[0]!.textContent).toContain("Last judged")
  await waitFor(() => expect(rows[0]!.textContent).toContain("Claude Code\u00a0· opus-mid"))
})

test("a reviewer's press carries a glyph and opens its conversation", () => {
  const { view, opened } = drawn(oneReviewer(fixture()))
  const press = within(view.getByRole("listitem")).getByRole("button")
  expect(press.querySelector("svg")).not.toBeNull()
  fireEvent.click(press)
  expect(opened).toEqual([SEDGE])
})

test("with no reviewer, one plain line says no Tendy is reviewed now", () => {
  const data = fixture()
  const { view } = drawn({ ...data, tendies: data.tendies.filter((one) => one.helping === null) })
  expect([view.queryAllByRole("listitem").length, view.container.textContent]).toEqual([0, "No Tendy is reviewed now."])
})

test("on a narrow row a fact never breaks inside itself: where it runs, the program, the model and when it last judged each stand whole, and only the gaps after each dot break, so no line starts with a dot", async () => {
  const { view } = drawn(oneReviewer(fixture()))
  const row = view.getByRole("listitem")
  await waitFor(() => expect(row.textContent).toContain("opus-mid"))
  const facts = [...row.querySelectorAll("[data-fact]")]
  expect([facts.map((fact) => fact.textContent), facts.every((fact) => fact.classList.contains("whitespace-nowrap"))]).toEqual([["On the machine you sit at", "Claude Code", "opus-mid", expect.stringMatching(/^Last judged /)], true])
})
