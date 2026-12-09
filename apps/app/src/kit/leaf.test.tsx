import "../../test-support/dom"

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { Leaf, type Look } from "./leaf"

type Running = { readonly animationName?: string; startTime: number | null }

const ADRIFT = 12_345

const running = new Map<Element, readonly Running[]>()

const playing = (part: Element): readonly Running[] => {
  if (!running.has(part)) running.set(part, [{ animationName: "tend-leaf-breeze", startTime: ADRIFT }, { startTime: ADRIFT }])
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
    restarted: (which: "left" | "right") => {
      running.delete(part(which))
      fireEvent.animationStart(part(which))
    },
  }
}

test("a leaf that starts working joins the breeze already blowing in the column: both leaves' gusts are placed on the page's own timeline, and a fade under way is left alone", () => {
  const { leaf, startsOf } = drawn("working")
  expect([leaf().hasAttribute("data-swaying"), startsOf("left"), startsOf("right")]).toEqual([true, [0, ADRIFT], [0, ADRIFT]])
})

test("a breeze the browser starts again, once the column is shown after being hidden, joins the page's timeline again", () => {
  const { startsOf, restarted } = drawn("working")
  restarted("left")
  restarted("right")
  expect([startsOf("left"), startsOf("right")]).toEqual([
    [0, ADRIFT],
    [0, ADRIFT],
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

test("a leaf that stops working before its breeze starts lets it go at once, so a short turn never sways after it ends, nor where motion is reduced and no breeze starts", () => {
  const { leaf, becomes, began } = drawn("working")
  began("right")
  becomes("waits")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["waits", false])
})

test("a leaf that stopped working while the column was hidden lets its breeze go when the browser starts it again, rather than playing a stray gust", () => {
  const { leaf, becomes, began, restarted } = drawn("working")
  began("left")
  becomes("resting")
  restarted("left")
  expect(leaf().hasAttribute("data-swaying")).toBe(false)
})

test("a leaf that rests, waits on you or stands still never sways, and the house never does", () => {
  const looks: readonly Look[] = ["resting", "waits", "stuck"]
  expect(looks.map((look) => drawn(look).leaf().hasAttribute("data-swaying"))).toEqual([false, false, false])
  const house = render(<Leaf glyph="home" look="working" palette="home" ink="text-home-mark" />)
  expect(house.container.querySelector("[data-leaf]")!.hasAttribute("data-swaying")).toBe(false)
})
