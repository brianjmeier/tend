import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Act } from "../../../../../../packages/view/src/index"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Path steps through the gardens around the one in view, from Home in, each pressed to go there, and leaves out the garden in view", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Path("Where you are")])', fixture(), at("t-quiet-heron"))
  const path = within(view.getByRole("navigation", { name: "Where you are" }))
  expect(path.getAllByRole("button").map((step) => [step.textContent, step.querySelector("svg")!.dataset.glyph])).toEqual([
    ["Home", "home"],
    ["Moss", "sprout"],
  ])
  fireEvent.click(path.getByRole("button", { name: "Moss" }))
  fireEvent.click(path.getByRole("button", { name: "Home" }))
  const moss: Act = { kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } }
  expect(seen.acts).toEqual([moss, { kind: "open", subject: { kind: "home" } }])
})

test("a Path marks each step's glyph in its Tendy's role colour, the colour its sidebar row is marked with", () => {
  const data = fixture()
  const { view } = drawnLiveAt('root = Stack("stack", [Path("Where you are"), Gardens("Gardens")])', data, at("t-quiet-heron"))
  const steps = within(view.getByRole("navigation", { name: "Where you are" })).getAllByRole("button")
  const colour = (element: Element | null): string | null => element?.className.match(/text-(role-\d-(?:mark|scarf)|home-mark)/)?.[1] ?? null
  const stepColour = (step: HTMLElement): string | null => colour(step.closest("[class*='[&_svg]:text-']"))
  const rowColour = (id: string): string | null => colour(view.container.querySelector(`[data-garden="${id}"] [class*="text-"]:has(svg)`))
  const home = data.tendies.find((one) => one.parent === null)!.id
  expect(steps.map(stepColour)).toEqual([rowColour(home), rowColour("t-moss")])
  expect(new Set(steps.map(stepColour)).size).toBe(2)
})

test("at Home nothing is around, so a Path is not drawn at all, for the eye or a screen reader", () => {
  const { view } = drawnLive('root = Stack("stack", [Path("Where you are")])', fixture())
  expect([view.queryByRole("navigation", { name: "Where you are", hidden: true }), view.container.textContent]).toEqual([null, ""])
})

test("a Path draws a chevron only between two names, never after the last", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Path("Where you are")])', fixture(), at("t-quiet-heron"))
  const path = view.getByRole("navigation", { name: "Where you are" })
  expect(Array.from(path.children).map((child) => child.querySelector("button")?.textContent ?? "›")).toEqual(["Home", "›", "Moss"])
})
