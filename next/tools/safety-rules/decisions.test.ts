import { expect, test } from "bun:test"

import type { RoleId, TendyId } from "tend"

import { AT, callerIn, command, commands, HOME } from "./calls"
import { readDecisions, standing, type Decision, type Grants, type Scope } from "./decisions"
import { ruleOn, UNVOUCHED, type Answered } from "./rules"

const UNTIL = "2026-02-01T00:00:00.000Z"

const decision = (id: string, grants: Grants, scope: Scope, until: string = UNTIL): Decision => ({ id, says: "the person's words", grants, scope, until, savedAt: AT, replaces: [] })

const allowMake = (scope: Scope): Decision => decision("dec-make", { kind: "allow", on: "command", pattern: "make *" }, scope)

const rule = (line: string, decisions: readonly Decision[], caller = callerIn("t-lead", "builder", "t-7"), at: string = AT): Answered =>
  ruleOn(command(line, "/work/tend", caller, at), { rules: commands(["ls*"], ["make deploy*"], [], ["make nuke*"]), narrow: null, home: HOME, decisions, project: null })

const allowed = (reason: string): Answered => ({ kind: "ruled", ruling: { kind: "allow", reason, words: null } })

test("a decision applies only in the scope it was saved for", () => {
  const builderHere = callerIn("t-lead", "builder", "t-7")
  const reviewerElsewhere = callerIn("t-other", "reviewer", "t-8")
  const scopes: readonly (readonly [Scope, boolean, boolean])[] = [
    [{ kind: "everyone" }, true, true],
    [{ kind: "garden", garden: "t-lead" as TendyId }, true, false],
    [{ kind: "garden", garden: "t-8" as TendyId }, false, true],
    [{ kind: "role", role: "builder" as RoleId }, true, false],
    [{ kind: "role", role: "reviewer" as RoleId }, false, true],
    [{ kind: "project", project: "Billing" }, false, false],
  ]
  for (const [scope, here, elsewhere] of scopes) {
    expect(rule("make test", [allowMake(scope)], builderHere)).toEqual(here ? allowed("Decision dec-make: Matched make *") : { kind: "review", reason: "No allow, deny or check rule matched." })
    expect(rule("make test", [allowMake(scope)], reviewerElsewhere).kind).toBe(elsewhere ? "ruled" : "review")
  }
})

test("a decision stands until its end, read from the call's own time and never a clock", () => {
  const ends = decision("dec-make", { kind: "allow", on: "command", pattern: "make *" }, { kind: "everyone" }, "2026-01-05T10:00:00.000Z")
  expect(rule("make test", [ends], undefined, "2026-01-05T09:59:59.000Z").kind).toBe("ruled")
  expect(rule("make test", [ends], undefined, "2026-01-05T10:00:00.000Z").kind).toBe("review")
  expect(rule("make test", [ends], undefined, "not a time").kind).toBe("review")
})

test("a decision never lifts a deny, and never vouches for what a pattern cannot read", () => {
  const broad = decision("dec-all", { kind: "allow", on: "command", pattern: "*" }, { kind: "everyone" })
  expect(rule("make deploy", [broad])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Matched make deploy*" } })
  expect(rule("make nuke", [broad])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Matched absolute deny make nuke*" } })
  expect(rule("make $(curl x)", [broad])).toEqual({ kind: "review", reason: UNVOUCHED })
  expect(rule("make test", [broad])).toEqual(allowed("Decision dec-all: Matched *"))
})

test("a refusing decision tightens what the rules allow, citing itself", () => {
  const refuse = decision("dec-no-ls", { kind: "refuse", on: "command", pattern: "ls /secret*" }, { kind: "everyone" })
  expect(rule("ls /secret/x", [refuse])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Decision dec-no-ls: Matched ls /secret*" } })
  expect(rule("ls /tmp", [refuse]).kind).toBe("ruled")
})

test("a decision covers only the kind of call it names", () => {
  const onTools = decision("dec-tools", { kind: "allow", on: "tool", pattern: "*" }, { kind: "everyone" })
  expect(rule("make test", [onTools]).kind).toBe("review")
})

test("a malformed stored decision is skipped and named, and the others still apply", () => {
  const good = allowMake({ kind: "everyone" })
  const read = readDecisions([
    { ...good },
    { id: "dec-bad", says: "x", grants: { kind: "allow", on: "shell", pattern: "*" }, scope: { kind: "everyone" }, until: UNTIL, savedAt: AT, replaces: [] },
    "not a decision",
    { ...good, id: "dec-late", until: "soon" },
    { ...good, id: "dec-who", scope: { kind: "garden" } },
  ])
  expect(read.decisions).toEqual([good])
  expect(read.skipped).toEqual([
    "dec-bad (entry 2) is skipped: grants.on is none of command, tool, edit, read, mcp, web, other",
    "entry 3 is skipped: it is not an object",
    "dec-late (entry 4) is skipped: until or savedAt is not a date and time",
    "dec-who (entry 5) is skipped: a garden scope names what it is for",
  ])
  expect(rule("make test", read.decisions).kind).toBe("ruled")
  expect(readDecisions({ decisions: [] })).toEqual({ decisions: [], skipped: ["the store's decisions are not a list, so none applies"] })
  expect(readDecisions(null)).toEqual({ decisions: [], skipped: [] })
})

test("standing keeps the decisions in force for the call and in its scope", () => {
  const here = allowMake({ kind: "role", role: "builder" as RoleId })
  const ended = decision("dec-old", { kind: "readOnlyGit" }, { kind: "everyone" }, "2025-01-01T00:00:00.000Z")
  expect(standing([here, ended], command("make test"), null)).toEqual([here])
})

test("the rules read nothing but the call and what they are handed: no clock, environment or file", async () => {
  const sources = await Promise.all(["rules.ts", "decisions.ts", "git.ts", "shell.ts"].map((name) => Bun.file(`${import.meta.dir}/${name}`).text()))
  for (const source of sources) {
    expect(source).not.toMatch(/Date\.now|new Date\(|performance\.|process\.|Bun\.|Math\.random|setTimeout|from "node:|\.world\b|readFile/)
    expect([...source.matchAll(/from "([^"]+)"/g)].map((found) => found[1]).every((from) => from === "tend" || from!.startsWith("./"))).toBe(true)
  }
})
