import { describe, expect, test } from "bun:test"

import { TendyId } from "../../../../packages/protocol/src/index"
import { joined } from "./joined"

const at = (id: string, parent: string | null) => ({ id: TendyId.spelled(id), parent: parent === null ? null : TendyId.spelled(parent) })

describe("the roster Home joins from its own Tendies and each linked machine's", () => {
  test("a far Tendy stands under its parent wherever that parent runs, in the far machine's order, after Home's own", () => {
    const here = [at("t-home", null), at("t-near", "t-home")]
    const far = [at("t-grand", "t-far"), at("t-far", "t-near"), at("t-under-home", "t-home")]
    expect(joined(here, far).map((one) => String(one.id))).toEqual(["t-home", "t-near", "t-grand", "t-far", "t-under-home"])
  })

  test("a far machine's own parentless Tendy is left out, and so is every far Tendy whose parent no one holds", () => {
    const here = [at("t-home", null)]
    const far = [at("t-far-home", null), at("t-under-far-home", "t-far-home"), at("t-orphan", "t-ended"), at("t-kept", "t-home")]
    expect(joined(here, far).map((one) => String(one.id))).toEqual(["t-home", "t-kept"])
  })

  test("a far line for a Tendy Home holds itself is Home's", () => {
    const here = [at("t-home", null), at("t-near", "t-home")]
    expect(joined(here, [{ ...at("t-near", "t-home") }, at("t-far", "t-near")])).toEqual([...here, at("t-far", "t-near")])
  })
})
