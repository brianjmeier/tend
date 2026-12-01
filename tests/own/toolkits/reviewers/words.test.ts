import { describe, expect, test } from "bun:test"

import { conflictLine, failingLine } from "./words"

const HEAD = "abc1234def5678"

describe("the fixed lines an author reads say each thing once, in two short sentences", () => {
  test("conflicts name the base", () => {
    expect(conflictLine("main")).toBe("This pull request conflicts with `main`. It is reviewed once the conflicts are resolved.")
  })

  test("several failing checks are named, at the head's short commit", () => {
    expect(failingLine(["lint", "unit"], HEAD)).toBe("The checks lint and unit fail at `abc1234`. This pull request is reviewed once they pass.")
    expect(failingLine(["docs", "lint", "unit"], HEAD)).toBe("The checks docs, lint and unit fail at `abc1234`. This pull request is reviewed once they pass.")
  })

  test("one failing check is named alone", () => {
    expect(failingLine(["unit"], HEAD)).toBe("The check unit fails at `abc1234`. This pull request is reviewed once it passes.")
  })

  test("failing checks GitHub names none of", () => {
    expect(failingLine([], HEAD)).toBe("This pull request's checks fail at `abc1234`. It is reviewed once they pass.")
  })
})
