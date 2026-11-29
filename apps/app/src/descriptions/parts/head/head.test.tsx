import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

const LINDEN = at("t-tidal-wren")

const stripIn = (container: HTMLElement): HTMLElement => container.querySelector<HTMLElement>("[data-garden-strip]")!

test("a Head names the garden in view, its Tendy's role and machine, and holds what is put beside it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([Text("Beside")])])', fixture(), at("t-ember"))
  expect(view.getByRole("heading", { level: 1, name: "Poppy" })).toBeTruthy()
  expect(view.getByText("Fixer")).toBeTruthy()
  expect(view.getByText(/devbox/)).toBeTruthy()
  expect(view.getByText("Beside")).toBeTruthy()
})

test("a Head is one strip: back, the gardens around it, then its name, role and machine, and what is put beside it at its end", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([Text("Beside")])])', fixture(), LINDEN)
  const strip = stripIn(view.container)
  const inside = within(strip)
  const order = [inside.getByRole("button", { name: /^Out/ }), inside.getByRole("navigation", { name: "Where you are" }), inside.getByRole("heading", { level: 1 }), strip.querySelector("[data-role-chip]")!, inside.getByText(/^on /), inside.getByText("Beside")]
  expect({
    strips: view.container.querySelectorAll("[data-garden-strip]").length,
    path: [...inside.getByRole("navigation", { name: "Where you are" }).querySelectorAll("button")].map((step) => step.textContent),
    name: inside.getByRole("heading", { level: 1 }).textContent,
    inOrder: order.every((one, index) => index === 0 || order[index - 1]!.compareDocumentPosition(one) === Node.DOCUMENT_POSITION_FOLLOWING),
  }).toEqual({ strips: 1, path: ["Home", "Moss"], name: "Linden", inOrder: true })
})

test("Out in the strip steps out to the garden around this one, and a step of the path goes there", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), LINDEN)
  const strip = within(stripIn(view.container))
  fireEvent.click(strip.getByRole("button", { name: /^Out/ }))
  fireEvent.click(within(strip.getByRole("navigation", { name: "Where you are" })).getByRole("button", { name: "Home" }))
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } },
    { kind: "open", subject: { kind: "home" } },
  ])
})

test("at Home the strip is named Home with its Tendy beside, and has no back and no path", () => {
  const { view } = drawnLive('root = Stack("stack", [Head([])])', fixture())
  const strip = within(stripIn(view.container))
  expect([strip.getByRole("heading", { level: 1 }).textContent, strip.getAllByText("Juniper").length, strip.queryByRole("button", { name: /^Out/ }), strip.queryByRole("navigation", { name: "Where you are" })]).toEqual(["Home", 1, null, null])
})

test("the strip's name is drawn at the pane title's size, not the big garden title", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), at("t-ember"))
  const classes = view.getByRole("heading", { level: 1, name: "Poppy" }).className.split(" ")
  expect([classes.includes("text-pane-title"), classes.includes("text-garden-title")]).toEqual([true, false])
})

test("the strip wraps onto a second line rather than cutting a word, and draws no state or standing line", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), LINDEN)
  const strip = stripIn(view.container)
  const cut = [strip, ...strip.querySelectorAll<HTMLElement>("*")].filter((one) => /\b(truncate|text-ellipsis|line-clamp-\d)\b/.test(one.getAttribute("class") ?? ""))
  expect([strip.className.split(" ").includes("flex-wrap"), cut.length, within(strip).queryByText(/^Working/)]).toEqual([true, 0, null])
})

test("the strip names the folder the garden works in after its role and machine, and where it comes from, and leaves out the name its title already says", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', fixture(), at("t-ember"))
  expect(view.container.querySelector("[data-repository-shown]")!.textContent).toBe("/Users/you/code/shelf from Home")
  expect(within(stripIn(view.container)).getAllByText("Poppy").length).toBe(1)
  expect(view.container.querySelector("[data-repository-line]")).toBeNull()
})

test("with no repository chosen the strip says so in words, not a bare none chosen", () => {
  const data = fixture()
  const none = { ...data, repositories: data.repositories.map((one) => (one.garden === at("t-ember") ? { ...one, repository: "" } : one)) }
  const { view } = drawnLiveAt('root = Stack("stack", [Head([])])', none, at("t-ember"))
  expect(view.container.querySelector("[data-repository-shown]")!.textContent).toBe("No repository chosen")
})
