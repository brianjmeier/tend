import { describe, expect, test } from "bun:test"

import { fieldsRefusal, kindRefusal } from "../../../../packages/protocol/src/index"
import { CODE_OWN, CODE_OWN_SETTING, ownFoldersOf, ROLES_CARRY_SETTING } from "./tend"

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
    expect(control.kind === "list" ? [fieldsRefusal(control), control.fields.map((field) => [field.path.join("."), field.control.kind])] : null).toEqual([
      null,
      [
        ["role", "role"],
        ["toolkit", "toolkit"],
      ],
    ])
    expect([kindRefusal(control, [{ role: "fixer", toolkit: "follow-ups" }]), kindRefusal(control, [{ role: "Night Owl", toolkit: "follow-ups" }]), kindRefusal(control, [{ role: "fixer", toolkit: "Follow ups" }])]).toEqual([
      null,
      'item 1\'s Role: a role here is one of the roles Tend has, like builder, and "Night Owl" is not one',
      'item 1\'s Toolkit: a toolkit here is one of the toolkits loaded now, like pr, and "Follow ups" is not one',
    ])
  })
})
