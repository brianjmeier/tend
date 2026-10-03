import { expect, test } from "bun:test"

import { guidanceFactOf } from "./guidance-facts"

const HASH = "a".repeat(64)
const launchFile = (name: string) => `/state/conversations/sess-1.launch-files/${HASH}-${name}`

const skill = (name: string, path: string, at: "location" | "sourceInfo" | "nested" = "sourceInfo") => ({
  name: `skill:${name}`,
  description: `The ${name} skill`,
  source: "skill",
  ...(at === "location" ? { location: path } : at === "sourceInfo" ? { location: "path", sourceInfo: { path } } : { location: "path", sourceInfo: { skill: { filePath: path } } }),
})

test("a skill registered from Tend's private launch files is the supplied-guidance fact", () => {
  const fact = guidanceFactOf({
    commands: [
      { name: "session-name", description: "Name it", source: "extension" },
      skill("tend-board", launchFile("tend-board.md")),
      skill("my-pairing", launchFile("tend-pairing.md"), "nested"),
    ],
  })
  expect(fact).not.toBeNull()
  expect(fact!.supplied).toEqual(["tend-board", "my-pairing"])
  expect(fact!.discovered).toEqual([])
  expect(fact!.line).toContain("tend-board, my-pairing")
  expect(fact!.line).toContain("registration only")
  expect(fact!.line).toMatch(/not proof/)
})

test.each([
  "/state/conversations/sess-1/tend-skills/skills/day-assistant/SKILL.md",
  "/state/conversations/sess-1-switch/tend-skills/skills/day-assistant/SKILL.md",
])("a skill registered from a run's native layout is supplied by Tend: %s", (path) => {
  const fact = guidanceFactOf({ commands: [skill("day-assistant", path)] })
  expect(fact!.supplied).toEqual(["day-assistant"])
  expect(fact!.discovered).toEqual([])
})

test("the location string alone can name the launch file", () => {
  const fact = guidanceFactOf({ commands: [skill("authored", launchFile("tend-pairing.md"), "location")] })
  expect(fact!.supplied).toEqual(["authored"])
})

test("Pi's own skills are reported apart from Tend-supplied ones, never as Tend's", () => {
  const fact = guidanceFactOf({ commands: [{ name: "skill:fake", description: "A fake skill", source: "skill", location: "user" }] })
  expect(fact!.supplied).toEqual([])
  expect(fact!.discovered).toEqual(["fake"])
  expect(fact!.line).toContain("No Tend-supplied guidance")
  expect(fact!.line).toContain("fake")
  expect(fact!.line).not.toContain("default")
})

test("no skill commands is an honest 'none registered', never a claim of the default", () => {
  const fact = guidanceFactOf({ commands: [{ name: "fork", source: "extension" }] })
  expect(fact).toEqual({ supplied: [], discovered: [], line: expect.stringContaining("No skill guidance is registered") })
  expect(fact!.line).not.toContain("default")
  expect(fact!.line).not.toContain("tend-pairing")
})

test("a malformed answer yields no fact and never throws", () => {
  for (const answer of [undefined, null, 42, "commands", [], {}, { commands: null }, { commands: "skill:x" }, { commands: { commands: [] } }]) {
    expect(guidanceFactOf(answer)).toBeNull()
  }
  /* Malformed entries inside a well-formed list are skipped, not fatal. */
  const cyclic: Record<string, unknown> = {}
  cyclic.self = cyclic
  const fact = guidanceFactOf({
    commands: [null, 7, "skill:str", { source: "skill" }, { name: 3, source: "skill" }, { name: "skill:cyclic", source: "skill", sourceInfo: cyclic }, skill("ok", launchFile("tend-pairing.md"))],
  })
  expect(fact!.supplied).toEqual(["ok"])
  expect(fact!.discovered).toEqual(["cyclic"])
})
