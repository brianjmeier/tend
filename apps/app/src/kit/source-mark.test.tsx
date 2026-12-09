import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { SourceMark } from "./source-mark"

afterEach(cleanup)

test("a source mark says where the value comes from, and offers no press of its own", () => {
  const view = render(<SourceMark mark={{ words: "as Home", tone: "plain" }} />)
  expect([view.getByText("as Home") !== null, view.queryByRole("button")]).toEqual([true, null])
})

test("a source mark is a chip whose tone sets its colours: accent for a value set here, plain for one from elsewhere", () => {
  const view = render(
    <>
      <SourceMark mark={{ words: "set here", tone: "accent" }} />
      <SourceMark mark={{ words: "as Home", tone: "plain" }} />
    </>,
  )
  const chip = (words: string): readonly string[] => view.getByText(words).className.split(" ")
  const colours = (words: string): readonly string[] => chip(words).filter((one) => one.startsWith("bg-") || one.startsWith("text-accent") || one === "text-muted")
  expect([colours("set here"), colours("as Home"), chip("set here").includes("rounded-chip"), chip("as Home").includes("text-fact")]).toEqual([["bg-accent-wash", "text-accent-text"], ["bg-control", "text-muted"], true, true])
})
