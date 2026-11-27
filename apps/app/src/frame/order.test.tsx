import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { fixture } from "../../../../packages/view/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"
import { frameFor } from "./frame"
import { WINDOW_REACH } from "../kit/offered"

const FRAME = frameFor(WINDOW_REACH.offered)

afterEach(cleanup)

const wordOf = (one: Element): string => {
  const copy = one.cloneNode(true) as Element
  for (const hint of copy.querySelectorAll("kbd")) hint.remove()
  return (copy.textContent ?? "").trim()
}

const pressesIn = (bar: Element): string[] =>
  [...bar.querySelectorAll("[data-talk-field], button, [data-stop-seat]")].filter((one) => one.closest("nav, [data-talk-field]") === null || one.hasAttribute("data-talk-field")).map(wordOf)

test("the frame's top bar holds Next, Out and Jump in that order after the path, and its foot holds the talk field, Start a Tendy and Stop in that order", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const top = view.container.querySelector('[data-bar="top"]')
  const foot = [...view.container.querySelectorAll('[data-bar="foot"]')].find((bar) => bar.closest("nav") === null)
  if (top === null || foot === undefined) throw new Error("the frame has both bars")
  expect(pressesIn(top)).toEqual(["Next that needs you", "Out", "Jump"])
  expect(pressesIn(foot)).toEqual(["Say something to moss", "Start a Tendy", "Stop t-moss"])
})
