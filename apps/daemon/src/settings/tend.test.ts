import { describe, expect, test } from "bun:test"

import { fieldsRefusal, kindRefusal, listOf, ONE_WORD, TendyId, type From } from "../../../../packages/protocol/src/index"
import { CODE_OWN, CODE_OWN_SETTING, gatingOf, ownFoldersOf, ROLES_CARRY_SETTING } from "./tend"

describe("your folder, code.own", () => {
  test("is a folder named code.own, never a repository's address, whose default is empty", () => {
    expect([CODE_OWN_SETTING.id, CODE_OWN_SETTING.default, CODE_OWN_SETTING.control]).toEqual([CODE_OWN, "", { kind: "folder" }])
  })

  test("names no folder while empty or never chosen, and the one folder it holds once set", () => {
    expect([ownFoldersOf(null), ownFoldersOf(""), ownFoldersOf("/Users/me/tend-code")]).toEqual([[], [], ["/Users/me/tend-code"]])
  })

  test("refuses a folder that is not written from the root, and takes an empty one or a path from the root", () => {
    expect([kindRefusal(CODE_OWN_SETTING.control, "tend-code"), kindRefusal(CODE_OWN_SETTING.control, ""), kindRefusal(CODE_OWN_SETTING.control, "/Users/me/tend-code")]).toEqual([
      "a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and tend-code does not start at /",
      null,
      null,
    ])
  })
})

describe("what a garden's roles carry, roles.carry", () => {
  test("each pair's role and toolkit are picked from the roles and toolkits Tend has, and every pair kept before reads", () => {
    const control = ROLES_CARRY_SETTING.control
    const list = listOf(control)
    expect(list === null ? null : [fieldsRefusal(list), list.fields.map((field) => [field.path.join("."), field.control.kind])]).toEqual([
      null,
      [
        ["role", "role"],
        ["toolkit", "toolkit"],
      ],
    ])
    expect([kindRefusal(control, [{ role: "fixer", toolkit: "follow-ups" }]), kindRefusal(control, [{ role: "Night Owl", toolkit: "follow-ups" }]), kindRefusal(control, [{ role: "fixer", toolkit: "Follow ups" }])]).toEqual([
      null,
      'item 1\'s Role: a role here is one of the roles Tend has, like builder, and "Night Owl" is not one',
      `item 1's Toolkit: a toolkit's id is ${ONE_WORD}, and "Follow ups" is not one`,
    ])
  })
})

describe("Safety for a garden, from what its settings answer", () => {
  const GARDEN = TendyId.spelled("t-moss")
  const HOME_HEARD: From = { kind: "chosen", at: TendyId.spelled("t-home") }
  const HOME_UNHEARD: From = { kind: "unheard", at: TendyId.spelled("t-home") }
  const gating = (ladders: From, served: boolean, chosen: string) => gatingOf({ safety: () => ({ chosen, default: "reviewing" }), ladders: () => ladders, served: () => served })

  test("with a reviewer set it reviews and a start goes ahead; with none set Safety is off; with Home unheard it reviews and a start is refused saying Home cannot be heard", () => {
    const [set, unset, unheard] = [gating(HOME_HEARD, true, "reviewing"), gating(HOME_HEARD, false, "reviewing"), gating(HOME_UNHEARD, false, "reviewing")]
    expect([set.safety(GARDEN), unset.safety(GARDEN), unheard.safety(GARDEN), set.started(GARDEN), unset.started(GARDEN), unheard.started(GARDEN)]).toEqual([
      "reviewing",
      "yolo",
      "reviewing",
      null,
      null,
      { kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "Home cannot be heard from this machine, so what a Tendy started here would run on is not known, and nothing was started." } },
    ])
  })

  test("a garden that chose to let every call through is off whatever its reviewer", () => {
    expect([gating(HOME_HEARD, true, "yolo").safety(GARDEN), gating(HOME_UNHEARD, false, "yolo").safety(GARDEN)]).toEqual(["yolo", "yolo"])
  })
})
