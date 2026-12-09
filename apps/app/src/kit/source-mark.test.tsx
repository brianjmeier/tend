import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { Marked, MarkedOrBare, Trailed } from "./source-mark"

afterEach(cleanup)

test("a source mark says where the value comes from, and offers no press of its own", () => {
  const view = render(<Marked mark={{ words: "as Home", tone: "plain" }}>{null}</Marked>)
  expect([view.getByText("as Home") !== null, view.queryByRole("button")]).toEqual([true, null])
})

test("a source mark is a chip whose tone sets its colours: accent for a value set here, plain for one from elsewhere", () => {
  const view = render(
    <>
      <Marked mark={{ words: "set here", tone: "accent" }}>{null}</Marked>
      <Marked mark={{ words: "as Home", tone: "plain" }}>{null}</Marked>
    </>,
  )
  const chip = (words: string): readonly string[] => view.getByText(words).className.split(" ")
  const colours = (words: string): readonly string[] => chip(words).filter((one) => one.startsWith("bg-") || one.startsWith("text-accent") || one === "text-muted")
  expect([colours("set here"), colours("as Home"), chip("set here").includes("rounded-chip"), chip("as Home").includes("text-fact")]).toEqual([["bg-accent-wash", "text-accent-text"], ["bg-control", "text-muted"], true, true])
})

test("a source mark's chip has the line box of the fact voice at normal leading, so it is as tall as the design's", () => {
  const view = render(<Marked mark={{ words: "as Home", tone: "plain" }}>{null}</Marked>)
  expect(view.getByText("as Home").className.split(" ").filter((one) => one === "text-fact" || one.startsWith("leading-"))).toEqual(["text-fact", "leading-normal"])
})

test("a marked control holds the chip first, so the two stay on one line", () => {
  const view = render(
    <MarkedOrBare mark={{ words: "set here", tone: "accent" }}>
      <button type="button">Remove</button>
    </MarkedOrBare>,
  )
  const mark = view.container.querySelector("[data-source-mark]")!
  expect([mark.firstElementChild?.textContent, mark.contains(view.getByRole("button", { name: "Remove" })), mark.className.split(" ").includes("flex-wrap")]).toEqual(["set here", true, false])
})

test("with nothing to say, a control and a label are drawn bare", () => {
  const view = render(
    <>
      <MarkedOrBare mark={null}>
        <button type="button">Remove</button>
      </MarkedOrBare>
      <Trailed mark={null}>Sound</Trailed>
    </>,
  )
  expect([view.container.querySelector("[data-source-mark]"), view.container.textContent]).toEqual([null, "RemoveSound"])
})

test("a trailed label has its chip after its last word", () => {
  const view = render(<Trailed mark={{ words: "as Home", tone: "plain" }}>Sound</Trailed>)
  expect(view.container.textContent).toBe("Soundas Home")
})
