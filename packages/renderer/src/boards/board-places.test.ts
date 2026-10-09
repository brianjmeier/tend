import { describe, expect, test } from "bun:test"

import { EMPTY_TRAIL, TRAIL_CAP, pushed, stepped } from "../shell/history"
import { parsePlaceTrail, placeOfTarget, settled, type BoardPlace, type PlaceTrail } from "./board-places"

const went = (trail: PlaceTrail, here: BoardPlace | null, to: BoardPlace): PlaceTrail => pushed(settled(trail, here), to)
const walked = (trail: PlaceTrail, here: BoardPlace | null, delta: -1 | 1, live: (place: BoardPlace) => boolean) =>
  stepped(settled(trail, here), delta, live)

const lead: BoardPlace = { holder: { session: "s-lead" }, board: "index", page: null, view: { x: 10, y: 20, scale: 1 } }
const explainer: BoardPlace = { holder: { session: "s-w1" }, board: "explainer", page: null, view: null }
const notes: BoardPlace = { holder: { station: "prs" }, board: "notes", page: "row-7", view: null }
const always = () => true

describe("a pane's board trail", () => {
  test("a target becomes a place with its shape as the page and no view yet", () => {
    expect(placeOfTarget({ session: "s-w1", board: "explainer" })).toEqual(explainer)
    expect(placeOfTarget({ station: "prs", board: "notes", shape: "row-7" })).toEqual(notes)
  })

  test("going records where the pane was, with its view, then where it went", () => {
    const trail = went(EMPTY_TRAIL, lead, explainer)
    expect(trail).toEqual({ entries: [lead, explainer], at: 1 })
    const moved = { ...explainer, view: { x: 1, y: 2, scale: 0.5 } }
    expect(went(trail, moved, notes)).toEqual({ entries: [lead, moved, notes], at: 2 })
  })

  test("back and forward restore each place with its view, and never write", () => {
    const trail = went(went(EMPTY_TRAIL, lead, explainer), explainer, notes)
    const back = walked(trail, notes, -1, always)
    expect(back?.entry).toEqual(explainer)
    expect(back?.trail.at).toBe(1)
    const start = walked(back!.trail, explainer, -1, always)
    expect(start?.entry).toEqual(lead)
    expect(walked(start!.trail, lead, -1, always)).toBeNull()
    expect(walked(start!.trail, lead, 1, always)?.entry).toEqual(explainer)
    expect(walked(trail, notes, 1, always)).toBeNull()
  })

  test("stepping away settles the view the pane holds now, so returning restores it", () => {
    const trail = went(EMPTY_TRAIL, lead, explainer)
    const scrolled = { ...explainer, view: { x: -400, y: 0, scale: 2 } }
    const back = walked(trail, scrolled, -1, always)!
    expect(walked(back.trail, lead, 1, always)?.entry).toEqual(scrolled)
  })

  test("a place the pane reached without the trail is recorded before stepping back from it", () => {
    const trail = went(EMPTY_TRAIL, lead, explainer)
    const elsewhere: BoardPlace = { holder: { session: "s-w2" }, board: "other", page: null, view: null }
    const back = walked(trail, elsewhere, -1, always)!
    expect(back.entry).toEqual(explainer)
    expect(walked(back.trail, explainer, 1, always)?.entry).toEqual(elsewhere)
  })

  test("a pane showing no board yet starts the trail at the place it goes to", () => {
    expect(went(EMPTY_TRAIL, null, explainer)).toEqual({ entries: [explainer], at: 0 })
    const trail = went(EMPTY_TRAIL, lead, explainer)
    expect(walked(trail, null, -1, always)?.entry).toEqual(lead)
  })

  test("going after back drops the forward places", () => {
    const back = walked(went(went(EMPTY_TRAIL, lead, explainer), explainer, notes), notes, -1, always)!
    expect(went(back.trail, explainer, lead)).toEqual({ entries: [lead, explainer, lead], at: 2 })
  })

  test("places no longer live are walked past, and a trail of only gone places goes nowhere", () => {
    const trail = went(went(EMPTY_TRAIL, lead, explainer), explainer, notes)
    const live = (place: BoardPlace) => place !== explainer
    expect(walked(trail, notes, -1, live)?.entry).toEqual(lead)
    expect(walked(went(EMPTY_TRAIL, explainer, notes), notes, -1, live)).toBeNull()
  })

  test("the trail keeps the last fifty places", () => {
    let trail: PlaceTrail = EMPTY_TRAIL
    let here: BoardPlace = lead
    for (let index = 0; index < TRAIL_CAP + 10; index += 1) {
      const next: BoardPlace = { holder: { session: "s-lead" }, board: `b${index}`, page: null, view: null }
      trail = went(trail, here, next)
      here = next
    }
    expect(trail.entries.length).toBe(TRAIL_CAP)
    expect(trail.entries.at(-1)?.board).toBe(`b${TRAIL_CAP + 9}`)
    expect(trail.at).toBe(TRAIL_CAP - 1)
  })

  test("a remembered trail is read only when it is one", () => {
    const trail = went(went(EMPTY_TRAIL, lead, explainer), explainer, notes)
    expect(parsePlaceTrail(JSON.parse(JSON.stringify(trail)))).toEqual(trail)
    expect(parsePlaceTrail({ entries: [lead], at: 1 })).toBeUndefined()
    expect(parsePlaceTrail({ entries: [{ ...lead, holder: { session: "s", station: "x" } }], at: 0 })).toBeUndefined()
    expect(parsePlaceTrail({ entries: [{ ...lead, view: { x: 1 } }], at: 0 })).toBeUndefined()
    expect(parsePlaceTrail(null)).toBeUndefined()
  })
})
