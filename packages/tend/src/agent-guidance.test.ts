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
   optional and never gave the name the catalogue lists it under. */
test("the board guidance names the placement call as the catalogue lists it, and says when to prefer it", () => {
  const station = "claude-board"
  const rendered = TEND_BOARD_SKILL.replaceAll("<station>", station)
  /* Every Tend board action, under the name a station's catalogue gives it. */
  for (const action of ["boardPlace", "boardFlowchart", "boardFlowchartSource", "boardFlowchartRevise"]) {
    expect(rendered).toContain(`actions.${station}.${action}`)
  }
  expect(TEND_BOARD_SKILL).not.toContain("where a context publishes it")
  const placement = TEND_BOARD_SKILL.slice(TEND_BOARD_SKILL.indexOf("**`actions.<station>.boardPlace`**"))
  expect(placement.slice(0, 700)).toMatch(/beside, below, under, next to or to the right of/)
  expect(placement.slice(0, 700)).toContain("never work out x and y yourself for a raw `board.patch`")
  /* How to find the exact name, for any agent program. */
  expect(TEND_BOARD_SKILL).toContain("tend tools | grep board")
  /* The practice points at the call too. */
  expect(TEND_BOARD_SKILL).toMatch(/Place beside, never on top\.\*\*[\s\S]*?`boardPlace`/)
})

test("the catalogue's board.patch points at the placement call and at create", () => {
  const patch = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!
  expect(patch.description).toContain("actions.<station>.boardPlace")
  expect(patch.description).toContain("send `create: true`")
  expect(patch.description).not.toMatch(/unknown board id creates/i)
})
