import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { manualClock } from "../../../../packages/world/src/fake"
import { Leaf, waitFor, type Look } from "./leaf"
import { TimersContext } from "./timers"

afterEach(cleanup)

const drawnAt = (now: number, look: Look) => {
  const clock = manualClock(now)
  const leafAs = (shown: Look) => (
    <TimersContext.Provider value={clock}>
      <Leaf glyph="sprout" look={shown} palette="role-1" ink="text-role-1-mark" />
    </TimersContext.Provider>
  )
  const view = render(leafAs(look))
  const leaf = () => view.container.querySelector<HTMLElement>("[data-leaf]")!
  const part = (which: "left" | "right") => leaf().querySelector(`[data-part="${which}"]`)!
  return { leaf, becomes: (shown: Look) => view.rerender(leafAs(shown)), began: (which: "left" | "right") => fireEvent.animationStart(part(which)), gusted: (which: "left" | "right") => fireEvent.animationIteration(part(which)) }
}

test("a leaf that starts working waits at rest for the column's next shared gust, read from the clock", () => {
  expect([waitFor(2500), waitFor(7000), waitFor(0)]).toEqual([4500, 7000, 7000])
  const { leaf } = drawnAt(2500, "working")
  expect([leaf().hasAttribute("data-swaying"), leaf().style.getPropertyValue("--leaf-wait")]).toEqual([true, "4500"])
})

test("a leaf that stops working mid-gust keeps its breeze until the gust ends at rest, and only then lets it go", () => {
  const { leaf, becomes, began, gusted } = drawnAt(0, "working")
  began("left")
  gusted("left")
  expect(leaf().hasAttribute("data-swaying")).toBe(true)
  becomes("resting")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["resting", true])
  gusted("right")
  expect(leaf().hasAttribute("data-swaying")).toBe(true)
  gusted("left")
  expect(leaf().hasAttribute("data-swaying")).toBe(false)
})

test("a leaf that stops working before its first gust lets the breeze go at once, so a short turn never sways after it ends, nor where motion is reduced and no gust starts", () => {
  const { leaf, becomes, began } = drawnAt(500, "working")
  began("right")
  becomes("waits")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["waits", false])
  becomes("working")
  expect(leaf().style.getPropertyValue("--leaf-wait")).toBe("6500")
})

test("a leaf that rests, waits on you or stands still never sways, and the house never does", () => {
  const looks: readonly Look[] = ["resting", "waits", "stuck"]
  expect(looks.map((look) => drawnAt(0, look).leaf().hasAttribute("data-swaying"))).toEqual([false, false, false])
  const clock = manualClock(0)
  const house = render(
    <TimersContext.Provider value={clock}>
      <Leaf glyph="home" look="working" palette="home" ink="text-home-mark" />
    </TimersContext.Provider>,
  )
  expect(house.container.querySelector("[data-leaf]")!.hasAttribute("data-swaying")).toBe(false)
})
