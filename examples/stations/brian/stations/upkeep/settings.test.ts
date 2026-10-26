import { expect, test } from "bun:test"

import { EXAMPLE_REPOSITORIES } from "./example-settings"
import { settingsOf } from "./settings"

const environment = { HOME: "/home/brian" }

test("with no Upkeep config, six builders run at once", () => {
  expect(settingsOf(environment, EXAMPLE_REPOSITORIES, {}).buildersAtOnce).toBe(6)
})

test("the setup's Upkeep config sets how many builders run at once", () => {
  expect(settingsOf(environment, EXAMPLE_REPOSITORIES, { buildersAtOnce: "4" }).buildersAtOnce).toBe(4)
})

test("a buildersAtOnce that is not a whole number above zero is refused, naming the setting", () => {
  for (const value of ["0", "-1", "2.5", "six", ""]) {
    expect(() => settingsOf(environment, EXAMPLE_REPOSITORIES, { buildersAtOnce: value })).toThrow("buildersAtOnce")
  }
})
