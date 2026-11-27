import "../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { fixture, linkDownFixture } from "../../../../../packages/view/src/fake"
import { drawnFrom } from "./seen"
import { drawnLive } from "./seen-live"

afterEach(cleanup)

const classOf = (root: HTMLElement, selector: string): string => root.querySelector(selector)?.getAttribute("class") ?? `nothing at ${selector}`

const classesOf = (root: HTMLElement, selector: string): readonly string[] => [...root.querySelectorAll(selector)].map((element) => element.getAttribute("class") ?? "")

const generic = () => {
  const { container } = drawnFrom('root = Stack("stack", [Card([Title("A")]), Press("Go", "check", @Do("go")), Badge("Plain", "plain"), Badge("Good", "good"), Meter("1 of 2", 1, 2)])')
  const look = {
    card: classOf(container, "article"),
    title: classOf(container, "article h2"),
    press: classOf(container, "button"),
    plain: classesOf(container, "span").find((one) => one.includes("bg-paper-deep")) ?? "no plain badge",
    good: classesOf(container, "span").find((one) => one.includes("bg-green-wash")) ?? "no good badge",
    meter: classOf(container, '[role="progressbar"]'),
  }
  cleanup()
  return look
}

const pressLooks = (root: HTMLElement, words: readonly string[]): readonly string[] =>
  words.map((word) => [...root.querySelectorAll("button")].find((button) => button.textContent === word)?.getAttribute("class") ?? `no press ${word}`)

test("a Plot is the kit's Card holding a Press that steps in", () => {
  const look = generic()
  const { container } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', fixture()).view
  expect([classOf(container, "article"), ...pressLooks(container, ["Step in"])]).toEqual([look.card, look.press])
})

test("a garden's name in a Plot is one step above the UI size and a Piece's name is the UI size, each clamped, and both below a Title", () => {
  const { container } = drawnLive('root = Stack("stack", [Plot("t-moss", []), Piece("Rate limiter per endpoint", "t-reed", "Written.", "", 0, 0, [])])', fixture()).view
  const [plot, piece] = [...container.querySelectorAll("article h3")].map((heading) => heading.className)
  expect([plot?.includes("text-pane-title"), plot?.includes("line-clamp-2"), piece?.includes("text-ui"), piece?.includes("line-clamp-3")]).toEqual([true, true, true, true])
})

test("a Piece is the kit's Card holding a Meter for its checks and a Press that steps in", () => {
  const look = generic()
  const { container } = drawnLive('root = Stack("stack", [Piece("Rate limiter", "t-reed", "Carrying it to main.", "#482", 11, 12, [])])', fixture()).view
  expect([classOf(container, "article"), classOf(container, '[role="progressbar"]'), ...pressLooks(container, ["Step in"])]).toEqual([look.card, look.meter, look.press])
})

test("a Hold's two presses and a Need's Open are the kit's Press", () => {
  const look = generic()
  const hold = drawnLive('root = Stack("stack", [Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep")), Need("ask-cap")])', fixture()).view.container
  expect(pressLooks(hold, ["Let it go ahead", "Keep it held", "Open"])).toEqual([look.press, look.press, look.press])
})

test("a Decision sits on the kit's Card, and Machines lists its rows on one with the kit's Badges", () => {
  const look = generic()
  const { container } = drawnLive('root = Stack("stack", [Decision("ask-cap"), Machines("list")])', linkDownFixture()).view
  const chips = classesOf(container, "li span").filter((one) => one.includes("rounded-chip"))
  expect([...classesOf(container, "article"), ...new Set(chips)]).toEqual([look.card, look.card, look.good, look.plain])
})

test("a Tie names the garden it leads to with the kit's plain Badge", () => {
  const look = generic()
  const { container } = drawnLive('root = Stack("stack", [Tie("waits for the cap", "t-reed")])', fixture()).view
  expect(classOf(container, "button span span")).toEqual(look.plain)
})
