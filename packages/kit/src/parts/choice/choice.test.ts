import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Choice names what is chosen from what it offers", () => {
  expect(problemsIn('root = Choice("Theme", "Light", ["Light", "Dark"], @Do("theme"))')).toEqual([])
})
