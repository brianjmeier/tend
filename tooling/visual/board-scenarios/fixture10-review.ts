/** BD-25's long label as a real agent board patch, fitted on desk and iPad. */
import { readFileSync } from "node:fs"
import type { Scenario } from "../board-proof/proof"

const fixture = JSON.parse(readFileSync(new URL("../../../packages/boards/src/drawing-scorecard-fixtures/10-one-long-label.json", import.meta.url), "utf8")) as { shapes: readonly Record<string, unknown>[] }

const scenario: Scenario = {
  name: "fixture10-review",
  about: "a long flowchart label wraps in its own box after Fit",
  profiles: ["desk", "ipad-land"],
  run: async ({ page, board, keys, settle, shot, check, fact }) => {
    await board.open()
    await page.evaluate(async (shapes) => {
      const hand = (window as unknown as { tendVisual?: { agentHand?: { patch?: (input: unknown) => Promise<void> } } }).tendVisual?.agentHand
      if (hand?.patch === undefined) throw new Error("the harness has no agent patch")
      await hand.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }, ...shapes.map((shape) => ({ op: "add", shape }))] })
    }, fixture.shapes)
    await settle(400)
    await keys.press("Escape")
    await keys.press("Shift+Digit1")
    await settle(400)
    const label = await board.label("long:0:node:c")
    fact("wrapped label", label)
    check(label?.split("\n").map((line) => line.trim()).join("\n") === "supervisor swallows\nSIGTERM on reload", "the long label wraps to two lines")
    check((await board.shapeIds()).length === fixture.shapes.length, "every fixture shape is on the board")
    await shot("fixture-10-after-fit")
  },
}

export default scenario
