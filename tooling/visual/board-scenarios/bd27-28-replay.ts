/** The reviewed label and port fixtures on the current-main board canvas. */
import { readFileSync } from "node:fs"
import type { Scenario } from "../board-proof/proof"

const names = [
  "03-flowchart-decision-loop",
  "05-architecture-td",
  "06-comparison-options",
  "09-fanout-join-td",
  "13-worker-lifecycle",
  "14-two-diagrams",
] as const
const fixtures = names.map((name) => ({ name, shapes: (JSON.parse(readFileSync(new URL(`../../../packages/boards/src/drawing-scorecard-fixtures/${name}.json`, import.meta.url), "utf8")) as { shapes: readonly Record<string, unknown>[] }).shapes }))

const scenario: Scenario = {
  name: "bd27-28-replay",
  about: "edge labels and distinct ports after Fit on the repaired #313 board",
  profiles: ["desk", "ipad-land"],
  run: async ({ page, board, keys, settle, shot, check }) => {
    await board.open()
    for (const fixture of fixtures) {
      await page.evaluate(async (shapes) => {
        const hand = (window as unknown as { tendVisual?: { agentHand?: { patch?: (input: unknown) => Promise<void> } } }).tendVisual?.agentHand
        if (hand?.patch === undefined) throw new Error("the harness has no agent patch")
        await hand.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }, ...shapes.map((shape) => ({ op: "add", shape }))] })
      }, fixture.shapes)
      await settle(200)
      await keys.press("Escape")
      await keys.press("Shift+Digit1")
      await settle(200)
      check((await board.shapeIds()).length === fixture.shapes.length, `${fixture.name}: every stored shape is on the board`)
      await shot(fixture.name)
    }
  },
}

export default scenario
