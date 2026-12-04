import { describe, expect, test } from "bun:test"

import { TendyId } from "../../../../packages/protocol/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import type { FarTendy, Listed } from "./listings"
import { shown } from "./shown"

const HOME = TendyId.spelled("t-home")
const FERN = TendyId.spelled("t-fern")
const MOSS = TendyId.spelled("t-moss")
const SORREL = TendyId.spelled("t-sorrel")
const STRAY = TendyId.spelled("t-stray")
const NOWHERE = TendyId.spelled("t-nowhere")

const farTendy = (id: TendyId, parent: TendyId): FarTendy => ({ ...fixture().tendies[0]!, id, parent, machine: "the loft", turns: 0, result: null })

const far: Listed = {
  tendies: () => [farTendy(MOSS, FERN), farTendy(SORREL, MOSS), farTendy(STRAY, NOWHERE)],
  archived: () => [],
  ended: () => null,
  endedNamed: () => false,
  settings: () => null,
  asks: () => [],
  answered: () => [],
  drawn: () => [],
  pages: () => [],
  threads: () => [],
  descriptions: () => [],
  roles: () => [],
  keeping: () => null,
  relayable: () => null,
}

const unread = (): never => {
  throw new Error("the walk up a garden read the whole roster")
}

const showing = shown({
  machine: "the shed" as MachineId,
  tendies: { root: () => HOME, roster: unread, lines: unread, data: unread, known: () => true, placed: () => [{ id: HOME, parent: null }, { id: FERN, parent: HOME }] },
  far,
  elsewhere: unread,
  report: () => {},
})

describe("the gardens above a Tendy", () => {
  test("climb through Tendies here and on other machines to Home, reading only who stands under whom", () => {
    expect(showing.above(SORREL)).toEqual([MOSS, FERN, HOME])
  })

  test("are none for Home, and none for a Tendy that stands under nothing on the tree", () => {
    expect([showing.above(HOME), showing.above(STRAY)]).toEqual([[], []])
  })
})
