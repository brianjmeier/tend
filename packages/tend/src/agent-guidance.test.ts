import { describe, expect, it } from "bun:test"
import { validSkills } from "./skills"
import { TEND_BOARD_SKILL, TEND_CLI_BOARD_SKILL, TEND_CLI_GUIDANCE, TEND_CLI_PAIRING, TEND_CLI_PRESENCE, TEND_CLI_SKILL, TEND_PAIRING_SKILL } from "./agents"

import {
  CLAUDE_CODE_MODE,
  claudeCodePresenceFor,
  DIRECT_CALLS,
  PI_CODE_MODE,
  presenceFor,
  tendSkillFor,
  TEND_BOARD_COMMENTS_HEADER,
  TEND_BOARD_DELTA_HEADER,
  TEND_PRESENCE,
  TEND_PAGES_SKILL,
  TEND_PAGES_SKILL_NAME,
  TEND_SKILL,
  TEND_SKILL_NAME,
} from "./agent-guidance"

describe("Tend agent guidance", () => {
  it("keeps authored legacy imports loadable with MCP-only content", () => {
    for (const [name, source] of Object.entries({ "tend-board": TEND_BOARD_SKILL, "tend-cli": TEND_CLI_SKILL, "tend-pairing": TEND_PAIRING_SKILL })) {
      expect(validSkills({ [name]: source })).toEqual({ [name]: source })
      expect(source).toContain("Tend MCP server")
      expect(source).not.toMatch(/tend call|tend tools|curl|socket|--json|command line/i)
    }
    expect(TEND_CLI_BOARD_SKILL).toBe(TEND_BOARD_SKILL)
    expect(TEND_CLI_PRESENCE).toBe(TEND_PRESENCE)
    for (const source of [TEND_CLI_GUIDANCE, TEND_CLI_PAIRING]) {
      expect(source).toStartWith("# Tend")
      expect(source).not.toContain("---")
      expect(source).toContain("Tend MCP server")
    }
  })
  it("offers one concise MCP-first general skill", () => {
    expect(TEND_SKILL_NAME).toBe("tend")
    expect(TEND_SKILL).toContain("name: tend")
    expect(TEND_SKILL).toContain("Tend MCP server")
    expect(TEND_SKILL).toContain("catalogue")
    expect(TEND_SKILL).toContain("preserve work")
    expect(TEND_SKILL).toContain("Board comments belong to the person")
    expect(TEND_SKILL).not.toMatch(/\bCLI\b|command line|tend call|tend tools|skill named/i)
    expect(TEND_SKILL.length).toBeLessThan(7_200)
  })

  it("keeps the always-loaded skill to the shapes-or-page rule and sends page work to tend-pages", () => {
    const plain = TEND_SKILL.replace(/\s+/g, " ")
    expect(plain).toContain("Draw shapes when the person will move or edit the parts")
    expect(plain).toContain(`read the ${TEND_PAGES_SKILL_NAME} skill before you draw or write one`)
    expect(plain).not.toContain("tend-callout")
  })

  it("teaches pages and boards of pages in its own loadable skill", () => {
    expect(validSkills({ [TEND_PAGES_SKILL_NAME]: TEND_PAGES_SKILL })).toEqual({ [TEND_PAGES_SKILL_NAME]: TEND_PAGES_SKILL })
    const plain = TEND_PAGES_SKILL.replace(/\s+/g, " ")
    for (const phrase of [
      "when any one of these holds",
      "one page per item and an index page",
      "never stacked one under another",
      "data-board-link",
      "link {id, to}",
      "sessions.reveal",
      "At a cap, do what the refusal says",
      'figure class="tend-board" id="flow"',
      "680 px",
      "The column is the page's `body`",
      "`body{max-width:none}`",
      "one accent",
      "title states the finding",
      'anchor: {page: "doc", element: "flow"}',
      "top-left",
      "Boxes size to their words",
      "arrows route themselves",
      "x: 24, y: 24",
      "tend-pair",
      "tend-chip is-good|is-warn|is-bad",
      "Avoid CSS filters",
      "Never measure or guess pixel heights",
      "fix those in the same page",
      "stable `id`",
      "Height files, placement scripts or page chunks",
    ]) expect(plain).toContain(phrase)
  })

  it("teaches composition, bounded work, and guarded writes", () => {
    expect(TEND_SKILL).toContain("gather, transform, and publish")
    expect(TEND_SKILL).toContain("independent reads")
    expect(TEND_SKILL).toContain("dependent calls")
    expect(TEND_SKILL).toContain("Promise.allSettled")
    expect(TEND_SKILL).toContain("expectedRevision")
    expect(TEND_SKILL).toContain("not a transaction")
    expect(TEND_SKILL).toContain("bounded")
    expect(TEND_SKILL).toContain("store/load")
  })

  it("the overview script reduces successful reads and preserves refusals and rejected calls", async () => {
    const scripts = [...TEND_SKILL.matchAll(/```js\n([\s\S]*?)\n```/g)].map(match => match[1])
    expect(scripts).toHaveLength(3)
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    const script = new AsyncFunction("tools", "text", scripts[1])
    const messages = { structuredContent: { messages: [{ body: "a long message" }], nextRevision: 4 } }
    const boards = { structuredContent: { boards: { notes: { name: "Notes", revision: 7, shapes: [{ id: "a", kind: "text" }] } } } }
    const run = async (readBoard: () => Promise<unknown>) => {
      const output: unknown[] = []
      await script({ mcp__tend__sessions_messages: async () => messages, mcp__tend__board_read: readBoard }, (value: unknown) => output.push(value))
      return output
    }
    expect(await run(async () => boards)).toEqual([
      { name: "messages", revision: 4, count: 1 },
      { name: "boards", boards: [{ id: "notes", name: "Notes", revision: 7, shapeCount: 1 }] },
    ])
    const refusal = "PERMISSION_DENIED\nCall: board.read {}\nReason: This board is unavailable."
    expect(await run(async () => ({ isError: true, content: [{ type: "text", text: refusal }], structuredContent: { refused: refusal, code: null } }))).toEqual([
      { name: "messages", revision: 4, count: 1 }, { name: "boards", refused: refusal },
    ])
    expect(await run(async () => { throw new Error("Read disconnected") })).toEqual([
      { name: "messages", revision: 4, count: 1 }, { name: "boards", error: "Error: Read disconnected" },
    ])
    const content = [{ type: "text", text: "{\"boards\":{}}" }]
    expect(await run(async () => ({ content }))).toEqual([
      { name: "messages", revision: 4, count: 1 }, { name: "boards", content },
    ])
  })

  it("explains discovery, individual arguments, MCP failures, and recovery inside codemode", () => {
    expect(TEND_SKILL).toContain('describeNamespace("tend")')
    expect(TEND_SKILL).toContain('searchTools("read my messages", { namespace: "tend" })')
    expect(TEND_SKILL).toContain("describeTool(name)")
    expect(TEND_SKILL).toContain("tools[name](args)")
    expect(TEND_SKILL).toContain("tools.mcp__tend__sessions_messages({})")
    expect(TEND_SKILL).toContain("{ command, input }")
    expect(TEND_SKILL).toContain("isError")
    expect(TEND_SKILL).toContain("No tool calls")
    expect(TEND_SKILL).toContain("earlier writes")
    expect(TEND_SKILL).toContain("current toolset")
  })

  it("keeps presence scoped to Tend's MCP and speaks no program's dialect", () => {
    expect(TEND_PRESENCE).toContain("Tend MCP")
    expect(TEND_PRESENCE).toContain("catalogue")
    expect(TEND_PRESENCE).not.toMatch(/codemode|deferred|tools member|CLI|shell|command|skill/i)
  })

  it("tells a Claude Code session, with or without code mode, that Tend's tools are mcp__tend__ and may wait behind tool search", () => {
    for (const dialect of [CLAUDE_CODE_MODE, DIRECT_CALLS]) {
      const presence = claudeCodePresenceFor(dialect)
      expect(presence).toStartWith(presenceFor(dialect))
      const plain = presence.replace(/\s+/g, " ")
      expect(plain).toContain("mcp__tend__")
      expect(plain).toContain("tool search")
      expect(plain).toContain('search for "tend" before concluding a Tend action is missing')
    }
  })

  it("teaches every program to ask on the board, go on with an assumption, track what relies on it, and backtrack from the answer", () => {
    for (const dialect of [PI_CODE_MODE, CLAUDE_CODE_MODE, DIRECT_CALLS]) {
      const plain = tendSkillFor(dialect).replace(/\s+/g, " ")
      for (const phrase of ["## Asking the person", "sessions.ask", "waits: false", "assumption", "reliesOn", "never in chat", "[tend answer]", "recheck each item", "say what changed", "recommended option first", "one ask", "Write the full reasoning", "line breaks are fine"]) {
        expect(plain).toContain(phrase)
      }
    }
  })

  it("tells a Pi session to save code in Tend and run it by name inside codemode, where each of its calls meets the permission gate", () => {
    const plain = TEND_SKILL.replace(/\s+/g, " ")
    for (const phrase of ["store/load keeps scratch IDs and cursors", "code.save", "async (tools, args) =>", "Only kind \"program\" runs", "{ content, structuredContent, isError }", "code that calls only Tend's `mcp__tend__…` tools stays with this session, in whichever program it runs, until the session is archived", "tools.mcp__tend__code_get({ name: \"count-todos\" })", "(0, eval)(\"(\" + source + \")\")(tools,", "every call it makes meets the permission gate"]) {
      expect(plain).toContain(phrase)
    }
    expect(plain).not.toMatch(/only in this session's transcript|source once/)
  })

  it("the Pi saved-code recipe runs the source the mod's saved() test runs, with codemode's own tools and the new arguments, and relays a refusal or a kind that is not a program", async () => {
    const scripts = [...TEND_SKILL.matchAll(/```js\n([\s\S]*?)\n```/g)].map(match => match[1])
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    const recipe = new AsyncFunction("tools", "text", scripts[2])
    const source = "async (tools, args) => { const read = await tools.mcp__tend__board_read({}); return args.file + \": \" + read.structuredContent.revision }"
    const run = async (codeGet: (input: unknown) => Promise<unknown>) => {
      const output: unknown[] = []
      const named: unknown[] = []
      await recipe({
        mcp__tend__code_get: async (input: unknown) => { named.push(input); return codeGet(input) },
        mcp__tend__board_read: async () => ({ structuredContent: { revision: 7 } }),
      }, (value: unknown) => output.push(value))
      return { output, named }
    }
    expect(await run(async () => ({ structuredContent: { name: "count-todos", kind: "program", source } }))).toEqual({
      output: ["a.md: 7"], named: [{ name: "count-todos" }],
    })
    const refused = "Your session has no saved code \"count-todos\". code.list names what it keeps."
    expect((await run(async () => ({ isError: true, structuredContent: { refused } }))).output).toEqual([refused])
    expect((await run(async () => ({ structuredContent: { name: "count-todos", kind: "render", source: "(data) => data" } }))).output).toEqual([
      "count-todos is a render, not a program",
    ])
  })

  it("tells a Claude Code session to run saved code with the mod's saved(name, args), never eval", () => {
    const plain = tendSkillFor(CLAUDE_CODE_MODE).replace(/\s+/g, " ")
    for (const phrase of ["code.save", "async (tools, args) =>", "{ content, structuredContent, isError }", "stays with this session, in whichever program it runs, until the session is archived", "await saved(name, args)", "tools that answer in that shape", "mcp__tend__code_get", "every call it makes meets the permission gate"]) {
      expect(plain).toContain(phrase)
    }
    expect(plain).not.toMatch(/\beval\b/)
  })

  it("keeps pi's codemode specifics in pi's skill", () => {
    const plain = TEND_SKILL.replace(/\s+/g, " ")
    expect(plain).toContain("server name is not a callable tool")
    expect(plain).toContain("Pi has deferred tools")
  })

  it("gives a program without code mode the direct-call skill: no code mode section, no program to write", () => {
    const skill = tendSkillFor(DIRECT_CALLS)
    expect(validSkills({ [TEND_SKILL_NAME]: skill })).toEqual({ [TEND_SKILL_NAME]: skill })
    for (const phrase of ["Tend MCP server", "current toolset", "{ command, input }", "refusal is a failure", "independent reads", "not a transaction", "preserve work", "Board comments belong to the person", "expectedRevision"]) {
      expect(skill).toContain(phrase)
    }
    expect(skill).not.toMatch(/codemode|describeNamespace|searchTools|describeTool|listTools|tools\[name\]|store\/load|```js|In Pi/)
    expect(presenceFor(DIRECT_CALLS)).toBe(TEND_PRESENCE)
  })

  it("gives every program that offers code mode the one rule: several calls go in one program that returns only what is needed", () => {
    for (const codeMode of [PI_CODE_MODE, CLAUDE_CODE_MODE]) {
      const plain = tendSkillFor(codeMode).replace(/\s+/g, " ")
      expect(plain).toContain(`When work takes several tool calls, Tend's or any other, and \`${codeMode.tool}\` is offered, make them in one \`${codeMode.tool}\` program and return only what you need`)
      expect(presenceFor(codeMode).replace(/\s+/g, " ")).toContain(`make them in one \`${codeMode.tool}\` program and return only what you need`)
      expect(presenceFor(codeMode)).toStartWith(TEND_PRESENCE)
      expect(presenceFor(codeMode)).not.toMatch(/CLI|shell|command|skill/i)
    }
    expect(tendSkillFor(PI_CODE_MODE)).toBe(TEND_SKILL)
  })

  it("teaches a Claude Code session the codemode mod's own program: tool, listTools, ToolDenied and return, never pi's members", () => {
    const skill = tendSkillFor(CLAUDE_CODE_MODE)
    expect(CLAUDE_CODE_MODE.tool).toBe("mcp__codemode__run")
    expect(validSkills({ [TEND_SKILL_NAME]: skill })).toEqual({ [TEND_SKILL_NAME]: skill })
    for (const phrase of ["mcp__tend__sessions_messages", "await listTools()", "await tool(name, args)", "{ text, result, isError }", "ToolDenied", "{ command, input }", "Promise.allSettled", "not a transaction", "preserve work", "Board comments belong to the person", "expectedRevision"]) {
      expect(skill).toContain(phrase)
    }
    expect(skill).not.toMatch(/describeNamespace|searchTools|describeTool|store\/load|\btext\(|In Pi/)
    expect(skill.length).toBeLessThan(7_200)
  })

  it("the Claude overview program returns the reduced reads, a refusal's words and a denied call's reason", async () => {
    const scripts = [...tendSkillFor(CLAUDE_CODE_MODE).matchAll(/```js\n([\s\S]*?)\n```/g)].map(match => match[1])
    expect(scripts).toHaveLength(1)
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    const program = new AsyncFunction("tool", scripts[0])
    const answered = (value: unknown) => ({ text: JSON.stringify(value), result: [], isError: false })
    const messages = answered({ messages: [{ body: "a long message" }], nextRevision: 4 })
    const run = (board: () => Promise<unknown>) => program(async (name: string, args: unknown) => {
      expect(args).toEqual({})
      if (name === "mcp__tend__sessions_messages") return messages
      expect(name).toBe("mcp__tend__board_read")
      return board()
    })
    expect(await run(async () => answered({ boards: { notes: { name: "Notes", revision: 7, shapes: [{ id: "a", kind: "text" }] } } }))).toEqual([
      { name: "messages", revision: 4, count: 1 },
      { name: "boards", boards: [{ id: "notes", name: "Notes", revision: 7, shapeCount: 1 }] },
    ])
    expect(await run(async () => ({ text: "This board is unavailable.", result: [], isError: true }))).toEqual([
      { name: "messages", revision: 4, count: 1 }, { name: "boards", refused: "This board is unavailable." },
    ])
    expect(await run(async () => { throw new Error("mcp__tend__board_read was denied: not now") })).toEqual([
      { name: "messages", revision: 4, count: 1 }, { name: "boards", error: "Error: mcp__tend__board_read was denied: not now" },
    ])
  })

  it("retains the board event headers used by message delivery", () => {
    expect(TEND_BOARD_DELTA_HEADER).toBe("[tend board]")
    expect(TEND_BOARD_COMMENTS_HEADER).toBe("[tend board comments]")
  })
})
