import { expect, test } from "bun:test"

import { defineRole, doneAll, type Answer, type CheckId, type GatedCall, type Json, type Tend } from "tend"
import { garden, type Garden } from "tend/testing"

import safetyRulesTool, { safetyRules } from "./index"

const CALLS = ["safety-rules.classify", "safety-rules.decisions"]
const HOME = "/Users/person"

const planted = () => {
  const builder = defineRole({ id: "builder", tools: CALLS, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } })
  const g = garden({ tools: [{ ...safetyRulesTool, supervises: null }], roles: [builder] })
  return { g }
}

const homed = (tend: Tend, home: string): void => {
  const env = tend.world.env as unknown as { set(name: string, value: string): void }
  env.set("HOME", home)
}

const write = (tend: Tend, path: string, value: Json | string): Promise<void> =>
  tend.world.files.writeAtomic(path, new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)))

const ready = (g: Garden, tend: Tend, rules: Json): void => {
  g.choose("safety-rules.rules", rules)
  homed(tend, HOME)
}

const READ_ONLY_GIT = { says: "Read-only git is fine for everyone this month.", grants: { kind: "readOnlyGit" }, role: null, until: "2026-02-01T00:00:00.000Z" }

const fieldOf = (answer: Answer | null, field: string): Json => {
  if (answer === null || answer.kind !== "done") throw new Error(`no done answer: ${JSON.stringify(answer)}`)
  return answer.done[field] ?? null
}


const STARTS = { says: "", grants: { kind: "allow", on: "command", pattern: "" }, role: null, until: "" }

const declaredAs = (id: string) => {
  const declared = safetyRulesTool.settings.find((setting) => String(setting.id) === id)
  if (declared === undefined) throw new Error(`the tool declares no ${id}`)
  return declared
}

test("the decisions are a list setting the person chooses on a garden, titled by what each says, empty until chosen, and a new one starts as a decision with nothing filled in", () => {
  const declared = declaredAs("safety-rules.decisions")
  expect([declared.default, declared.control]).toEqual([[], { kind: "list", titledBy: "says", starts: STARTS }])
})

test("the decisions accept a list in which every item is a decision, one whose time has passed too", () => {
  const { refuses } = declaredAs("safety-rules.decisions")
  const passed = { ...READ_ONLY_GIT, says: "Git was fine last year.", until: "2025-01-01T00:00:00.000Z" }
  expect([refuses([]), refuses([READ_ONLY_GIT, passed, { ...READ_ONLY_GIT, role: "fixer" }])]).toEqual([null, null])
})

test("the decisions refuse a list with an item that is not a decision, naming the first by its title, or by its place where it has none, in the words a skipped item is named by", () => {
  const { refuses } = declaredAs("safety-rules.decisions")
  const undated = { ...READ_ONLY_GIT, says: "Undated.", until: "soon" }
  expect(refuses([READ_ONLY_GIT, undated, "not a decision"])).toBe('"Undated." (item 2) is not a decision: until needs a date and time, like 2027-01-31T17:00:00Z')
  expect(refuses([READ_ONLY_GIT, "not a decision", undated])).toBe("item 2 is not a decision: it is not an object")
  expect(refuses([STARTS])).toBe("item 1 is not a decision: says needs words")
  expect(refuses([{ ...STARTS, says: "make is fine" }])).toBe('"make is fine" (item 1) is not a decision: until needs a date and time, like 2027-01-31T17:00:00Z')
  expect(refuses([{ ...STARTS, says: "make is fine", until: READ_ONLY_GIT.until }])).toBe('"make is fine" (item 1) is not a decision: grants.pattern needs a pattern')
})

test("the decisions call lists those in force for the caller's garden, and names each item that is not a decision", async () => {
  const { g } = planted()
  const reader = g.wear("builder")
  expect(await reader.call("safety-rules.decisions", {})).toEqual(doneAll({ decisions: [], skipped: [] }))
  const ended = { ...READ_ONLY_GIT, says: "Git was fine last year.", until: "2025-01-01T00:00:00.000Z" }
  const forFixers = { ...READ_ONLY_GIT, says: "Fixers may read git.", role: "fixer" }
  g.choose("safety-rules.decisions", [READ_ONLY_GIT, ended, forFixers, { says: "No grants." }])
  expect(await reader.call("safety-rules.decisions", {})).toEqual(doneAll({ decisions: [READ_ONLY_GIT, forFixers], skipped: ['"No grants." (item 4) is skipped: until needs a date and time, like 2027-01-31T17:00:00Z'] }))
})

test("classify judges a command by the shared rules, the repository's own, and the decisions in force", async () => {
  const { g } = planted()
  const tend = g.wear("builder")
  ready(g, tend, { bash: { allow: ["make *"], denyAbsolute: ["~/.config/tend/*"] } })
  await write(tend, "/repo/.pi/permissions.json", { bash: { deny: ["make deploy*"] } })
  await write(tend, "/garbled/.pi/permissions.json", "{ not json")
  const classify = async (command: string, cwd: string) => tend.call("safety-rules.classify", { command, cwd })
  expect(await classify("make deploy", "/repo")).toEqual(doneAll({ answer: "refuse", reason: "Matched make deploy*" }))
  expect(await classify("make deploy", "/elsewhere")).toEqual(doneAll({ answer: "allow", reason: "Matched make *" }))
  expect(await classify("make deploy", "/garbled")).toEqual(doneAll({ answer: "allow", reason: "Matched make *" }))
  expect(await classify(`${HOME}/.config/tend/x.sh`, "/repo")).toEqual(doneAll({ answer: "refuse", reason: "Matched absolute deny ~/.config/tend/*" }))
  expect(await classify("git log -1", "/repo")).toEqual(doneAll({ answer: "review", reason: "No allow, deny or check rule matched." }))
  g.choose("safety-rules.decisions", [{ ...READ_ONLY_GIT, until: "2025-01-01T00:00:00.000Z" }, { ...READ_ONLY_GIT, role: "fixer" }, "not a decision"])
  expect(await classify("git log -1", "/repo")).toEqual(doneAll({ answer: "review", reason: "No allow, deny or check rule matched." }))
  g.choose("safety-rules.decisions", [READ_ONLY_GIT])
  expect(await classify("git log -1", "/repo")).toEqual(doneAll({ answer: "allow", reason: `Decision "${READ_ONLY_GIT.says}": read-only git` }))
})

test("the rules accept what the rules decoder reads, and refuse in its words what it does not", () => {
  const { refuses } = declaredAs("safety-rules.rules")
  expect([refuses(declaredAs("safety-rules.rules").default), refuses({ bash: { allow: ["ls"] } }), refuses({})]).toEqual([null, null, null])
  expect([refuses({ bash: { allow: "ls" } }), refuses(["ls"]), refuses({ tend: { files: {} } })]).toEqual(["bash.allow must be a list of patterns", "The rules must be a JSON object.", 'tend names no kind "files"'])
})

test("the rules are a JSON setting whose default has every tier empty", () => {
  const declared = safetyRulesTool.settings.find((setting) => String(setting.id) === "safety-rules.rules")
  const none = { allow: [], deny: [], check: [], denyAbsolute: [] }
  expect([declared?.control, declared?.default]).toEqual([{ kind: "json" }, { bash: none, tend: { edit: none, read: none, mcp: none, web: none, other: none, tend: none } }])
  expect(safetyRulesTool.settings.map((setting) => String(setting.id))).toEqual(["safety-rules.rules", "safety-rules.decisions"])
})

test("with nothing chosen the empty rules allow and deny nothing, so a command goes to review; without HOME, or with a value that is not rules, classify refuses rather than judge", async () => {
  const { g } = planted()
  const tend = g.wear("builder")
  const classified = async () => tend.call("safety-rules.classify", { command: "ls", cwd: "/repo" })
  expect(fieldOf(await classified(), "reason")).toBe("Safety needs HOME to expand ~/ in its rules.")
  homed(tend, HOME)
  expect(await classified()).toEqual(doneAll({ answer: "review", reason: "No allow, deny or check rule matched." }))
  g.choose("safety-rules.rules", { bash: { allow: "ls" } })
  expect(await classified()).toEqual(doneAll({ answer: "refuse", reason: "safety-rules.rules is not rules (bash.allow must be a list of patterns), so Safety judges nothing: choose it again in settings" }))
  g.choose("safety-rules.rules", ["ls"])
  expect(fieldOf(await classified(), "reason")).toBe("safety-rules.rules is not rules (The rules must be a JSON object.), so Safety judges nothing: choose it again in settings")
})

test("the Safety tool's rule answers a gated call with safetyRules.rule, over the decisions chosen for the caller's garden", async () => {
  const { g } = planted()
  const role = g.wear("builder")
  ready(g, role, { bash: { allow: ["ls*"] } })
  g.choose("safety-rules.decisions", [{ says: "make is fine for Builders.", grants: { kind: "allow", on: "command", pattern: "make *" }, role: "builder", until: "2026-02-01T00:00:00.000Z" }])
  const call = (line: string): GatedCall => ({ check: "check-9" as CheckId, caller: role.caller, gated: { kind: "command", line, cwd: "/repo" }, at: "2026-01-05T09:00:00.000Z", madeBy: { kind: "caller" } })
  expect(await safetyRules.rule(role, call("ls -la"))).toEqual({ kind: "ruled", ruling: { kind: "allow", reason: "Matched ls*", words: null } })
  expect(await safetyRules.rule(role, call("make test"))).toEqual({ kind: "ruled", ruling: { kind: "allow", reason: 'Decision "make is fine for Builders.": Matched make *', words: null } })
  expect(await safetyRules.rule(role, call("rm -r x"))).toEqual({ kind: "review", reason: "No allow, deny or check rule matched." })
  g.choose("safety-rules.rules", null)
  expect(await safetyRules.rule(role, call("ls -la"))).toEqual({ kind: "review", reason: "No allow, deny or check rule matched." })
})
