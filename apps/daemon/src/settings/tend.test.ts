import { describe, expect, test } from "bun:test"

import { kindRefusal } from "../../../../packages/protocol/src/index"
import { CODE_OWN, CODE_OWN_SETTING, ownFoldersOf } from "./tend"

describe("your folder, code.own", () => {
  test("is a folder named code.own, never a repository's address, whose default is empty", () => {
    expect([CODE_OWN_SETTING.id, CODE_OWN_SETTING.default, CODE_OWN_SETTING.control]).toEqual([CODE_OWN, "", { kind: "folder", remote: false }])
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
