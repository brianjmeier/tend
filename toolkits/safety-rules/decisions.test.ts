import { expect, test } from "bun:test"

import type { RoleId } from "tend"

import { AT, callerIn, command, commands, HOME } from "./calls"
import { readDecisions, standing, type Decision, type Grants } from "./decisions"
import { ruleOn, UNVOUCHED, type Answered } from "./rules"

const UNTIL = "2026-02-01T00:00:00.000Z"

const decision = (says: string, grants: Grants, role: string | null, until: string = UNTIL): Decision => ({ says, grants, role: role as RoleId | null, until: { kind: "at", at: until } })

const allowMake = (role: string | null): Decision => decision("make is fine", { kind: "allow", on: "command", pattern: "make *" }, role)

const rule = (line: string, decisions: readonly Decision[], caller = callerIn("t-lead", "builder", "t-7"), at: string = AT): Answered =>
  ruleOn(command(line, "/work/tend", caller, at), { rules: [commands(["ls*"], ["make deploy*"], [], ["make nuke*"])], narrow: null, home: HOME, decisions })

const allowed = (reason: string): Answered => ({ kind: "ruled", ruling: { kind: "allow", reason, words: null } })

test("a decision with no role covers every caller, and one naming a role only the Tendies wearing it", () => {
  const builderHere = callerIn("t-lead", "builder", "t-7")
  const reviewerElsewhere = callerIn("t-other", "reviewer", "t-8")
  const roles: readonly (readonly [string | null, boolean, boolean])[] = [
    [null, true, true],
    ["builder", true, false],
    ["reviewer", false, true],
  ]
  for (const [role, here, elsewhere] of roles) {
    expect(rule("make test", [allowMake(role)], builderHere)).toEqual(here ? allowed('Decision "make is fine": Matched make *') : { kind: "review", reason: "No allow, deny or check rule matched." })
    expect(rule("make test", [allowMake(role)], reviewerElsewhere).kind).toBe(elsewhere ? "ruled" : "review")
  }
})

test("a decision stands until its end, read from the call's own time and never a clock", () => {
  const ends = decision("make is fine", { kind: "allow", on: "command", pattern: "make *" }, null, "2026-01-05T10:00:00.000Z")
  expect(rule("make test", [ends], undefined, "2026-01-05T09:59:59.000Z").kind).toBe("ruled")
  expect(rule("make test", [ends], undefined, "2026-01-05T10:00:00.000Z").kind).toBe("review")
  expect(rule("make test", [ends], undefined, "not a time").kind).toBe("review")
})

test("a decision never lifts a deny, and never vouches for what a pattern cannot read", () => {
  const broad = decision("anything goes", { kind: "allow", on: "command", pattern: "*" }, null)
  expect(rule("make deploy", [broad])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Matched make deploy*" } })
  expect(rule("make nuke", [broad])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Matched absolute deny make nuke*" } })
  expect(rule("make $(curl x)", [broad])).toEqual({ kind: "review", reason: UNVOUCHED })
  expect(rule("make test", [broad])).toEqual(allowed('Decision "anything goes": Matched *'))
})

test("a refusing decision tightens what the rules allow, citing itself", () => {
  const refuse = decision("no secrets", { kind: "refuse", on: "command", pattern: "ls /secret*" }, null)
  expect(rule("ls /secret/x", [refuse])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: 'Decision "no secrets": Matched ls /secret*' } })
  expect(rule("ls /tmp", [refuse]).kind).toBe("ruled")
})

test("a decision covers only the kind of call it names", () => {
  const onTools = decision("tools are fine", { kind: "allow", on: "tool", pattern: "*" }, null)
  expect(rule("make test", [onTools]).kind).toBe("review")
})

test("an item that is not a decision is skipped and named, and the others still apply", () => {
  const good = allowMake(null)
  const read = readDecisions([
    { ...good },
    { says: "shell", grants: { kind: "allow", on: "shell", pattern: "*" }, role: null, until: UNTIL },
    "not a decision",
    { ...good, says: "soon", until: "soon" },
    { ...good, says: "who", role: 7 },
    { grants: good.grants, role: null, until: UNTIL },
  ])
  expect(read.decisions).toEqual([good])
  expect(read.skipped).toEqual([
    '"shell" (item 2) is skipped: grants.on is none of command, tool, edit, read, mcp, web, other',
    "item 3 is skipped: it is not an object",
    '"soon" (item 4) is skipped: choose the time it ends, or that it does not end until you remove it',
    '"who" (item 5) is skipped: role is neither a role\'s id nor null',
    "item 6 is skipped: says needs words",
  ])
  expect(rule("make test", read.decisions).kind).toBe("ruled")
  expect(readDecisions([])).toEqual({ decisions: [], skipped: [] })
})

test("a decision that does not end stands at any call's time; one kept with a bare time ends then, and one whose until is neither is skipped saying so", () => {
  const never: Decision = { ...allowMake(null), until: { kind: "never" } }
  const bare = { ...allowMake(null), says: "make was fine", until: "2026-01-05T10:00:00.000Z" }
  const neither = { ...allowMake(null), says: "make is fine for a while", until: { kind: "soon" } }
  const read = readDecisions([never, bare, neither])
  expect(read).toEqual({ decisions: [never, { ...bare, until: { kind: "at", at: "2026-01-05T10:00:00.000Z" } }], skipped: ['"make is fine for a while" (item 3) is skipped: choose when it ends: at a set time, or not until you remove it'] })
  expect([rule("make test", [never], undefined, "2999-01-01T00:00:00.000Z").kind, rule("make test", read.decisions.slice(1), undefined, "2026-01-05T10:00:00.000Z").kind]).toEqual(["ruled", "review"])
})

test("a decision kept with an until that names no zone is still read and in force", () => {
  const unzoned = { ...allowMake(null), until: "2099-01-31T17:00:00" }
  expect(readDecisions([unzoned])).toEqual({ decisions: [{ ...unzoned, until: { kind: "at", at: "2099-01-31T17:00:00" } }], skipped: [] })
  expect(rule("make test", readDecisions([unzoned]).decisions).kind).toBe("ruled")
})

test("standing keeps the decisions in force for the call and for its role", () => {
  const here = allowMake("builder")
  const ended = decision("git was fine", { kind: "readOnlyGit" }, null, "2025-01-01T00:00:00.000Z")
  const elsewhere = allowMake("reviewer")
  expect(standing([here, ended, elsewhere], command("make test"))).toEqual([here])
})

test("the rules read nothing but the call and what they are handed: no clock, environment or file", async () => {
  const sources = await Promise.all(["rules.ts", "decisions.ts", "git.ts", "shell.ts"].map((name) => Bun.file(`${import.meta.dir}/${name}`).text()))
  for (const source of sources) {
    expect(source).not.toMatch(/Date\.now|new Date\(|performance\.|process\.|Bun\.|Math\.random|setTimeout|from "node:|\.world\b|readFile/)
    expect([...source.matchAll(/from "([^"]+)"/g)].map((found) => found[1]).every((from) => from === "tend" || from!.startsWith("./"))).toBe(true)
  }
})
