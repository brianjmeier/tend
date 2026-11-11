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
  GIVE_FILES,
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
      expect(source).not.toMatch(/\btend call\b|tend tools|curl|socket|--json|command line/i)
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
    expect(TEND_SKILL).not.toMatch(/\bCLI\b|command line|\btend call\b|tend tools|skill named/i)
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
      '`data-board-session="<id>"` alone to open that session',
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

  it("teaches readable status tables and ordered action flows from the kit, not page-local CSS", () => {
    const plain = TEND_PAGES_SKILL.replace(/\s+/g, " ")
    for (const phrase of [
      '<table class="tend-table is-fixed">',
      'data-width="s"',
      "xs|s|m|l",
      "at most five columns",
      "one short phrase per cell",
      "tend-clamp",
      "put the detail on a linked page",
      '<div class="tend-flow">',
      '<ol class="tend-lane" data-label="Now">',
      'data-label="Later"',
      '<li class="tend-step">',
      'data-field="action"',
      'data-field="why"',
      'data-field="say"',
      'data-field="unblocks"',
      "Do not write your own table or step CSS",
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
    expect(scripts).toHaveLength(2)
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

  it("tells every program to give the person a file with files.give, never scp", () => {
    expect(GIVE_FILES).toContain("call files.give with its path; it downloads to their computer by itself.")
    expect(GIVE_FILES).toContain("Whenever you would point the person at a file you made or a path on your machine, give it with files.give instead: the person is not on your machine.")
    expect(GIVE_FILES).toContain("Never ask them to scp or drag a path.")
    for (const dialect of [PI_CODE_MODE, CLAUDE_CODE_MODE, DIRECT_CALLS]) expect(presenceFor(dialect)).toContain(GIVE_FILES)
  })

  it("keeps presence scoped to Tend's MCP and speaks no program's dialect", () => {
    expect(TEND_PRESENCE).toContain("Tend MCP")
    expect(TEND_PRESENCE).toContain("catalogue")
    expect(TEND_PRESENCE).not.toMatch(/codemode|deferred|tools member|CLI|shell|command line|tend call|skill/i)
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

  it("tells every program, with code mode or without, to save repeated Tend calls with code.save and rerun them with code.run", () => {
    const paragraph = 'When you will make the same Tend calls again (a page you redraw, a gather you repeat), save them once and rerun them by name instead of resending them: `code.save {name: "todo-page", kind: "program", source: "async (tools, args) => { … }"}`, then `code.run {name: "todo-page", args: {…}}` each time. Saved code reaches only Tend\'s tools; each call returns `{result, isError, text}` and is judged as your own call. It runs the same on every program and survives a switch. A run is cut after 128 calls to Tend or a minute, and that minute includes the time each call waits to be judged: up to 45 s for a checker\'s verdict.'
    for (const dialect of [PI_CODE_MODE, CLAUDE_CODE_MODE, DIRECT_CALLS]) {
      const plain = tendSkillFor(dialect).replace(/\s+/g, " ")
      expect(plain).toContain(paragraph)
      expect(plain.split("code.save").length).toBe(2)
      expect(plain).not.toMatch(/\beval\b|saved\(|code_get/)
    }
  })

  it("tells every program's presence, before its skill loads, that repeated Tend work is saved with code.save and rerun with code.run", () => {
    const sentence = "Repeating Tend work? Save it once with code.save and rerun it by name with code.run."
    const presences = [
      TEND_PRESENCE,
      presenceFor(PI_CODE_MODE),
      claudeCodePresenceFor(CLAUDE_CODE_MODE),
      claudeCodePresenceFor(DIRECT_CALLS),
      presenceFor(DIRECT_CALLS),
    ]
    for (const presence of presences) expect(presence.replace(/\s+/g, " ")).toContain(sentence)
  })

  it("tells every program's presence to hand text to paste in one fenced block, which the chat gives a Copy press", () => {
    const sentence = "To hand the person text to paste (a query, a command, a draft), put it alone in one fenced block; the chat gives it a Copy press."
    const presences = [
      TEND_PRESENCE,
      presenceFor(PI_CODE_MODE),
      claudeCodePresenceFor(CLAUDE_CODE_MODE),
      claudeCodePresenceFor(DIRECT_CALLS),
      presenceFor(DIRECT_CALLS),
    ]
    for (const presence of presences) expect(presence.replace(/\s+/g, " ")).toContain(sentence)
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
      expect(presenceFor(codeMode)).not.toMatch(/CLI|shell|command line|tend call|skill/i)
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

  it("names boardPlace for shapes beside another shape or a page, and keeps x/y for an empty area and a figure's anchored shapes", () => {
    for (const skill of [TEND_SKILL, tendSkillFor(CLAUDE_CODE_MODE), TEND_PAGES_SKILL]) {
      const plain = skill.replace(/\s+/g, " ")
      expect(plain).toContain("actions.<station>.boardPlace")
      expect(plain).toContain("search 'boardPlace'")
      expect(plain).toContain("x and y for the first shape on an empty area")
      expect(plain).toContain("shapes anchored inside a page's figure")
    }
    expect(TEND_PAGES_SKILL.indexOf("boardPlace")).toBeLessThan(TEND_PAGES_SKILL.indexOf("## Shapes or a page"))
  })

  it("keeps the figure-region coordinates under the figure section, scoped to the region", () => {
    const figure = TEND_PAGES_SKILL.indexOf("## Draw diagrams in the doc")
    const next = TEND_PAGES_SKILL.indexOf("\n## ", figure + 1)
    const coordinates = TEND_PAGES_SKILL.indexOf("(24,24)")
    expect(coordinates).toBeGreaterThan(figure)
    expect(coordinates).toBeLessThan(next)
    expect(TEND_PAGES_SKILL.slice(figure, next).replace(/\s+/g, " ")).toContain("Inside a figure region only")
  })
})
