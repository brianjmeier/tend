import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a FolderField may start with no folder", () => {
  expect(said(inStack('FolderField("Your folder", "", @Do("own-folder"))'))).toEqual([])
  expect(said(inStack('FolderField("", "~/work/shop", @Do("own-folder"))'))).toEqual([expect.stringMatching(/^In root, FolderField /)])
})
