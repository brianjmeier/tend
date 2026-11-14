import { describe, expect, test } from "bun:test"

import { done, type RoleDeclaration, type RuleDeclaration, type ToolDeclaration } from "tend"
import { garden } from "tend/testing"
import { defineRole, defineTool, type Actions } from "./declare"

const tool = (change: Partial<ToolDeclaration<Actions>>): ToolDeclaration<Actions> => ({
  id: "hours",
  settings: [{ id: "hours.week", label: "Working hours", default: { zone: "UTC", days: [1, 2, 3, 4, 5], start: 9, end: 18 }, control: { kind: "json" } }],
  secrets: [],
  actions: { now: { says: "The time on the person's clock.", input: {}, onlyReads: true, call: async () => done("working", true) } },
  ended: async () => {},
  ...change,
})

const role = (change: Partial<RoleDeclaration>): RoleDeclaration => ({
  id: "builder",
  runs: "program",
  tools: ["hours.now"],
  rules: [{ id: "greet", says: "Says hello when it starts.", wakesOn: ["started"], run: async () => ({ kind: "settled" }) }],
  skills: [],
  settings: [],
  secrets: [],
  template: "agent",
  helpers: ["builder"],
  ...change,
})

describe("defineTool checks the declaration when the file loads", () => {
  test("a good declaration loads", () => {
    expect(defineTool(tool({})).id).toBe("hours" as never)
  })

  test("a bad id is named with the field at fault", () => {
    expect(() => defineTool(tool({ id: "hours now" }))).toThrow('tool "hours now": id not a ToolId')
    expect(() => defineTool(tool({ id: "hours.now" }))).toThrow('tool "hours.now": id not a ToolId')
  })

  test("a setting or secret not declared under the tool's own id is refused", () => {
    const stray = { id: "other.week", label: "Working hours", default: 1, control: { kind: "json" } } as const
    expect(() => defineTool(tool({ settings: [stray] }))).toThrow('tool "hours": settings[0].id other.week is not declared under hours')
    expect(() => defineTool(tool({ secrets: [{ id: "hoursly", label: "Token" }] }))).toThrow('tool "hours": secrets[0].id hoursly is not declared under hours')
  })

  test("a setting whose default its own field cannot write is refused", () => {
    const week = { id: "hours.zone", label: "Zone", default: 3, control: { kind: "text" } } as const
    expect(() => defineTool(tool({ settings: [week] }))).toThrow('tool "hours": settings[0].default cannot be written by its own text field')
  })

  test("two settings with one id, an action input outside the schema grammar, and a tool with no actions are refused", () => {
    const week = { id: "hours.week", label: "Week", default: 1, control: { kind: "json" } } as const
    expect(() => defineTool(tool({ settings: [week, week] }))).toThrow('tool "hours": settings and secrets names hours.week twice')
    const dated = { now: { says: "Now.", input: { when: { type: "date" } } as never, onlyReads: true, call: async () => done("working", true) } }
    expect(() => defineTool(tool({ actions: dated }))).toThrow('tool "hours": actions.now.input')
    expect(() => defineTool(tool({ actions: {} }))).toThrow('tool "hours": actions must hold at least one action')
  })

  test("an action's input type is its schema's, so the schema and the type cannot drift", () => {
    defineTool({
      id: "typed",
      settings: [],
      secrets: [],
      actions: {
        add: {
          says: "Adds.",
          input: { name: "string", by: { type: "number", optional: true }, mode: { type: "string", enum: ["one", "all"] } },
          onlyReads: false,
          call: async (_cx, input) => {
            const name: string = input.name
            const by: number | undefined = input.by
            const mode: "one" | "all" = input.mode
            // @ts-expect-error
            const missing = input.missing
            return done("added", [name, by ?? 1, mode, String(missing)])
          },
        },
      },
      ended: async () => {},
    })
  })

  test("the declaration comes back deeply frozen", () => {
    const loaded = defineTool(tool({}))
    expect(Object.isFrozen(loaded)).toBe(true)
    expect(Object.isFrozen(loaded.settings[0]?.default)).toBe(true)
    expect(Object.isFrozen(loaded.actions.now)).toBe(true)
  })
})

describe("defineRole checks the declaration when the file loads", () => {
  test("a good declaration loads, frozen", () => {
    const loaded = defineRole(role({}))
    expect(loaded.rules.map((rule) => rule.id)).toEqual(["greet"] as never)
    expect(Object.isFrozen(loaded.rules[0])).toBe(true)
  })

  test("each fault names the role and the field", () => {
    expect(() => defineRole(role({ id: "" }))).toThrow('role "": id not a RoleId')
    expect(() => defineRole(role({ tools: ["hours"] }))).toThrow('role "builder": tools[0] not a CallName')
    expect(() => defineRole(role({ runs: "model" as never }))).toThrow('role "builder": runs must be "program" or "code"')
    expect(() => defineRole(role({ template: "an agent" }))).toThrow('role "builder": template not a TemplateId')
    expect(() => defineRole(role({ settings: [{ id: "hours.week", label: "Week", default: 1, control: { kind: "json" } }] }))).toThrow(
      'role "builder": settings[0].id hours.week is not declared under builder',
    )
  })

  test("two rules with one name, and a rule that wakes on nothing, are refused", () => {
    const greet: RuleDeclaration = { id: "greet", says: "Says hello.", wakesOn: ["started"], run: async () => ({ kind: "settled" }) }
    expect(() => defineRole(role({ rules: [greet, greet] }))).toThrow('role "builder": rules names greet twice')
    expect(() => defineRole(role({ rules: [{ ...greet, wakesOn: [] }] }))).toThrow('role "builder": rules[0].wakesOn wakes greet on nothing')
    expect(() => defineRole(role({ rules: [{ ...greet, wakesOn: ["dusk" as never] }] }))).toThrow("rules[0].wakesOn names dusk")
  })

  test("a skill must be named in the skill grammar and say something", () => {
    expect(() => defineRole(role({ skills: [{ name: "Counting", body: "Count." }] }))).toThrow('role "builder": skills[0].name not a SkillName')
    expect(() => defineRole(role({ skills: [{ name: "counting", body: " " }] }))).toThrow('role "builder": skills[0].body must say something')
  })
})

describe("a declaration holds no state", () => {
  const evaluate = async (again: string): Promise<{ readonly tool: typeof import("./testing/fixture-tool").default; readonly role: typeof import("./testing/fixture-role").default }> => ({
    tool: (await import(`./testing/fixture-tool.ts?${again}`)).default,
    role: (await import(`./testing/fixture-role.ts?${again}`)).default,
  })

  test("a second evaluation of the same declaration is interchangeable with the first for every call", async () => {
    const first = await evaluate("first")
    const second = await evaluate("second")
    expect(first.tool).not.toBe(second.tool)
    const play = async (loaded: typeof first): Promise<unknown> => {
      const planted = garden({ tools: [loaded.tool], roles: [loaded.role] })
      const tend = planted.wear("counter")
      const answers = [await tend.call("tally.add", { name: "cups" }), await tend.call("tally.add", { name: "cups" }), await tend.call("tally.read", { name: "cups" }), await tend.call("tally.hold", {})]
      const ran = await planted.emit(tend, { kind: "started" })
      return { answers, ran, record: planted.record() }
    }
    expect(await play(second)).toEqual(await play(first))
  })

  test("state written through the first evaluation is read through the second, as when the daemon swaps a file's code", async () => {
    const first = await evaluate("before")
    const second = await evaluate("after")
    const planted = garden({ tools: [first.tool], roles: [first.role] })
    await planted.wear("counter").call("tally.add", { name: "cups" })
    planted.swap({ kind: "tool", tool: second.tool })
    planted.swap({ kind: "role", role: second.role })
    expect(await planted.wear("counter").call("tally.read", { name: "cups" })).toEqual(done("count", 1))
  })
})
