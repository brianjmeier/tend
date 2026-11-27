import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("Gardens lists Home and the gardens in it, marks the one in view, and a press steps in", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Gardens("Gardens")])', fixture())
  const tree = within(view.getByRole("list", { name: "Gardens" }))
  expect(tree.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBe("page")
  expect(tree.getByRole("button", { name: /^fern/ })).toBeTruthy()
  expect(tree.queryByRole("button", { name: /^ember/ })).toBeNull()
  fireEvent.click(tree.getByRole("button", { name: /^fern/ }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: at("t-fern") } }])
})

test("Gardens opens the gardens on the way to the one in view, and Home is opened with Home's own act", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Gardens("Gardens")])', fixture(), at("t-quiet-heron"))
  const tree = within(view.getByRole("list", { name: "Gardens" }))
  expect(tree.getByRole("button", { name: /^quiet heron/ }).getAttribute("aria-current")).toBe("page")
  expect(tree.getByRole("button", { name: /^calm moth/ })).toBeTruthy()
  expect(tree.getByRole("button", { name: /^tidal wren/ })).toBeTruthy()
  fireEvent.click(tree.getByRole("button", { name: "Home" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "home" } }])
})

test("a garden out of view with something waiting inside carries a mark, and the one in view and those around it do not", () => {
  const atHome = within(drawnLive('root = Stack("stack", [Gardens("Gardens")])', fixture()).view.getByRole("list", { name: "Gardens" }))
  expect(atHome.getByRole("button", { name: "moss" })).toBeTruthy()
  cleanup()
  const away = within(drawnLiveAt('root = Stack("stack", [Gardens("Gardens")])', fixture(), at("t-fern")).view.getByRole("list", { name: "Gardens" }))
  expect(away.getByRole("button", { name: "moss, waits on you" })).toBeTruthy()
  expect(away.getByRole("button", { name: "fern" })).toBeTruthy()
})
