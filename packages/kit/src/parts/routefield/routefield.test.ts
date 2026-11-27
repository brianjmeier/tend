import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a RouteField is what something runs on, in words, or nothing chosen yet", () => {
  expect(said(inStack('RouteField("Runs on", "pi · gpt-6 · high", @Do("route"))'))).toEqual([])
  expect(said(inStack('RouteField("Runs on", "", @Do("route"))'))).toEqual([])
  expect(said(inStack('RouteField("", "", @Do("route"))'))).toEqual(['In root, RouteField "name": Too small: expected string to have >=1 characters'])
})
