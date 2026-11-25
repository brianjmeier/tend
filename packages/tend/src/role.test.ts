import { describe, expect, test } from "bun:test"

import { refusesNothing, type ListenerDeclaration, type RoleDeclaration, type SupervisorDeclaration } from "tend"
import { defineRole } from "./role"

const greet: ListenerDeclaration<unknown> = { id: "greet", every: 60_000, when: async () => true, then: async () => ({ kind: "settled" }) }

const role = (change: Partial<RoleDeclaration>): RoleDeclaration => ({
  id: "builder",
  tools: ["hours.now"],
  listens: [greet],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["builder"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  ...change,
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
    expect(() => defineRole(role({ settings: [{ id: "hours.week", label: "Week", default: 1, control: { kind: "json" }, refuses: refusesNothing }] }))).toThrow(
      'role "builder": settings[0].id hours.week is not declared under builder',
    )
  })

  test("a role names the component its board starts from with its toolkit; a name without its toolkit, or a role written before board, is kept as written for the registry to answer from what is loaded", () => {
    expect(["board.garden", "pr.pull-request"].map((board) => defineRole(role({ board })).board)).toEqual(["board.garden", "pr.pull-request"] as never)
    expect(() => defineRole(role({ board: "board.two words" }))).toThrow('role "builder": board "board.two words" names no component: must name the component the board starts from, with its toolkit, as board: "board.garden"')
    const { board: _board, ...before } = role({})
    // @ts-expect-error
    const renamed = defineRole({ ...before, template: "pull-request" }).board
    // @ts-expect-error
    expect(() => defineRole({ ...before, template: 3 })).toThrow('role "builder": template is named board now, and names the component the board starts from with its toolkit, as board: "board.garden"')
    expect([defineRole(role({ board: "garden" })).board, renamed]).toEqual([
      { kind: "unplaced", field: "board", written: "garden" },
      { kind: "unplaced", field: "template", written: "pull-request" },
    ])
  })

  test("two listeners with one name are refused", () => {
    expect(() => defineRole(role({ listens: [greet, greet] }))).toThrow('role "builder": listens names greet twice')
  })

  test("a role that still declares supervises or supervisedBy is refused in words: supervising is a toolkit's", () => {
    const judge: SupervisorDeclaration<unknown> = { id: "judge", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }
    const words = "is a toolkit's to declare, never a role's: a toolkit says what it supervises in its own supervises, and every role holds it"
    expect(() => defineRole({ ...role({}), supervises: [judge] } as never)).toThrow(`role "builder": supervises ${words}`)
    expect(() => defineRole({ ...role({}), supervises: [] } as never)).toThrow(`role "builder": supervises ${words}`)
    expect(() => defineRole({ ...role({}), supervisedBy: ["safety"] } as never)).toThrow(`role "builder": supervisedBy ${words}`)
    // @ts-expect-error
    expect(() => defineRole(role({ supervisedBy: [] }))).toThrow(`role "builder": supervisedBy ${words}`)
    expect(Object.keys(defineRole(role({})))).not.toContain("supervises")
  })

  test("a role says where its Tendies work: a folder of their own, or a worktree of the repository one of its own repository settings names, kept as text before folders were picked", () => {
    const repository = { id: "builder.repository", label: "Repository", default: "", control: { kind: "repository" }, refuses: refusesNothing } as const
    const typed = { ...repository, control: { kind: "text", trims: false } } as const
    const onlyFolder = { ...repository, control: { kind: "folder" } } as const
    const colour = { id: "builder.colour", label: "Colour", default: "grey", control: { kind: "select", options: [{ value: "grey", words: "Grey" }] }, refuses: refusesNothing } as const
    expect(defineRole(role({})).worksIn).toEqual({ kind: "folder" })
    expect(defineRole(role({ settings: [repository], worksIn: { kind: "worktree", repository: "builder.repository" } })).worksIn).toEqual({ kind: "worktree", repository: "builder.repository" } as never)
    expect(defineRole(role({ settings: [typed], worksIn: { kind: "worktree", repository: "builder.repository" } })).worksIn).toEqual({ kind: "worktree", repository: "builder.repository" } as never)
    expect(() => defineRole(role({ worksIn: { kind: "worktree", repository: "builder.repository" } }))).toThrow(
      'role "builder": worksIn.repository builder.repository is none of the role\'s own repository settings: declare it in settings with a control of { kind: "repository" }',
    )
    expect(() => defineRole(role({ settings: [onlyFolder], worksIn: { kind: "worktree", repository: "builder.repository" } }))).toThrow("worksIn.repository builder.repository is none of the role's own repository settings")
    expect(() => defineRole(role({ settings: [colour], worksIn: { kind: "worktree", repository: "builder.colour" } }))).toThrow("worksIn.repository builder.colour is none of the role's own repository settings")
    expect(() => defineRole(role({ worksIn: { kind: "worktree", repository: "github.token" } }))).toThrow("worksIn.repository github.token is none of the role's own repository settings")
    expect(() => defineRole(role({ worksIn: { kind: "desk" } as never }))).toThrow('role "builder": worksIn must be { kind: "folder" } or { kind: "worktree", repository }')
    expect(() => defineRole(role({ worksIn: undefined as never }))).toThrow('role "builder": worksIn must be { kind: "folder" } or { kind: "worktree", repository }')
  })

  test("a role carries whole toolkits beside the tools it picks, each named once by its id", () => {
    expect(defineRole(role({ carries: ["hours", "follow-ups"] })).carries).toEqual(["hours", "follow-ups"] as never)
    expect(() => defineRole(role({ carries: ["hours", "hours"] }))).toThrow('role "builder": carries names hours twice')
    expect(() => defineRole(role({ carries: ["hours.now"] }))).toThrow('role "builder": carries[0] not a ToolkitId')
    const { carries: _carries, ...silent } = role({})
    // @ts-expect-error
    expect(() => defineRole(silent)).toThrow('role "builder": carries must be a list of the toolkits the role carries whole: [] when it carries none')
  })

  test("a role says whether its Tendies hold all of their program's own tools or none of them, and one that does not say is refused in words naming the field and both spellings", () => {
    expect([defineRole(role({})).programTools, defineRole(role({ programTools: "none" })).programTools]).toEqual(["all", "none"])
    const { programTools: _programTools, ...silent } = role({})
    // @ts-expect-error
    expect(() => defineRole(silent)).toThrow('role "builder": programTools must say which of its program\'s own tools (reading files, a shell, the web) the role holds: "all", or "none" for a role whose Tendies call only Tend\'s tools')
    expect(() => defineRole(role({ programTools: "some" as never }))).toThrow('role "builder": programTools must say which of its program\'s own tools')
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
