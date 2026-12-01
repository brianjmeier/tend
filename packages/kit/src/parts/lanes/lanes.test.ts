import { describe, expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"
import { LANE_STEPS, LANES, STEP_LINE_WORDS } from "./lanes"

const lanes = (given: string) => inStack(`Lanes("Where the work stands", ${given})`)

const steps = (count: number): string => JSON.stringify(Array.from({ length: count }, (_, at) => [`Step ${at}`, "", "plain", []]))

const words = (count: number): string => Array.from({ length: count }, (_, at) => `w${at}`).join(" ")

describe("Lanes", () => {
  test("takes lanes in order, each a name and its steps: a title, one short line or none, a tone, and the steps it comes after", () => {
    const given = '[["Alder", [["Cut the branch", "From main", "good", []], ["Write the tests", "", "plain", ["Cut the branch"]]]], ["Birch", [["Wire the page", "Needs the branch", "waits", ["Cut the branch"]]]]]'
    expect(said(lanes(given))).toEqual([])
  })

  test("a lane may be its own statement", () => {
    expect(said(['root = Stack("stack", [l])', 'l = Lanes("Work", [alder])', 'alder = ["Alder", [["Cut", "", "plain", []]]]'].join("\n"))).toEqual([])
  })

  test(`refuses more than ${LANES} lanes and more than ${LANE_STEPS} steps in a lane, saying how many`, () => {
    const lane = (name: string) => `["${name}", [["First of ${name}", "", "plain", []]]]`
    expect(said(lanes(`[${Array.from({ length: LANES }, (_, at) => lane(`L${at}`)).join(", ")}]`))).toEqual([])
    expect(said(lanes(`[${Array.from({ length: LANES + 1 }, (_, at) => lane(`L${at}`)).join(", ")}]`))).toEqual([`In root, Lanes "lanes": Lanes holds at most ${LANES} lanes, and this one holds ${LANES + 1}`])
    expect(said(lanes(`[["Alder", ${steps(LANE_STEPS)}]]`))).toEqual([])
    expect(said(lanes(`[["Alder", ${steps(LANE_STEPS + 2)}]]`))).toEqual([`In root, Lanes "lanes": a lane holds at most ${LANE_STEPS} steps, and Alder holds ${LANE_STEPS + 2}`])
  })

  test(`refuses a step's line of more than ${STEP_LINE_WORDS} words, saying how many`, () => {
    expect(said(lanes(`[["Alder", [["Cut", "${words(STEP_LINE_WORDS)}", "good", []]]]]`))).toEqual([])
    expect(said(lanes(`[["Alder", [["Cut", "${words(STEP_LINE_WORDS + 1)}", "good", []]]]]`))).toEqual([`In root, Lanes "lanes": a step's line holds at most ${STEP_LINE_WORDS} words, and the line of Cut holds ${STEP_LINE_WORDS + 1}`])
  })

  test("takes a step that comes after an earlier step of its own lane, and refuses one after a step no lane holds, after itself, or after a later step of its own lane", () => {
    expect(said(lanes('[["Alder", [["Cut", "", "plain", []], ["Test", "", "plain", ["Cut"]], ["Ship", "", "plain", ["Cut", "Test"]]]]]'))).toEqual([])
    expect(said(lanes('[["Alder", [["Cut", "", "plain", ["Merge"]]]]]'))).toEqual(['In root, Lanes "lanes": Cut comes after Merge, and no lane holds a step called Merge'])
    expect(said(lanes('[["Alder", [["Cut", "", "plain", ["Cut"]]]]]'))).toEqual(['In root, Lanes "lanes": Cut comes after itself: a step comes after a step before it in its own lane, or after a step of another lane'])
    expect(said(lanes('[["Alder", [["Cut", "", "plain", ["Ship"]], ["Ship", "", "plain", []]]]]'))).toEqual(['In root, Lanes "lanes": Cut comes after Ship, which stands after it in Alder: a step comes after a step before it in its own lane, or after a step of another lane'])
  })

  test("refuses two steps of one title, a lane with no step, a step written another way, and a tone the kit does not have", () => {
    expect(said(lanes('[["Alder", [["Cut", "", "plain", []]]], ["Birch", [["Cut", "", "plain", []]]]]'))).toEqual(['In root, Lanes "lanes": two steps are called Cut: give each step its own title, so another step can say it comes after it'])
    expect(said(lanes('[["Alder", []]]'))).toEqual(['In root, Lanes "lanes": the lane Alder holds no step'])
    expect(said(lanes('[["Alder", [["Cut", "good", []]]]]'))).toEqual(['In root, Lanes "lanes": a step of Alder is written ["title", "one short line", "tone", ["titles of the steps it comes after"]], its line "" when it has none, and this one is ["Cut","good",[]]'])
    expect(said(lanes('[["Alder", [["Cut", "", "blue", []]]]]'))).toEqual(['In root, Lanes "lanes": the tone of Cut is blue, and a tone is plain, good, warn or waits'])
    expect(said(lanes("[]"))).toEqual(['In root, Lanes "lanes": Lanes holds at least one lane'])
  })
})
