import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Act } from "../../../../../../packages/view/src/index"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Path steps from Home to the garden in view, each step pressed to go there", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Path("Where you are")])', fixture(), at("t-quiet-heron"))
  const path = within(view.getByRole("navigation", { name: "Where you are" }))
  expect(path.getAllByRole("button").map((step) => [step.textContent, step.querySelector("svg")!.dataset.glyph])).toEqual([
    ["Home", "home"],
    ["moss", "sprout"],
    ["quiet heron", "sprout"],
  ])
  expect(path.getByRole("button", { name: "quiet heron" }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(path.getByRole("button", { name: "moss" }))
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
  expect(steps.map(stepColour)).toEqual([rowColour(home), rowColour("t-moss"), rowColour("t-quiet-heron")])
  expect(new Set(steps.map(stepColour)).size).toBe(3)
})

test("where the Shell is narrow a Path shows only where you are: the steps before it and their marks fold away", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Path("Where you are")])', fixture(), at("t-quiet-heron"))
  const path = view.getByRole("navigation", { name: "Where you are" })
  const folds = [...path.children].map((child) => child.className.includes("@max-[720px]/shell:hidden"))
  expect(folds).toEqual([true, true, true, true, false])
})
