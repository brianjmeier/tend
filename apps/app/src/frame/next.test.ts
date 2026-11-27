import { describe, expect, test } from "bun:test"

import { TendyId } from "../../../../packages/protocol/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { nearestWaiting } from "./next"

const at = (id: string) => TendyId.spelled(id)

describe("the nearest thing that waits on you", () => {
  test("from a garden with nothing waiting, the nearest asker elsewhere, with the garden under Home that holds it", () => {
    const nearest = nearestWaiting(fixture(), at("t-fern"))
    expect(nearest === null ? null : { asker: nearest.asker.name, top: nearest.top.name, inside: nearest.inside }).toEqual({ asker: "tidal wren", top: "moss", inside: false })
  })

  test("from a garden holding an asker, that one, inside it", () => {
    const nearest = nearestWaiting(fixture(), at("t-quiet-heron"))
    expect(nearest === null ? null : { asker: nearest.asker.name, inside: nearest.inside }).toEqual({ asker: "calm moth", inside: true })
  })

  test("with nothing waiting anywhere, none", () => {
    expect(nearestWaiting({ ...fixture(), asks: [] }, at("t-fern"))).toBeNull()
  })
})
