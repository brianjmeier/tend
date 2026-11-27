import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { fixture } from "../../../../packages/view/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"
import { printedFor } from "../shell/keys"
import { frameFor } from "./frame"
import { WINDOW_REACH } from "../kit/offered"

const FRAME = frameFor(WINDOW_REACH.offered)

afterEach(cleanup)

const hintOf = (press: HTMLElement): string | null => press.querySelector("kbd")?.textContent ?? null

test("each of the frame's presses shows its key as the keys' one table prints it: T on the talk field, C on Start a Tendy, K on The kit, Esc on Out, N on Next, ⌘K on Jump", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const press = (name: RegExp) => within(view.container).getByRole("button", { name })
  expect([hintOf(press(/^Say something to moss/)), hintOf(press(/^Start a Tendy/)), hintOf(press(/^The kit/)), hintOf(press(/^Out/)), hintOf(press(/^Next that needs you/)), hintOf(press(/^Jump/))]).toEqual([
    printedFor("talk"),
    printedFor("start"),
    printedFor("kit"),
    printedFor("out"),
    printedFor("next"),
    printedFor("palette"),
  ])
  expect([printedFor("talk"), printedFor("start"), printedFor("kit"), printedFor("out")]).toEqual(["T", "C", "K", "Esc"])
})

test("on a touch screen the frame's presses show no keys, since nothing there has them", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"))
  const hints = [...view.container.querySelectorAll("kbd")].map((kbd) => kbd.parentElement!.className)
  expect(hints.length).toBeGreaterThan(0)
  expect(hints.every((held) => held.includes("touch:hidden"))).toBe(true)
})
