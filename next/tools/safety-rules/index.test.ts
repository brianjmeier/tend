import { expect, test } from "bun:test"

import { defineRole, doneAll, type Answer, type CheckId, type GatedCall, type Json, type Tend } from "tend"
import { garden, type Garden } from "tend/testing"

import safetyRulesTool, { safetyRules } from "./index"

const CALLS = ["safety-rules.classify", "safety-rules.decisions", "safety-rules.save", "safety-rules.remove"]
const RULES_AT = "/home/permissions.json"
const HOME = "/Users/person"

type Press = { readonly call: string; readonly input: Json; answer: Answer | null }

const planted = () => {
  const presses: Press[] = []
  const gate = defineRole({
    id: "gate",
    tools: CALLS,
    listens: [],
    supervises: [
      {
        id: "the-persons-press",
        when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" && call.gated.call === "safety-rules.decisions" ? (presses.shift() ?? null) : null),
        then: async (tend: Tend, _call: GatedCall, press: Press) => {
          press.answer = await tend.call(press.call, press.input)
          return { kind: "allow", reason: "the person pressed", words: null }
        },
      },
    ],
    skills: [],
    settings: [],
    secrets: [],
    template: "blank",
    helpers: [],
    supervisedBy: [],
    worksIn: { kind: "folder" },
  })
  const builder = defineRole({ id: "builder", tools: CALLS, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })
  const g = garden({ tools: [safetyRulesTool], roles: [gate, builder] })
  g.supervise(g.home, "gate")
  const person = g.wear("builder")
  const press = async (call: string, input: Json): Promise<Answer | null> => {
    const pressed: Press = { call, input, answer: null }
    presses.push(pressed)
    await person.call("safety-rules.decisions", {})
    return pressed.answer
  }
  return { g, person, press }
}

const homed = (tend: Tend, home: string): void => {
  const env = tend.world.env as unknown as { set(name: string, value: string): void }
  env.set("HOME", home)
}

const write = (tend: Tend, path: string, value: Json | string): Promise<void> =>
  tend.world.files.writeAtomic(path, new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)))

const ready = async (g: Garden, tend: Tend, file: Json) => {
  g.choose("safety-rules.rulesFile", RULES_AT)
  homed(tend, HOME)
  await write(tend, RULES_AT, file)
}

const SAVE = { says: "Read-only git is fine for everyone this month.", grants: "readOnlyGit", on: "command", pattern: "", scope: "everyone", within: "", until: "2026-02-01T00:00:00.000Z", replaces: [] }

const fieldOf = (answer: Answer | null, field: string): Json => {
  if (answer === null || answer.kind !== "done") throw new Error(`no done answer: ${JSON.stringify(answer)}`)
  return answer.done[field] ?? null
}

const whyOf = (answer: Answer | null): string => (answer !== null && answer.kind === "refused" ? answer.refusal.why : `not refused: ${JSON.stringify(answer)}`)

const idsOf = async (tend: Tend): Promise<readonly Json[]> => (fieldOf(await tend.call("safety-rules.decisions", {}), "decisions") as { readonly id: string }[]).map((one) => one.id)

test("the person's decisions are saved, listed, replaced and removed through the calls", async () => {
  const { g, press } = planted()
  const reader = g.wear("builder")
  const first = fieldOf(await press("safety-rules.save", SAVE), "saved")
  const second = fieldOf(await press("safety-rules.save", { ...SAVE, grants: "allow", pattern: "make *" }), "saved")
  expect(await idsOf(reader)).toEqual([first, second])
  const listed = fieldOf(await reader.call("safety-rules.decisions", {}), "decisions") as readonly { readonly inForce: boolean; readonly scope: Json }[]
  expect(listed.map((one) => one.inForce)).toEqual([true, true])
  expect(fieldOf(await reader.call("safety-rules.decisions", {}), "skipped")).toEqual([])
  const third = await press("safety-rules.save", { ...SAVE, says: "Read-only git, and make, for everyone.", replaces: [first, second] })
  expect(fieldOf(third, "ended")).toEqual([first, second])
  expect(await idsOf(reader)).toEqual([fieldOf(third, "saved")])
  expect(fieldOf(await press("safety-rules.remove", { id: fieldOf(third, "saved") }), "removed")).toBe(fieldOf(third, "saved"))
  expect(await idsOf(reader)).toEqual([])
})

test("a decision is the person's: a Tendy's own save or remove is refused", async () => {
  const { person } = planted()
  expect(whyOf(await person.call("safety-rules.save", SAVE))).toBe("A decision is the person's own: only their press, through the Safety role, saves or removes one.")
  expect(whyOf(await person.call("safety-rules.remove", { id: "dec-x" }))).toBe("A decision is the person's own: only their press, through the Safety role, saves or removes one.")
})

test("a save that cannot stand is refused and writes nothing", async () => {
  const { g, press } = planted()
  const reader = g.wear("builder")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, until: "2025-01-01T00:00:00.000Z" }))).toBe("a decision ends in the future: 2025-01-01T00:00:00.000Z is not a date and time to come")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, pattern: "git *" }))).toBe("a readOnlyGit decision is on command and names no pattern")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, grants: "allow" }))).toBe("an allow or refuse decision names the pattern it covers")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, scope: "garden", within: "lead" }))).toBe("lead is not a Tendy's id")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, replaces: ["dec-nope"] }))).toBe("dec-nope is no saved decision: read them with safety-rules.decisions")
  const billing = fieldOf(await press("safety-rules.save", { ...SAVE, scope: "project", within: "Billing" }), "saved")
  expect(whyOf(await press("safety-rules.save", { ...SAVE, scope: "project", within: "RLS fail-closed", replaces: [billing] }))).toBe(
    `${String(billing)} is not a decision of the project RLS fail-closed: a project's decision replaces only that project's`,
  )
  expect(await idsOf(reader)).toEqual([billing])
  const unknown = await press("safety-rules.remove", { id: "dec-nope" })
  expect(unknown?.kind === "refused" && unknown.refusal).toEqual({ kind: { kind: "unknown", closest: [billing as string] }, why: "no saved decision is called dec-nope" })
})

test("classify judges a command by the shared rules, the repository's own, and the decisions in force", async () => {
  const { g, press } = planted()
  const tend = g.wear("builder")
  await ready(g, tend, { bash: { allow: ["make *"], denyAbsolute: ["~/.config/tend/*"] } })
  await write(tend, "/repo/.pi/permissions.json", { bash: { deny: ["make deploy*"] } })
  await write(tend, "/garbled/.pi/permissions.json", "{ not json")
  const classify = async (command: string, cwd: string) => tend.call("safety-rules.classify", { command, cwd })
  expect(await classify("make deploy", "/repo")).toEqual(doneAll({ answer: "refuse", reason: "Matched make deploy*" }))
  expect(await classify("make deploy", "/elsewhere")).toEqual(doneAll({ answer: "allow", reason: "Matched make *" }))
  expect(await classify("make deploy", "/garbled")).toEqual(doneAll({ answer: "allow", reason: "Matched make *" }))
  expect(await classify(`${HOME}/.config/tend/x.sh`, "/repo")).toEqual(doneAll({ answer: "refuse", reason: "Matched absolute deny ~/.config/tend/*" }))
  expect(await classify("git log -1", "/repo")).toEqual(doneAll({ answer: "review", reason: "No allow, deny or check rule matched." }))
  const saved = fieldOf(await press("safety-rules.save", SAVE), "saved")
  expect(await classify("git log -1", "/repo")).toEqual(doneAll({ answer: "allow", reason: `Decision ${String(saved)}: read-only git` }))
})

test("a shared rules file that is gone refuses every call, naming where it was", async () => {
  const { g } = planted()
  const tend = g.wear("builder")
  await ready(g, tend, { bash: { allow: ["*"] } })
  await tend.world.files.remove(RULES_AT)
  const gone = `${RULES_AT} is gone, so Safety judges nothing: put it back or choose another as safety-rules.rulesFile in Home's settings`
  expect(fieldOf(await tend.call("safety-rules.classify", { command: "ls", cwd: "/repo" }), "reason")).toBe(gone)
  expect(fieldOf(await tend.call("safety-rules.classify", { command: "ls", cwd: "/repo" }), "answer")).toBe("refuse")
})

test("the rules file is a path the person types: a text field that starts empty", () => {
  expect(safetyRulesTool.settings.map((setting) => [String(setting.id), setting.default, setting.control])).toEqual([["safety-rules.rulesFile", "", { kind: "text" }]])
})

test("without a rules file set, or without HOME, or with a file that is not rules, classify refuses rather than judge", async () => {
  const { g } = planted()
  const tend = g.wear("builder")
  const reason = async () => fieldOf(await tend.call("safety-rules.classify", { command: "ls", cwd: "/repo" }), "reason")
  expect(await reason()).toBe("set safety-rules.rulesFile in Home's settings: the shared rules file")
  g.choose("safety-rules.rulesFile", RULES_AT)
  await write(tend, RULES_AT, { bash: { allow: ["*"] } })
  expect(await reason()).toBe("Safety needs HOME to expand ~/ in its rules.")
  homed(tend, HOME)
  await write(tend, RULES_AT, "{ nope")
  expect(await reason()).toBe(`${RULES_AT} is not JSON`)
  await write(tend, RULES_AT, { bash: { allow: "ls" } })
  expect(await reason()).toBe(`${RULES_AT}: bash.allow must be a list of patterns`)
})

test("the Safety role answers a gated call with safetyRules.rule, over the stored decisions and the call's project", async () => {
  const { g, press } = planted()
  const role = g.wear("gate")
  await ready(g, role, { bash: { allow: ["ls*"] } })
  await press("safety-rules.save", { ...SAVE, grants: "allow", pattern: "make *", scope: "project", within: "Billing" })
  const call = (line: string): GatedCall => ({ check: "check-9" as CheckId, caller: role.caller, gated: { kind: "command", line, cwd: "/repo" }, at: "2026-01-05T09:00:00.000Z", madeBy: { kind: "caller" } })
  expect(await safetyRules.rule(role, call("ls -la"), null)).toEqual({ kind: "ruled", ruling: { kind: "allow", reason: "Matched ls*", words: null } })
  expect((await safetyRules.rule(role, call("make test"), "Billing")).kind).toBe("ruled")
  expect(await safetyRules.rule(role, call("make test"), null)).toEqual({ kind: "review", reason: "No allow, deny or check rule matched." })
  await role.world.files.remove(RULES_AT)
  expect((await safetyRules.rule(role, call("ls -la"), null)).kind === "ruled").toBe(true)
})
