import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a TextField has a name and may start with nothing typed", () => {
  expect(problemsIn('root = TextField("Account name", "", @Do("account"))')).toEqual([])
  expect(problemsIn('root = TextField("", "shop-team", @Do("account"))').map((problem) => problem.part)).toEqual(["TextField"])
  expect(problemsIn('root = TextField("Account name", "shop-team", @OpenUrl("https://example.com"))').map((problem) => problem.part)).toEqual(["TextField"])
})
