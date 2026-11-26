import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

const said = (question: string, says: string, yes: string, glyph: string) => `root = Confirm("${question}", "${says}", "${yes}", "${glyph}", @Do("rest"), @Do("keep"))`

test("a Confirm names what will happen and the word that does it", () => {
  expect(problemsIn(said("Rest this garden?", "Its Tendy stops.", "Rest it", "archive"))).toEqual([])
})

test("a Confirm with no question, no line on what happens, or no word for yes is a problem", () => {
  expect(problemsIn(said("", "Its Tendy stops.", "Rest it", "archive")).map((problem) => problem.part)).toEqual(["Confirm"])
  expect(problemsIn(said("Rest this garden?", "", "Rest it", "archive")).map((problem) => problem.part)).toEqual(["Confirm"])
  expect(problemsIn(said("Rest this garden?", "Its Tendy stops.", "", "archive")).map((problem) => problem.part)).toEqual(["Confirm"])
})

test("a Confirm's yes has a glyph from the kit, and both its presses do only @Do", () => {
  expect(problemsIn(said("Rest this garden?", "Its Tendy stops.", "Rest it", "skull")).map((problem) => problem.part)).toEqual(["Confirm"])
  expect(problemsIn('root = Confirm("Rest this garden?", "Its Tendy stops.", "Rest it", "archive", @OpenUrl("https://example.com"), @Do("keep"))').map((problem) => problem.part)).toEqual(["Confirm"])
})
