import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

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

test("each of the frame's presses shows its key as the keys' one table prints it, and Out in a garden's strip says it in its title: Settings, Jump and Out", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const press = (name: RegExp) => within(view.container).getByRole("button", { name })
  const frameHints = [hintOf(press(/^Settings/)), hintOf(within(view.getByRole("navigation", { name: "Gardens" })).getByRole("button", { name: /^Jump/ }))]
  cleanup()
  const line = drawnLiveAt(GARDEN_STRIP, fixture(), TendyId.spelled("t-moss")).view
  expect([...frameHints, within(line.container).getByRole("button", { name: "Out" }).getAttribute("title")]).toEqual([
    printedFor("settings", "⌘"),
    printedFor("palette", "⌘"),
    `Out (${printedFor("out", "none")})`,
  ])
  expect([printedFor("talk", "none"), printedFor("next", "none")]).toEqual(["S", "T"])
})

test("on a touch screen the frame's presses show no keys, since nothing there has them", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const hints = [...view.container.querySelectorAll("kbd")].map((kbd) => kbd.parentElement!.className)
  expect(hints.length).toBeGreaterThan(0)
  expect(hints.every((held) => held.includes("touch:hidden"))).toBe(true)
})
