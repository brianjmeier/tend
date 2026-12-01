import { z } from "zod/v4"

import { all, given, isTone, isWords, read, TONE_NAMES, wordsIn, wrong, type Read, type Tone } from "../../given"
import { lines, part, words } from "../../part"
import { SIGNED } from "./lanes.signature"

export const LANES = 8

export const LANE_STEPS = 12

export const STEP_LINE_WORDS = 8

type Written = { readonly title: string; readonly line: string; readonly tone: Tone; readonly after: readonly string[] }

export type Waits = { readonly title: string; readonly lane: string }

export type Step = { readonly title: string; readonly line: string; readonly tone: Tone; readonly follows: boolean; readonly waits: readonly Waits[] }

export type Lane = { readonly name: string; readonly steps: readonly Step[] }

type WrittenLane = { readonly name: string; readonly steps: readonly Written[] }

const isAfter = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isWords)

const STEP_WRITTEN = '["title", "one short line", "tone", ["titles of the steps it comes after"]], its line "" when it has none'

const stepOf = (value: unknown, lane: string): Read<Written> => {
  if (!Array.isArray(value) || value.length !== 4 || !isWords(value[0]) || value[0].length === 0 || !isWords(value[1]) || !isAfter(value[3])) return wrong(`a step of ${lane} is written ${STEP_WRITTEN}, and this one is ${JSON.stringify(value)}`)
  const [title, line, tone, after] = value as [string, string, unknown, readonly string[]]
  if (!isTone(tone)) return wrong(`the tone of ${title} is ${String(tone)}, and a tone is ${TONE_NAMES}`)
  if (wordsIn(line) > STEP_LINE_WORDS) return wrong(`a step's line holds at most ${STEP_LINE_WORDS} words, and the line of ${title} holds ${wordsIn(line)}`)
  return read({ title, line, tone, after })
}

const laneOf = (value: unknown): Read<WrittenLane> => {
  if (!Array.isArray(value) || value.length !== 2 || !isWords(value[0]) || value[0].length === 0 || !Array.isArray(value[1])) return wrong(`a lane is written ["name", [steps]], and this one is ${JSON.stringify(value)}`)
  const [name, given] = value as [string, readonly unknown[]]
  if (given.length === 0) return wrong(`the lane ${name} holds no step`)
  if (given.length > LANE_STEPS) return wrong(`a lane holds at most ${LANE_STEPS} steps, and ${name} holds ${given.length}`)
  const steps = all(given.map((step) => stepOf(step, name)))
  return steps.kind === "read" ? read({ name, steps: steps.value }) : steps
}

const BEFORE_IN_LANE = "a step comes after a step before it in its own lane, or after a step of another lane"

const placedStep = (lanes: readonly WrittenLane[], lane: WrittenLane, at: number): Read<Step> => {
  const step = lane.steps[at]!
  const before = lane.steps[at - 1]?.title ?? null
  const reasons = step.after.flatMap((title) => {
    const holder = lanes.find((one) => one.steps.some((other) => other.title === title))
    if (holder === undefined) return [`${step.title} comes after ${title}, and no lane holds a step called ${title}`]
    if (title === step.title) return [`${step.title} comes after itself: ${BEFORE_IN_LANE}`]
    return holder === lane && lane.steps.findIndex((other) => other.title === title) > at ? [`${step.title} comes after ${title}, which stands after it in ${lane.name}: ${BEFORE_IN_LANE}`] : []
  })
  if (reasons.length > 0) return wrong(...reasons)
  const waits = step.after.flatMap((title) => lanes.filter((one) => one !== lane && one.steps.some((other) => other.title === title)).map((one) => ({ title, lane: one.name })))
  return read({ title: step.title, line: step.line, tone: step.tone, follows: before !== null && step.after.includes(before), waits })
}

const placed = (lanes: readonly WrittenLane[]): Read<readonly Lane[]> => {
  const titles = lanes.flatMap((lane) => lane.steps.map((step) => step.title))
  const twice = titles.find((title, at) => titles.indexOf(title) !== at)
  if (twice !== undefined) return wrong(`two steps are called ${twice}: give each step its own title, so another step can say it comes after it`)
  return all(
    lanes.map((lane) => {
      const steps = all(lane.steps.map((_, at) => placedStep(lanes, lane, at)))
      return steps.kind === "read" ? read({ name: lane.name, steps: steps.value }) : steps
    }),
  )
}

export const lanesOf = (value: unknown): Read<readonly Lane[]> => {
  if (!Array.isArray(value) || value.length === 0) return wrong("Lanes holds at least one lane")
  if (value.length > LANES) return wrong(`Lanes holds at most ${LANES} lanes, and this one holds ${value.length}`)
  const lanes = all(value.map(laneOf))
  return lanes.kind === "read" ? placed(lanes.value) : lanes
}

export const Lanes = part({
  name: "Lanes",
  description: `Where several pieces of work stand, each lane a name and its steps in order. A step is ["title", "one short line", tone, [titles of the steps it comes after]], its line at most ${STEP_LINE_WORDS} words or "" for none, with a tone of ${TONE_NAMES}. Naming the step before it in its own lane joins the two with an arrow; naming a step of another lane shows under it what it waits on. At most ${LANES} lanes of ${LANE_STEPS} steps; titles differ. Put a Legend beside it.`,
  props: z.object({ name: words, lanes: given(lanesOf) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [work])',
      'work = Lanes("Where the kitchen work stands", [alder, birch])',
      'alder = ["Alder", [["Cut the branch", "From main at noon", "good", []], ["Write the tests", "Three suites, one still red", "warn", ["Cut the branch"]], ["Open the draft", "", "plain", ["Write the tests"]]]]',
      'birch = ["Birch", [["Wire the page", "Needs the new branch first", "plain", ["Cut the branch"]], ["Choose the colours", "Your pick of two", "waits", ["Wire the page"]]]]',
    ),
    narrow: true,
  },
})
