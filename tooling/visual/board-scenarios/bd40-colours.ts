/** BD-40: the audit's comparison fixtures 06 and 07 on the desk in light and
 *  dark, each with its accent box selected by the person. Reads back the
 *  painted strokes: the accent box keeps its own colour, the halo wears the
 *  selection's, and accent, amber and the selection all differ. */
import { readFileSync } from "node:fs"
import { centreOf, type Proof, type Scenario } from "../board-proof/proof"

const fixtureOf = (name: string) =>
  (JSON.parse(readFileSync(new URL(`../../../packages/boards/src/drawing-scorecard-fixtures/${name}.json`, import.meta.url), "utf8")) as { shapes: readonly Record<string, unknown>[] }).shapes

const FIXTURES = [
  { name: "06-comparison-options", accent: "cmp:0:node:a" },
  { name: "07-comparison-two-columns", accent: "z" },
] as const

const paintedStrokes = (proof: Proof, accent: string) =>
  proof.page.evaluate((id) => {
    const stroke = (selector: string) => {
      const element = document.querySelector(selector)
      return element === null ? null : getComputedStyle(element).stroke
    }
    const probe = document.createElementNS("http://www.w3.org/2000/svg", "rect")
    document.querySelector("svg[data-board]")?.appendChild(probe)
    const tokenOf = (name: string) => {
      probe.setAttribute("class", `stroke-board-${name}`)
      return getComputedStyle(probe).stroke
    }
    const tokens = { accent: tokenOf("accent"), amber: tokenOf("amber"), selection: tokenOf("selection") }
    probe.remove()
    return { box: stroke(`[data-shape="${id}"]`), halo: stroke(`[data-shape="${id}"] [data-ring]`), ...tokens }
  }, accent)

const checkFixture = async (proof: Proof, theme: "light" | "dark", fixture: (typeof FIXTURES)[number]): Promise<void> => {
  const { page, mouse, keys, settle, shot, check, fact } = proof
  await page.evaluate(async (shapes) => {
    const hand = (window as unknown as { tendVisual?: { agentHand?: { patch?: (input: unknown) => Promise<void> } } }).tendVisual?.agentHand
    if (hand?.patch === undefined) throw new Error("the harness has no agent patch")
    await hand.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }, ...shapes.map((shape) => ({ op: "add", shape }))] })
  }, fixtureOf(fixture.name))
  await settle(400)
  await keys.press("Escape")
  await keys.press("Shift+Digit1")
  await settle(400)
  const box = await page.locator(`[data-shape="${fixture.accent}"]`).boundingBox()
  check(box !== null, `${fixture.name}: the accent box is drawn`)
  if (box === null) return
  await mouse.click(centreOf(box))
  await settle(300)
  const painted = await paintedStrokes(proof, fixture.accent)
  fact(`${theme} ${fixture.name}`, painted)
  check(painted.box === painted.accent, `${theme} ${fixture.name}: the selected accent box keeps its accent stroke`)
  check(painted.halo === painted.selection, `${theme} ${fixture.name}: the halo wears the selection's colour`)
  check(painted.accent !== painted.amber && painted.accent !== painted.selection && painted.amber !== painted.selection, `${theme}: accent, amber and the selection differ`)
  await shot(`${fixture.name}-${theme}`)
}

const play = async (proof: Proof, theme: "light" | "dark"): Promise<void> => {
  const { page, board } = proof
  const url = new URL(page.url())
  url.search = `?state=whiteboard${theme === "dark" ? "-dark" : ""}`
  await page.goto(url.toString(), { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await board.open()
  for (const fixture of FIXTURES) await checkFixture(proof, theme, fixture)
}

const scenario: Scenario = {
  name: "bd40-colours",
  about: "BD-40: fixtures 06 and 07 with the accent box selected, on the desk in light and dark",
  profiles: ["desk"],
  run: async (proof) => {
    await play(proof, "light")
    await play(proof, "dark")
  },
}

export default scenario
