import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a FolderField may start with no folder", () => {
  expect(problemsIn('root = FolderField("Your folder", "", @Do("own-folder"))')).toEqual([])
  expect(problemsIn('root = FolderField("", "~/work/shop", @Do("own-folder"))').map((problem) => problem.part)).toEqual(["FolderField"])
})
