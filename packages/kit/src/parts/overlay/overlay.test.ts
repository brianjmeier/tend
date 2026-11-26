import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("an Overlay holds any part and says what closing it does", () => {
  expect(problemsIn('root = Overlay("Talking to Fern", @Do("put away"), [Title("Fern"), Card([Text("Inside")])])')).toEqual([])
})

test("an Overlay has a name, and closing it does only @Do", () => {
  expect(problemsIn('root = Overlay("", @Do("put away"), [Text("Inside")])').map((problem) => problem.part)).toEqual(["Overlay"])
  expect(problemsIn('root = Overlay("Talking", @OpenUrl("https://example.com"), [Text("Inside")])').map((problem) => problem.message)).toEqual(['"closes": only @Do is the kit\'s own, so @OpenUrl does nothing here and this Overlay is left out'])
})
