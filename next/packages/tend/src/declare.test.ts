import { describe, expect, test } from "bun:test"

import { done, refusesNothing, type ListenerDeclaration, type RoleDeclaration, type SupervisorDeclaration, type ToolDeclaration } from "tend"
import { garden } from "tend/testing"
import { defineRole, defineTool, type Actions } from "./declare"

const tool = (change: Partial<ToolDeclaration<Actions>>): ToolDeclaration<Actions> => ({
  id: "hours",
  settings: [{ id: "hours.week", label: "Working hours", default: { zone: "UTC", days: [1, 2, 3, 4, 5], start: 9, end: 18 }, control: { kind: "json" }, refuses: refusesNothing }],
  secrets: [],
  actions: { now: { says: "The time on the person's clock.", input: {}, onlyReads: true, call: async () => done("working", true) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  ended: async () => {},
  ...change,
})

const greet: ListenerDeclaration<unknown> = { id: "greet", every: 60_000, when: async () => true, then: async () => ({ kind: "settled" }) }

const role = (change: Partial<RoleDeclaration>): RoleDeclaration => ({
  id: "builder",
  tools: ["hours.now"],
  listens: [greet],
  skills: [],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: ["builder"],
  worksIn: { kind: "folder" },
  ...change,
})

const judge: SupervisorDeclaration<unknown> = { id: "judge", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }

describe("defineTool checks the declaration when the file loads", () => {
  test("a good declaration loads", () => {
    expect(defineTool(tool({})).id).toBe("hours" as never)
  })

  test("a tool says what it supervises: nothing, or what it covers, its supervisors and the helpers they start", () => {
    expect(defineTool(tool({})).supervises).toBeNull()
    const owner = defineTool(tool({ supervises: { covers: "owner", supervisors: [judge], helpers: ["safety-reviewer"] } })).supervises
    const wide = defineTool(tool({ supervises: { covers: "garden", supervisors: [judge], helpers: [] } })).supervises
    expect([owner?.covers, owner?.supervisors.map((one) => one.id), owner?.helpers, wide?.covers, wide?.helpers]).toEqual(["owner", ["judge"], ["safety-reviewer"], "garden", []] as never)
  })

  test("a tool says whether it is a base tool, one every role holds without picking it, and one that does not say does not load or compile", () => {
    expect([defineTool(tool({})).base, defineTool(tool({ base: true })).base]).toEqual([false, true])
    const { base: _base, ...silent } = tool({})
    // @ts-expect-error
    expect(() => defineTool(silent)).toThrow('tool "hours": base must be true, for a tool every role holds, or false, for one a role picks')
  })

  test("a tool that does not say what it supervises does not load, and does not compile", () => {
    const { supervises: _supervises, ...silent } = tool({})
    // @ts-expect-error
    expect(() => defineTool(silent)).toThrow('tool "hours": supervises must be null, when the tool supervises nothing, or { covers, supervisors, helpers }')
  })

  test("what a tool covers is its owner or its garden; its supervisors are named once and each then is a function; a helper is a role id named once", () => {
    const supervising = (supervises: unknown) => () => defineTool(tool({ supervises: supervises as never }))
    expect(supervising({ covers: "everyone", supervisors: [judge], helpers: [] })).toThrow('tool "hours": supervises.covers "everyone" is none of owner, garden')
    expect(supervising({ covers: "owner", supervisors: [], helpers: [] })).toThrow('tool "hours": supervises.supervisors must hold at least one supervisor: a tool that supervises nothing says supervises: null')
    expect(supervising({ covers: "owner", supervisors: [judge, judge], helpers: [] })).toThrow('tool "hours": supervises.supervisors names judge twice')
    expect(supervising({ covers: "owner", supervisors: [{ ...judge, then: "allow" }], helpers: [] })).toThrow('tool "hours": supervises.supervisors[0].then must be a function')
    expect(supervising({ covers: "owner", supervisors: [judge], helpers: ["Safety Reviewer"] })).toThrow('tool "hours": supervises.helpers[0] not a RoleId')
    expect(supervising({ covers: "owner", supervisors: [judge], helpers: ["aide", "aide"] })).toThrow('tool "hours": supervises.helpers names aide twice')
  })

  test("a supervisor's then allows or refuses: a ruling that asks the person does not compile", () => {
    const asking: SupervisorDeclaration<unknown> = {
      id: "asking",
      when: async () => true,
      // @ts-expect-error
      then: async () => ({ kind: "ask", context: "A Tendy wants to write.", question: "Let it?", options: [] }),
    }
    expect(() => defineTool(tool({ supervises: { covers: "owner", supervisors: [asking], helpers: [] } }))).not.toThrow()
  })

  test("a bad id is named with the field at fault", () => {
    expect(() => defineTool(tool({ id: "hours now" }))).toThrow('tool "hours now": id not a ToolId')
    expect(() => defineTool(tool({ id: "hours.now" }))).toThrow('tool "hours.now": id not a ToolId')
  })

  test("a setting or secret not declared under the tool's own id is refused", () => {
    const stray = { id: "other.week", label: "Working hours", default: 1, control: { kind: "json" }, refuses: refusesNothing } as const
    expect(() => defineTool(tool({ settings: [stray] }))).toThrow('tool "hours": settings[0].id other.week is not declared under hours')
    expect(() => defineTool(tool({ secrets: [{ id: "hoursly", label: "Token" }] }))).toThrow('tool "hours": secrets[0].id hoursly is not declared under hours')
  })

  test("a setting says what it accepts with a function, and the SDK's refusesNothing accepts every value", () => {
    const zone = { id: "hours.zone", label: "Zone", default: "UTC", control: { kind: "text" }, refuses: (value: unknown) => (value === "Mars" ? "no clock runs on Mars" : null) } as const
    const [declared] = defineTool(tool({ settings: [zone] })).settings
    expect([declared!.refuses("Mars"), declared!.refuses("UTC")]).toEqual(["no clock runs on Mars", null])
    expect([refusesNothing(null), refusesNothing({ any: ["thing"] })]).toEqual([null, null])
    expect(() => defineTool(tool({ settings: [{ ...zone, refuses: undefined as never }] }))).toThrow('tool "hours": settings[0].refuses must be a function')
    expect(() => defineRole(role({ settings: [{ id: "builder.zone", label: "Zone", default: "UTC", control: { kind: "text" } } as never] }))).toThrow('role "builder": settings[0].refuses must be a function')
  })

  test("a setting whose default it refuses itself is refused when declared, in its own words", () => {
    const zone = { id: "hours.zone", label: "Zone", default: "Mars", control: { kind: "text" }, refuses: (value: unknown) => (value === "Mars" ? "no clock runs on Mars" : null) } as const
    expect(() => defineTool(tool({ settings: [zone] }))).toThrow('tool "hours": settings[0].default is refused by its own refuses: no clock runs on Mars')
  })

  test("a setting whose default its own field cannot write is refused", () => {
    const week = { id: "hours.zone", label: "Zone", default: 3, control: { kind: "text" }, refuses: refusesNothing } as const
    expect(() => defineTool(tool({ settings: [week] }))).toThrow('tool "hours": settings[0].default cannot be written by its own text field')
  })

  test("two settings with one id, an action input outside the schema grammar, and a tool with no actions are refused", () => {
    const week = { id: "hours.week", label: "Week", default: 1, control: { kind: "json" }, refuses: refusesNothing } as const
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
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      ended: async () => {},
    })
  })

  test("a listener is named once, looks every whole number of milliseconds above 0, and its then is handed what its when answered", () => {
    expect(() => defineTool(tool({ listens: [greet, greet] }))).toThrow('tool "hours": listens names greet twice')
    expect(() => defineTool(tool({ listens: [{ ...greet, every: 0 }] }))).toThrow('tool "hours": listens[0].every must be a whole number of milliseconds above 0')
    expect(() => defineTool(tool({ listens: [{ ...greet, every: 1.5 }] }))).toThrow("listens[0].every")
    const lateLeases = async (): Promise<readonly string[] | null> => ["db-1"]
    defineTool({
      id: "typed",
      settings: [],
      secrets: [],
      actions: { now: { says: "Now.", input: {}, onlyReads: true, call: async () => done("now", 1) } },
      listens: [
        {
          id: "late",
          every: 60_000,
          when: lateLeases,
          then: async (_tend, late) => {
            const first: string | undefined = late[0]
            return first === undefined ? { kind: "crashed", words: "no lease" } : { kind: "settled" }
          },
        },
      ],
      publishes: {},
      base: false,
      supervises: null,
      ended: async () => {},
    })
  })

  test("a published value names one of the board shapes and is read every whole number of milliseconds above 0", () => {
    const read = async () => []
    expect(defineTool(tool({ publishes: { leases: { shape: "list", every: 60_000, read } } })).publishes.map((one) => [one.name, one.shape])).toEqual([["leases", "list"]] as never)
    expect(() => defineTool(tool({ publishes: { leases: { shape: "chart", every: 60_000, read } } }))).toThrow('tool "hours": publishes.leases.shape "chart" is none of tendy, asks')
    expect(() => defineTool(tool({ publishes: { "lea.ses": { shape: "list", every: 60_000, read } } }))).toThrow('tool "hours": publishes.lea.ses not a PublishedName')
    expect(() => defineTool(tool({ publishes: { leases: { shape: "list", every: -1, read } } }))).toThrow("publishes.leases.every")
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
    expect(loaded.listens.map((listener) => listener.id)).toEqual(["greet"] as never)
    expect(Object.isFrozen(loaded.listens[0])).toBe(true)
  })

  test("each fault names the role and the field", () => {
    expect(() => defineRole(role({ id: "" }))).toThrow('role "": id not a RoleId')
    expect(() => defineRole(role({ tools: ["hours"] }))).toThrow('role "builder": tools[0] not a CallName')
    expect(() => defineRole(role({ tools: ["hours.now@noon"] }))).toThrow('role "builder": tools[0] not a CallName')
    expect(() => defineRole(role({ template: "agent" }))).toThrow('role "builder": template "agent" names no starter board: name one of home, garden, blank')
    expect(() => defineRole(role({ settings: [{ id: "hours.week", label: "Week", default: 1, control: { kind: "json" }, refuses: refusesNothing }] }))).toThrow(
      'role "builder": settings[0].id hours.week is not declared under builder',
    )
  })

  test("a role's template names a starter board that exists", () => {
    expect(["home", "garden", "blank"].map((template) => defineRole(role({ template })).template)).toEqual(["home", "garden", "blank"])
  })

  test("two listeners with one name are refused", () => {
    expect(() => defineRole(role({ listens: [greet, greet] }))).toThrow('role "builder": listens names greet twice')
  })

  test("a role that still declares supervises or supervisedBy is refused in words: supervising is a tool's", () => {
    const judge: SupervisorDeclaration<unknown> = { id: "judge", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }
    const words = "is a tool's to declare, never a role's: a tool says what it supervises in its own supervises, and every role holds it"
    expect(() => defineRole({ ...role({}), supervises: [judge] } as never)).toThrow(`role "builder": supervises ${words}`)
    expect(() => defineRole({ ...role({}), supervises: [] } as never)).toThrow(`role "builder": supervises ${words}`)
    expect(() => defineRole({ ...role({}), supervisedBy: ["safety"] } as never)).toThrow(`role "builder": supervisedBy ${words}`)
    // @ts-expect-error
    expect(() => defineRole(role({ supervisedBy: [] }))).toThrow(`role "builder": supervisedBy ${words}`)
    expect(Object.keys(defineRole(role({})))).not.toContain("supervises")
  })

  test("a role says where its Tendies work: a folder of their own, or a worktree of the repository one of its own text settings names", () => {
    const repository = { id: "builder.repository", label: "Repository", default: "", control: { kind: "text" }, refuses: refusesNothing } as const
    const colour = { id: "builder.colour", label: "Colour", default: "grey", control: { kind: "select", options: ["grey"] }, refuses: refusesNothing } as const
    expect(defineRole(role({})).worksIn).toEqual({ kind: "folder" })
    expect(defineRole(role({ settings: [repository], worksIn: { kind: "worktree", repository: "builder.repository" } })).worksIn).toEqual({ kind: "worktree", repository: "builder.repository" } as never)
    expect(() => defineRole(role({ worksIn: { kind: "worktree", repository: "builder.repository" } }))).toThrow(
      'role "builder": worksIn.repository builder.repository is none of the role\'s own text settings: declare it in settings with a text control',
    )
    expect(() => defineRole(role({ settings: [colour], worksIn: { kind: "worktree", repository: "builder.colour" } }))).toThrow("worksIn.repository builder.colour is none of the role's own text settings")
    expect(() => defineRole(role({ worksIn: { kind: "worktree", repository: "github.token" } }))).toThrow("worksIn.repository github.token is none of the role's own text settings")
    expect(() => defineRole(role({ worksIn: { kind: "desk" } as never }))).toThrow('role "builder": worksIn must be { kind: "folder" } or { kind: "worktree", repository }')
    expect(() => defineRole(role({ worksIn: undefined as never }))).toThrow('role "builder": worksIn must be { kind: "folder" } or { kind: "worktree", repository }')
  })

  test("a skill must be named in the skill grammar and say something", () => {
    expect(() => defineRole(role({ skills: [{ name: "Counting", description: "When to count.", body: "Count." }] }))).toThrow('role "builder": skills[0].name not a SkillName')
    expect(() => defineRole(role({ skills: [{ name: "counting", description: "When to count.", body: " " }] }))).toThrow('role "builder": skills[0].body must say something')
  })

  test("a skill says in one line when to read it, and a program is handed the skill as one file that opens with its name and that line", () => {
    const skills = defineRole(role({ skills: [{ name: "counting", description: 'How to count: "one, two". Read it first.', body: "Count." }] })).skills
    expect(skills).toEqual([{ name: "counting", body: '---\nname: counting\ndescription: "How to count: \\"one, two\\". Read it first."\n---\n\nCount.' }] as never)
    expect(() => defineRole(role({ skills: [{ name: "counting", description: " ", body: "Count." }] }))).toThrow('role "builder": skills[0].description must say something')
    expect(() => defineRole(role({ skills: [{ name: "counting", description: "How to count.\nAnd more.", body: "Count." }] }))).toThrow('role "builder": skills[0].description must be one line')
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
      const tend = planted.wear("builder")
      const answers = [await tend.call("databases.lease", {}), await tend.call("databases.held", {}), await tend.call("databases.release", {})]
      await tend.call("databases.lease", {})
      const looks = await planted.advance(3_600_000)
      return { answers, looks, acts: await planted.acted(), record: planted.record() }
    }
    expect(await play(second)).toEqual(await play(first))
  })

  test("state written through the first evaluation is read through the second, as when the daemon swaps a file's code", async () => {
    const first = await evaluate("before")
    const second = await evaluate("after")
    const planted = garden({ tools: [first.tool], roles: [first.role] })
    const builder = planted.wear("builder")
    await builder.call("databases.lease", {})
    planted.swap({ kind: "tool", tool: second.tool })
    planted.swap({ kind: "role", role: second.role })
    expect(await builder.call("databases.held", {})).toEqual(done("database", "db-1"))
  })
})
