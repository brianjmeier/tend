import "../../test-support/dom"

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { Leaf, type Look } from "./leaf"

type Running = { readonly animationName?: string; startTime: number | null; readonly effect: { readonly getComputedTiming: () => { readonly duration: number } }; readonly timeline: { readonly currentTime: number } }

const NOW = 12_345

const NEXT_GUST = 14_000

const ON_THE_GRID = 7_000

const ranFor = (startTime: number | null, animationName?: string): Running => ({ ...(animationName === undefined ? {} : { animationName }), startTime, effect: { getComputedTiming: () => ({ duration: 7_000 }) }, timeline: { currentTime: NOW } })

const running = new Map<Element, readonly Running[]>()

let startedAt: number | null = null

const playing = (part: Element): readonly Running[] => {
  if (!running.has(part)) running.set(part, [ranFor(startedAt, "tend-leaf-breeze"), ranFor(NOW)])
  return running.get(part)!
}

const browserAnimations = Element.prototype.getAnimations

beforeAll(() => {
  Element.prototype.getAnimations = function (this: Element) {
    return (this.closest("[data-swaying]") === null ? [] : playing(this)) as unknown as Animation[]
  }
})

afterAll(() => {
  Element.prototype.getAnimations = browserAnimations
})

afterEach(() => {
  cleanup()
  running.clear()
  startedAt = null
})

const drawn = (look: Look) => {
  const leafAs = (shown: Look) => <Leaf glyph="sprout" look={shown} palette="role-1" ink="text-role-1-mark" />
  const view = render(leafAs(look))
  const leaf = () => view.container.querySelector<HTMLElement>("[data-leaf]")!
  const part = (which: "left" | "right") => leaf().querySelector(`[data-part="${which}"]`)!
  const startsOf = (which: "left" | "right") => playing(part(which)).map((one) => one.startTime)
  return {
    leaf,
    startsOf,
    becomes: (shown: Look) => view.rerender(leafAs(shown)),
    began: (which: "left" | "right") => fireEvent.animationStart(part(which)),
    gusted: (which: "left" | "right") => fireEvent.animationIteration(part(which)),
    restarted: () => {
      startedAt = NOW
      running.delete(part("left"))
      running.delete(part("right"))
      fireEvent.animationStart(part("left"))
    },
  }
}

test("a leaf that starts working rests until the column's next shared gust: both leaves' breezes start on the next beat of the page's own timeline, and a fade under way is left alone", () => {
  const { leaf, startsOf } = drawn("working")
  expect([leaf().hasAttribute("data-swaying"), startsOf("left"), startsOf("right")]).toEqual([true, [NEXT_GUST, NOW], [NEXT_GUST, NOW]])
})

test("a breeze already on the beat stays where it is when it starts", () => {
  startedAt = ON_THE_GRID
  const { startsOf, began } = drawn("working")
  began("left")
  expect(startsOf("left")).toEqual([ON_THE_GRID, NOW])
})

test("when the browser starts the breezes again, once the column is shown after being hidden, the first to start puts both leaves back on the next beat", () => {
  const { startsOf, restarted } = drawn("working")
  restarted()
  expect([startsOf("left"), startsOf("right")]).toEqual([
    [NEXT_GUST, NOW],
    [NEXT_GUST, NOW],
  ])
})

test("a leaf that stops working mid-gust keeps its breeze until the gust ends at rest, and only then lets it go", () => {
  const { leaf, becomes, began, gusted } = drawn("working")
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

test("a leaf that stops working before its first beat lets its breeze go at once, so a short turn never sways after it ends, nor where motion is reduced and no breeze starts", () => {
  const { leaf, becomes } = drawn("working")
  becomes("waits")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["waits", false])
})

test("a leaf that stopped working while the column was hidden lets its breeze go when the browser starts it again, rather than playing a stray gust", () => {
  const { leaf, becomes, began, restarted } = drawn("working")
  began("left")
  becomes("resting")
  restarted()
  expect(leaf().hasAttribute("data-swaying")).toBe(false)
})

test("a leaf that rests, waits on you or stands still never sways, and the house never does", () => {
  const looks: readonly Look[] = ["resting", "waits", "stuck"]
  expect(looks.map((look) => drawn(look).leaf().hasAttribute("data-swaying"))).toEqual([false, false, false])
  const house = render(<Leaf glyph="home" look="working" palette="home" ink="text-home-mark" />)
  expect(house.container.querySelector("[data-leaf]")!.hasAttribute("data-swaying")).toBe(false)
})
