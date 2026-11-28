import type { Merged } from "../../tend/src/describe"
import { KIT_LANGUAGE } from "./kit"
import { mergedText, statementsIn } from "./language"
import { placedDeepIn } from "./presses"
import { problemsIn, refusedAtWrite } from "./check"
import { problemWords } from "./said"
import { KIT_VERSION } from "./version"

export const DESCRIPTION_CHARS = 131_072

const FEWER = "say it in fewer or shorter statements"

const NO_STATEMENT = "statements holds no statement: write one per line as name = Part(...), and name = null to take one out"

const pagedTwiceIn = (text: string): readonly string[] => {
  const regions = placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap((placed) => (placed.part === "Page" && typeof placed.props.region === "string" ? [placed.props.region] : []))
  const twice = [...new Set(regions.filter((region, at) => regions.indexOf(region) !== at))]
  return twice.map((region) => `the region "${region}" is drawn by Page more than once: draw each region's Page once`)
}

const refusedFor = (text: string): readonly string[] => {
  if (text.length > DESCRIPTION_CHARS) return [`the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`]
  const problems = problemsIn(text).map(refusedAtWrite).map(problemWords)
  return problems.length > 0 ? problems : pagedTwiceIn(text)
}

export const merged = (kept: string, statements: string): Merged => {
  if (statements.length > DESCRIPTION_CHARS) return { kind: "refused", reasons: [`the statements sent hold ${statements.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`] }
  const sent = statementsIn(statements)
  if (sent.length === 0) return { kind: "refused", reasons: [NO_STATEMENT] }
  const text = mergedText(kept.trim() === "" ? statements : kept, statements)
  const reasons = refusedFor(text)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const now = statementsIn(text).map((one) => one.name)
  const before = [...statementsIn(kept).map((one) => one.name), ...sent.filter((one) => !one.removes).map((one) => one.name)]
  const removed = new Set(sent.filter((one) => one.removes).map((one) => one.name))
  return { kind: "described", text, kit: KIT_VERSION, statements: now, dropped: [...new Set(before)].filter((name) => !now.includes(name) && !removed.has(name)) }
}
