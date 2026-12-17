import "../../test-support/dom"

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import type { Palette } from "../../../../packages/view/src/index"
import { Leaf, type Look } from "./leaf"

type Running = { readonly animationName?: string; startTime: number | null; readonly effect: { readonly getComputedTiming: () => { readonly duration: number } }; readonly timeline: { readonly currentTime: number } }

const GUST_MS = 1_600

const NOW = 12_345

const NEXT_GUST = 12_800

const ON_THE_GRID = 11_200

const ranFor = (startTime: number | null, animationName?: string): Running => ({ ...(animationName === undefined ? {} : { animationName }), startTime, effect: { getComputedTiming: () => ({ duration: GUST_MS }) }, timeline: { currentTime: NOW } })

const running = new Map<Element, readonly Running[]>()

let startedAt: number | null = null

const playing = (part: Element): readonly Running[] => {
  if (!running.has(part)) running.set(part, [ranFor(startedAt, "tend-blowing"), ranFor(NOW)])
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
  const sprout = () => leaf().querySelector('[data-part="sprout"]')!
  return {
    leaf,
    starts: () => playing(sprout()).map((one) => one.startTime),
    becomes: (shown: Look) => view.rerender(leafAs(shown)),
    began: () => fireEvent.animationStart(sprout()),
    gusted: () => fireEvent.animationIteration(sprout()),
    restarted: () => {
      startedAt = NOW
      running.delete(sprout())
      fireEvent.animationStart(sprout())
    },
  }
}

test("the sidebar draws Tendy's sprout wearing the scarf of the Tendy in the row, and the house for Home", () => {
  const sheetOf = (palette: Palette) => render(<Leaf glyph="sprout" look="resting" palette={palette} ink="" />).container.querySelector<HTMLElement>('[data-part="sprout"]')!.style.getPropertyValue("--sheet")
  const scarves = (["role-1", "role-2", "role-3", "role-4", "role-5", "role-6", "home"] as const).map((palette) => /worn-(\w+)@2x/.exec(sheetOf(palette))?.[1])
  const house = render(<Leaf glyph="home" look="resting" palette="home" ink="text-home-mark" />).container.querySelector("[data-leaf]")!
  expect([scarves, house.querySelector('[data-part="house"] svg') !== null, house.querySelector('[data-part="sprout"]')]).toEqual([["sage", "lavender", "ochre", "rose", "teal", "indigo", "blue"], true, null])
})

test("a sprout that starts working rests until the column's next shared gust: its breeze starts on the next beat of the page's own timeline, and a fade under way is left alone", () => {
  const { leaf, starts } = drawn("working")
  expect([leaf().hasAttribute("data-swaying"), starts()]).toEqual([true, [NEXT_GUST, NOW]])
})

test("a breeze already on the beat stays where it is when it starts", () => {
  startedAt = ON_THE_GRID
  const { starts, began } = drawn("working")
  began()
  expect(starts()).toEqual([ON_THE_GRID, NOW])
})

test("when the browser starts the breeze again, once the column is shown after being hidden, it goes back on the next beat", () => {
  const { starts, restarted } = drawn("working")
  restarted()
  expect(starts()).toEqual([NEXT_GUST, NOW])
})

test("a sprout that stops working mid-gust keeps its breeze until the gust ends at rest, and only then lets it go", () => {
  const { leaf, becomes, began, gusted } = drawn("working")
  began()
  gusted()
  expect(leaf().hasAttribute("data-swaying")).toBe(true)
  becomes("resting")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["resting", true])
  gusted()
  expect(leaf().hasAttribute("data-swaying")).toBe(false)
})

test("a sprout that starts waiting on you mid-gust stops at once to raise its leaves, and never finishes that gust later", () => {
  const { leaf, becomes, began } = drawn("working")
  began()
  becomes("waits")
  const waiting = leaf().hasAttribute("data-swaying")
  becomes("resting")
  expect([waiting, leaf().hasAttribute("data-swaying")]).toEqual([false, false])
})

test("a sprout that stops working before its first beat lets its breeze go at once, so a short turn never sways after it ends, nor where motion is reduced and no breeze starts", () => {
  const { leaf, becomes } = drawn("working")
  becomes("waits")
  expect([leaf().dataset.look, leaf().hasAttribute("data-swaying")]).toEqual(["waits", false])
})

test("a sprout that stopped working while the column was hidden lets its breeze go when the browser starts it again, rather than playing a stray gust", () => {
  const { leaf, becomes, began, restarted } = drawn("working")
  began()
  becomes("resting")
  restarted()
  expect(leaf().hasAttribute("data-swaying")).toBe(false)
})

test("a sprout that rests, waits on you or stands still never sways, and the house never does", () => {
  const looks: readonly Look[] = ["resting", "waits", "stuck"]
  expect(looks.map((look) => drawn(look).leaf().hasAttribute("data-swaying"))).toEqual([false, false, false])
  const house = render(<Leaf glyph="home" look="working" palette="home" ink="text-home-mark" />)
  expect(house.container.querySelector("[data-leaf]")!.hasAttribute("data-swaying")).toBe(false)
})
