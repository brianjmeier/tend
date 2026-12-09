import { tipSaid } from "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { fixture } from "../../../../packages/view/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"
import { printedFor } from "../shell/keys"
import { frameFor } from "../shipped/frame"
import { WINDOW_REACH } from "../kit/offered"

const FRAME = frameFor(WINDOW_REACH.offered, true)

const GARDEN_STRIP = 'root = Stack("stack", [Head([])])'

afterEach(cleanup)

const hintOf = (press: HTMLElement): string | null => press.querySelector("kbd")?.textContent ?? null

test("each of the frame's presses shows its key as the keys' one table prints it, and Out in a garden's strip shows it as a key in its tip, never a browser title: Jump and Out", async () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const frameHints = [hintOf(within(view.getByRole("navigation", { name: "Gardens" })).getByRole("button", { name: /^Jump/ }))]
  cleanup()
  const line = drawnLiveAt(GARDEN_STRIP, fixture(), TendyId.spelled("t-moss")).view
  const out = within(line.container).getByRole("button", { name: "Out" })
  fireEvent.focus(out)
  expect([...frameHints, tipSaid(await line.findByRole("tooltip")), out.hasAttribute("title")]).toEqual([
    printedFor("palette", "⌘"),
    ["Out", printedFor("out", "none")],
    false,
  ])
  expect([printedFor("talk", "none"), printedFor("next", "none")]).toEqual(["S", "T"])
})

test("on a touch screen the frame's presses show no keys, since nothing there has them", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const hints = [...view.container.querySelectorAll("kbd")].map((kbd) => kbd.parentElement!.className)
  expect(hints.length).toBeGreaterThan(0)
  expect(hints.every((held) => held.includes("touch:hidden"))).toBe(true)
})

test("the sidebar's foot draws Settings and Archive as glyphs alone, each named for a reader, and Settings says its name and key in its tip", async () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const foot = view.container.querySelector<HTMLElement>("[data-side-foot]")!
  const presses = within(foot).getAllByRole("button").map((one) => [one.getAttribute("aria-label"), one.textContent, one.querySelector("svg") !== null])
  await act(async () => void fireEvent.focus(within(foot).getByRole("button", { name: "Settings" })))
  expect([presses, tipSaid(await view.findByRole("tooltip"))]).toEqual([
    [
      ["Settings", "", true],
      ["Archive", "", true],
    ],
    ["Settings", printedFor("settings", "⌘")],
  ])
})
