import { expect, test } from "bun:test"

import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"
import { TEND_TOOL_DEFINITIONS } from "./catalogue"

/** Every `board.patch` call a skill shows an agent, parsed. */
const patchesShown = (skill: string): Array<{ board: string; create?: boolean; ops: unknown[] }> =>
  [...skill.matchAll(/```json\n([\s\S]*?)```/g)]
    .map((match) => JSON.parse(match[1]!) as { command: string; input: { board: string; create?: boolean; ops: unknown[] } })
    .filter((call) => call.command === "board.patch")
    .map((call) => call.input)

/* WB-10: an agent shown only "Board 1" passed the name as the id, and the
   patch silently made a second board. The guidance now says what the id
   is, that a miss refuses, and how a board is started on purpose. */
test("the board guidance says a board is named by its id and started only with create", () => {
  expect(TEND_BOARD_SKILL).not.toMatch(/unknown board id creates/i)
  expect(TEND_BOARD_SKILL).toContain('`board <id> "<name>" @<revision>`')
  expect(TEND_BOARD_SKILL).toContain("is never an id")
  expect(TEND_BOARD_SKILL).toContain("A patch naming any\nother id refuses, draws nothing, and lists the boards there are")
  expect(TEND_BOARD_SKILL).toContain('send `"create": true` with a short id of your choosing')
  expect(TEND_PAIRING_SKILL).not.toContain("create a board if none exists")
  expect(TEND_PAIRING_SKILL).toContain('start one (`"create": true`) only when there is none')
  /* The worked example starts its board the way the verb now requires. */
  const shown = patchesShown(TEND_PAIRING_SKILL)
  expect(shown).toHaveLength(1)
  expect(shown[0]).toMatchObject({ board: "sigterm", create: true })
})

/* WB-11: asked for "a box to the right of the existing box", a real agent
   computed coordinates for a raw patch; the guidance called the helper
   optional and never gave the name the catalogue lists it under. The kit
   ruling (2026-09-23) makes the actions a station's to include, and the
   skill is one file for every station, so the name it gives is the
   catalogue's own form with the station's id left for the agent to read. */
test("the board guidance names the placement call in the catalogue's form, and says when to prefer it", () => {
  /* The catalogue lists a station's action as `actions.<its id>.<name>`;
     the guidance names every Tend board action in exactly that form. */
  const named = [...TEND_BOARD_SKILL.matchAll(/actions\.<station>\.(\w+)/g)].map((match) => match[1])
  expect(new Set(named)).toEqual(new Set(["boardPlace", "boardFlowchart", "boardMermaid", "boardFlowchartSource", "boardFlowchartRevise", "boardMermaidSource", "boardMermaidRevise", "boardTable"]))
  /* What `<station>` stands for, and where the agent reads it. */
  expect(TEND_BOARD_SKILL).toContain("where\n`<station>` is your station's id, as that listing prints it")
  expect(TEND_BOARD_SKILL).toContain("`tend tools | grep board` lists what your station has")
  /* A station offers them only when its code includes them: the guidance
     says so instead of promising a call that may not exist. */
  expect(TEND_BOARD_SKILL).not.toContain("come with the station your conversation belongs to")
  expect(TEND_BOARD_SKILL).toContain("A station offers them\nonly when its code includes them")
  const placement = TEND_BOARD_SKILL.slice(TEND_BOARD_SKILL.indexOf("**`actions.<station>.boardPlace`**"))
  const entry = placement.slice(0, placement.indexOf("\n- **"))
  expect(entry).toContain("When your catalogue\n  lists it, any request to put something beside, below, under, next to or to\n  the right of a shape is this call")
  expect(entry).toContain("rather than working out x and y yourself for a raw\n  `board.patch`")
  expect(entry).toContain("When your catalogue does not list it, place the box with\n  `board.patch`: read the board first")
  /* The practice points at the call too, on the same condition. */
  expect(TEND_BOARD_SKILL).toMatch(/Place beside, never on top\.\*\*[\s\S]*?`boardPlace`, where your station offers it/)
  /* The table call names no workflow: what a colour means is a station's brief. */
  const table = TEND_BOARD_SKILL.slice(TEND_BOARD_SKILL.indexOf("**`actions.<station>.boardTable`**"))
  const tableEntry = table.slice(0, table.indexOf("\n\n"))
  expect(tableEntry).toContain("one of the board's colour names")
  expect(tableEntry).toContain("Use the table action for any\n  comparison instead of drawing a grid or an `html` table")
  expect(tableEntry).not.toMatch(/finding|round|fixed|open|broken|won't fix/)
})

test("the catalogue's board.patch points at the placement call and at create", () => {
  const patch = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!
  expect(patch.description).toContain("use your station's boardPlace action when it offers one")
  expect(patch.description).toContain("actions.<station>.boardPlace, <station> being your station's id")
  expect(patch.description).toContain("send `create: true`")
  expect(patch.description).not.toMatch(/unknown board id creates/i)
})

test("the board guidance takes the Mermaid agents write: no ban on edge chains (BD-30)", () => {
  const prose = TEND_BOARD_SKILL.replace(/\s+/g, " ")
  expect(prose).not.toContain("edge chains")
  expect(prose).not.toContain("one directed edge per statement")
  expect(prose).toContain("chains, `&`, link text")
})

/* BD-58: the ends an arrow or a line may wear, in the skill and in
   board.patch's own description, with the rule that absent is today's drawing. */
test("the board skill and board.patch's description name fromHead, toHead and dash, and say absent is today's drawing", () => {
  const board = TEND_BOARD_SKILL.replace(/\s+/g, " ")
  expect(board).toContain("- `arrow`: `{id, kind, from, to, points?, route?, fromHead?, toHead?, dash?, text?}`")
  expect(board).toContain("- `line`: `{id, kind, from, to, fromHead?, toHead?, dash?, text?}`")
  expect(board).toContain("`fromHead` and `toHead` are each `none`, `arrow`, `triangle` (hollow), `diamond` (hollow) or `filled-diamond`; `dash: true` dashes the stroke")
  expect(board).toContain("**Absent is today's drawing:** an arrow without `toHead` wears the open arrow at `to` and nothing at `from`; a line wears nothing; without `dash` the stroke is solid")
  expect(board).toContain("setting one back to its default (`none`, an arrow's `arrow`, `dash: false`) removes it")
  const patch = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!
  expect(patch.description).toContain("arrow {id, kind, from, to, points?, route?, fromHead?, toHead?, dash?, text?}")
  expect(patch.description).toContain("line {id, kind, from, to, fromHead?, toHead?, dash?, text?}")
  expect(patch.description).toContain("fromHead and toHead are each none|arrow|triangle|diamond|filled-diamond (triangle and diamond hollow) and dash: true dashes the stroke")
  expect(patch.description).toContain("absent is today's drawing")
  expect(patch.description).toContain("a set of one back to its default (none, an arrow's arrow, dash: false) removes it")
})

test("Mermaid guidance offers native conversion only and keeps diagrams out of chat", () => {
  const pairing = TEND_PAIRING_SKILL.replace(/\s+/g, " ")
  expect(pairing).toContain("Send supported flowcharts, ER diagrams, class diagrams, state diagrams and mindmaps to `actions.<station>.boardMermaid`")
  expect(pairing).toContain("For other types, draw native shapes directly")
  expect(pairing).toContain("Do not put Mermaid fences, ASCII diagrams, SVG/HTML visuals, or generated diagram images in chat")
  expect(pairing).toContain("never a new opaque block")

  const board = TEND_BOARD_SKILL.replace(/\s+/g, " ")
  const entry = board.slice(board.indexOf("**`actions.<station>.boardMermaid`**"))
  const tool = entry.slice(0, entry.indexOf(" - **"))
  expect(tool).toContain("Mindmap nodes become boxes or bare text, with bound lines from each parent to its children")
  expect(tool).toContain("ER diagrams")
  expect(tool).toContain("class diagrams")
  expect(tool).toContain("state diagrams")
  expect(tool).toContain("class relation ends and dashes")
  expect(tool).toContain("Unsupported types or constructs refuse")
  expect(board).toContain("Existing `mermaid` blocks still read")
  expect(board).not.toContain("`boardMermaid` makes one for you")
})

test("the board skill and the catalogue say how to group and ungroup in one patch (BD-22)", () => {
  const board = TEND_BOARD_SKILL.replace(/\s+/g, " ")
  expect(board).toContain('Any shape may carry `group: "<id>"`')
  expect(board).toContain('a `set {id, fields: {group: "<id>"}}` per member; `group: null` ungroups')
  expect(board).toContain("The delta ends a grouped shape's line with `group <id>`")
  const patch = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!
  expect(patch.description).toContain("group in one patch with a set {id, fields: {group}} per member, and ungroup with group: null")
})
