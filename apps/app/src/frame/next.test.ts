import { describe, expect, test } from "bun:test"

import { TendyId } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { nearestWaiting as nearestIn } from "./next"
import { GARDEN_IN_VIEW } from "../descriptions/live"
import { WINDOW_REACH } from "../kit/offered"

const nearestWaiting = (data: Data, here: TendyId) => nearestIn({ data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW, act: () => {}, offered: WINDOW_REACH.offered })

const at = (id: string) => TendyId.spelled(id)

describe("the nearest thing that waits on you", () => {
  test("from a garden with nothing waiting, the nearest asker elsewhere, with the garden under Home that holds it", () => {
    const nearest = nearestWaiting(fixture(), at("t-fern"))
    expect(nearest === null ? null : { asker: nearest.asker.name, top: nearest.top.name, inside: nearest.inside }).toEqual({ asker: "Linden", top: "Moss", inside: false })
  })

  test("from a garden holding an asker, that one, inside it", () => {
    const nearest = nearestWaiting(fixture(), at("t-quiet-heron"))
    expect(nearest === null ? null : { asker: nearest.asker.name, inside: nearest.inside }).toEqual({ asker: "Maple", inside: true })
  })

  test("a name, a deletion or a refused call waits on you as a question does", () => {
    const quiet = { ...fixture(), asks: [], waiting: [], deletions: [], tendies: fixture().tendies.map((one) => ({ ...one, proposedName: one.id === at("t-calm-moth") ? "moth two" : null })) }
    const nearest = nearestWaiting(quiet, at("t-fern"))
    expect(nearest === null ? null : nearest.asker.name).toBe("Maple")
  })

  test("what waits in the garden in view is not the next elsewhere", () => {
    const own = { ...fixture(), asks: fixture().asks.filter((ask) => ask.from === at("t-tidal-wren")), waiting: [], deletions: [], tendies: fixture().tendies.map((one) => ({ ...one, proposedName: null })) }
    expect(nearestWaiting(own, at("t-tidal-wren"))).toBeNull()
  })

  test("with nothing waiting anywhere, none", () => {
    expect(nearestWaiting({ ...fixture(), asks: [], waiting: [], deletions: [], tendies: fixture().tendies.map((one) => ({ ...one, proposedName: null })) }, at("t-fern"))).toBeNull()
  })
})
