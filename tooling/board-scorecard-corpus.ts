/**
 * The scorecard fixtures regenerated through `tend/kit` (BD-23's corpus).
 *
 * The audit froze its 14 boards at 615df5b3. A layout ticket that changes
 * what the helpers draw regenerates the fixtures it names here, by the
 * audit's own script for that board, driven through the real actions and
 * the daemon's patch law; BD-24 brings the rest of the audit's generator
 * across. `tooling/board-scorecard.test.ts` holds every committed fixture
 * listed here to what this draws today, so a helper change that moves one
 * fails until it is regenerated:
 *
 *   bun run board-scorecard:regenerate
 */
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { applyBoardPatch } from "../apps/daemon/src/sessions/session-boards"
import { boardActions } from "../packages/kit/src/board-authoring/board-actions"
import type { BoardRecord } from "../packages/boards/src/board-geometry"
import type { ActionProps, Tend } from "../packages/tend/src/index"
import type { BoardOp, BoardPatchInput } from "../packages/tend/src/handle"

const BOARD = "b"
const SESSION = "agent"

/** One board in memory, patched by the daemon's own `applyBoardPatch`: the
 *  user's shapes first, then whatever the agent's actions send. */
const sketchBoard = (userOps: readonly BoardOp[]) => {
  let board = applyBoardPatch(undefined, BOARD, userOps, () => true, { create: true })![BOARD]!
  const tend = {
    board: {
      read: async () => ({ boards: { [BOARD]: board } }),
      patch: async (patch: BoardPatchInput) => {
        board = applyBoardPatch({ [BOARD]: board }, BOARD, patch.ops, () => true, { selector: { session: SESSION } })![BOARD]!
        return { revision: board.revision }
      },
    },
  } as unknown as Pick<Tend, "board">
  const ctx = { sessions: [{ id: SESSION }], caller: { kind: "agent", sessionId: SESSION } } as unknown as ActionProps
  return { tend, ctx, board: () => board }
}

/** Fixture 11 (the audit's gen.ts, case 11): the user has sketched a box,
 *  an ellipse, an arrow between them and a zig-zag; an agent puts a
 *  flowchart right of the box, then a second question below the ellipse,
 *  each with `boardFlowchart` and an anchor. */
const besideUserDrawing = async (): Promise<BoardRecord> => {
  const sketch = sketchBoard([
    { op: "add", shape: { id: "u1", kind: "rect", x: 0, y: 0, w: 180, h: 70, text: "my idea" } },
    { op: "add", shape: { id: "u2", kind: "ellipse", x: 0, y: 160, w: 180, h: 70, text: "ship friday" } },
    { op: "add", shape: { id: "ua", kind: "arrow", from: "u1", to: "u2" } },
    { op: "add", shape: { id: "scribble", kind: "path", points: [{ x: 210, y: 60 }, { x: 230, y: 40 }, { x: 260, y: 80 }, { x: 290, y: 30 }, { x: 320, y: 70 }] } },
  ])
  const flowchart = (input: object) => boardActions.boardFlowchart.run(sketch.tend, input as never, sketch.ctx)
  await flowchart({ board: BOARD, namespace: "risk", anchor: "u1", relation: "rightOf", gap: 60, alignment: "start", source: `flowchart LR
  i[idea] --> r{risky?}
  r -->|no| s[ship friday]
  r -->|yes| f[flag it]
  f --> s` })
  await flowchart({ board: BOARD, namespace: "who", anchor: "u2", relation: "below", gap: 60, alignment: "start", source: `flowchart TD
  q{who reviews?} -->|agent| a[critic worker]
  q -->|human| h[Brian]` })
  return sketch.board()
}

/** Each regenerated fixture, with the ticket that regenerated it. */
export const REGENERATED: Record<string, { ticket: string; build: () => Promise<BoardRecord> }> = {
  "11-beside-user-drawing": { ticket: "BD-31", build: besideUserDrawing },
}

/** A fixture file's text, in the audit's layout. */
export const fixtureText = (board: BoardRecord): string => JSON.stringify(board, null, 1)

export const regenerate = async (dir: string): Promise<string[]> => {
  const written: string[] = []
  for (const [name, { build }] of Object.entries(REGENERATED)) {
    const file = join(dir, `${name}.json`)
    writeFileSync(file, fixtureText(await build()))
    written.push(file)
  }
  return written
}
