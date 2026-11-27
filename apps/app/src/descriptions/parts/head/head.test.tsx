import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Head names the garden in view, its Tendy's role and machine, and holds what is put beside it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([Text("Beside")])])', fixture(), at("t-ember"))
  expect(view.getByRole("heading", { level: 1, name: "Poppy" })).toBeTruthy()
  expect(view.getByText("Fixer")).toBeTruthy()
  expect(view.getByText(/devbox/)).toBeTruthy()
  expect(view.getByText("Beside")).toBeTruthy()
})

test("at Home the Head is named Home", () => {
  const { view } = drawnLive('root = Stack("stack", [Head([])])', fixture())
  expect(view.getByRole("heading", { level: 1, name: "Home" })).toBeTruthy()
})

test("the Head's title is drawn at the garden title's size, the one Settings' title shares", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), at("t-ember"))
  expect(view.getByRole("heading", { level: 1, name: "Poppy" }).className.split(" ")).toContain("text-garden-title")
})

test("the Head's quiet line names the folder the garden works in after its role and machine, and where it comes from, and leaves out the name its title already says", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), at("t-ember"))
  const quiet = view.container.querySelector("header p")!
  expect(quiet.textContent).toBe("Fixeron devbox/Users/you/code/shelf from Home")
  expect(view.container.querySelector("[data-repository-line]")).toBeNull()
})

test("with no repository chosen the Head's quiet line says so in words, not a bare none chosen", () => {
  const data = fixture()
  const none = { ...data, repositories: data.repositories.map((one) => (one.garden === at("t-ember") ? { ...one, repository: "" } : one)) }
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', none, at("t-ember"))
  expect(view.container.querySelector("header p")!.textContent).toBe("Fixeron devboxNo repository chosen")
})
