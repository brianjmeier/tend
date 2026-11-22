import { describe, expect, test } from "bun:test"

import { CODE_OWN, CODE_OWN_SETTING, ownFoldersOf } from "./tend"

describe("your folder, code.own", () => {
  test("is a text setting named code.own whose default is empty", () => {
    expect([CODE_OWN_SETTING.id, CODE_OWN_SETTING.default, CODE_OWN_SETTING.control]).toEqual([CODE_OWN, "", { kind: "text" }])
  })

  test("names no folder while empty or never chosen, and the one folder it holds once set", () => {
    expect([ownFoldersOf(null), ownFoldersOf(""), ownFoldersOf("/Users/me/tend-code")]).toEqual([[], [], ["/Users/me/tend-code"]])
  })

  test("refuses a folder that is not written from the root, and takes an empty one or a path from the root", () => {
    expect([CODE_OWN_SETTING.refuses("tend-code"), CODE_OWN_SETTING.refuses(""), CODE_OWN_SETTING.refuses("/Users/me/tend-code")]).toEqual([
      "code.own names your folder from the root, like /Users/you/tend-code, and tend-code does not start at /",
      null,
      null,
    ])
  })
})
