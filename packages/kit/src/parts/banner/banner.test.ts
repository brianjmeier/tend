import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a Banner is one of four kinds and holds only presses, or none", () => {
  expect(problemsIn('root = Banner("old-mini is out of reach", "Nothing was running there.", "reach", [])')).toEqual([])
  expect(problemsIn('root = Banner("An update is ready", "Nothing running gets interrupted.", "update", [Press("Restart to update", "retry", @Do("restart"))])')).toEqual([])
  expect(problemsIn('root = Banner("Late", "It is late.", "late", [])').map((problem) => problem.part)).toEqual(["Banner"])
  expect(problemsIn('root = Banner("An update is ready", "Nothing running gets interrupted.", "update", [Text("Restart")])').map((problem) => problem.message)).toEqual(["holds only Press, so the Text put in it is left out"])
})
