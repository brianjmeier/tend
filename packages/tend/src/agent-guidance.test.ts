import { expect, test } from "bun:test"

import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"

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
