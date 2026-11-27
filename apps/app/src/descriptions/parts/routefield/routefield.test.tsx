import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { LadderName } from "../../../../../../packages/protocol/src/index"
import type { Done, Pressed } from "../../description"
import { Description } from "../../description"
import { IN_THE_WINDOW, OverlaysIn } from "../../place"
import { heldRecents, pickerHost } from "../../../../test-support/picker"
import { drawnFrom, Timed } from "../../../../test-support/descriptions/seen"
import { RoutesHere, type RoutesOffered } from "./routefield"

afterEach(cleanup)

const FIELD = 'root = Stack("stack", [RouteField("Runs on", "Follow the garden\'s fallbacks", @Do("Run this Tendy on what the person chose."))])'

const ROUTES: RoutesOffered = {
  picks: { kind: "read", pickable: { entries: [], ladders: [LadderName.spelled("cheap"), LadderName.spelled("strong")] } },
  ladders: "each",
  host: pickerHost(0, heldRecents([], [])),
  onSettings: () => {},
}

const drawn = (onDo: (pressed: Pressed) => void) =>
  render(
    <RoutesHere routes={ROUTES}>
      <OverlaysIn place={IN_THE_WINDOW}>
        <Description text={FIELD} onDo={onDo} />
      </OverlaysIn>
    </RoutesHere>,
    { wrapper: Timed },
  )

test("a RouteField shows what is chosen, opens the route picker on the picks the page hands in, and hands on the words of the route chosen", async () => {
  const heard: [string, Done][] = []
  const view = drawn(({ what, done }) => heard.push([what, done]))
  expect(view.getByText("Follow the garden's fallbacks")).toBeTruthy()
  expect(view.getByRole("group", { name: "Runs on", description: "Run this Tendy on what the person chose." })).toBeTruthy()
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Choose" }))
  })
  const picker = view.getByRole("dialog", { name: "Runs on" })
  fireEvent.click(within(picker).getByRole("option", { name: "strong" }))
  expect(heard).toEqual([["Run this Tendy on what the person chose.", { kind: "set", value: "strong" }]])
  expect([view.queryByRole("dialog"), view.getByText("strong") !== null]).toEqual([null, true])
})

test("where no picks are handed in, a RouteField shows what is chosen and says choosing is not offered here", () => {
  const view = drawnFrom('root = Stack("stack", [RouteField("Runs on", "", @Do("Run this Tendy on what the person chose."))])')
  expect(view.getByText("Nothing chosen")).toBeTruthy()
  expect(view.getByText("Choosing what this runs on is not offered here.")).toBeTruthy()
  expect(view.queryByRole("button", { name: "Choose" })).toBeNull()
})
