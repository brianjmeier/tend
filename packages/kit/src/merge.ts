import type { Merged } from "../../tend/src/describe"
import { mergedText, statementsIn } from "./language"
import { partsIn } from "./presses"
import { problemsIn, refusedAtWrite, type Problem } from "./check"
import { groupedWords } from "./said"
import { KIT_VERSION } from "./version"

export const DESCRIPTION_CHARS = 131_072

const FEWER = "say it in fewer or shorter statements"

const NO_STATEMENT = "statements holds no statement: write one per line as name = Part(...), and name = null to take one out"

const pagedTwiceIn = (text: string): readonly string[] => {
  const regions = partsIn(text).flatMap((placed) => (placed.part === "Page" && typeof placed.props.region === "string" ? [placed.props.region] : []))
  const twice = [...new Set(regions.filter((region, at) => regions.indexOf(region) !== at))]
  return twice.map((region) => `the region "${region}" is drawn by Page more than once: draw each region's Page once`)
}

const tooLong = (text: string): string => `the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`

const reasonsFor = (problems: readonly Problem[]): readonly string[] => groupedWords(problems.map(refusedAtWrite))

export const refusedIn = (text: string): readonly string[] => {
  if (text.length > DESCRIPTION_CHARS) return [tooLong(text)]
  const problems = problemsIn(text)
  return problems.length > 0 ? reasonsFor(problems) : pagedTwiceIn(text)
}

const appearancesIn = (text: string): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const { statement } of partsIn(text)) {
    if (statement !== null) counts.set(statement, (counts.get(statement) ?? 0) + 1)
  }
  return counts
}

// A change can leave a broken part where it was, but cannot write it again or draw more copies.
const introduced = (kept: string, text: string, changed: ReadonlySet<string>, problems: readonly Problem[]): readonly Problem[] => {
  if (kept === "" || problems.every((one) => one.about !== "part" || changed.has(one.statement))) return problems
  const previous = new Set(problemsIn(kept).map((one) => JSON.stringify(one)))
  if (previous.size === 0) return problems
  const before = appearancesIn(kept)
  const after = appearancesIn(text)
  return problems.filter((one) =>
    one.about !== "part" || changed.has(one.statement) || !previous.has(JSON.stringify(one)) || (after.get(one.statement) ?? 0) > (before.get(one.statement) ?? 0)
  )
}

export const merged = (kept: string, statements: string): Merged => {
  if (statements.length > DESCRIPTION_CHARS) return { kind: "refused", reasons: [`the statements sent hold ${statements.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`] }
  const sent = statementsIn(statements)
  if (sent.length === 0) return { kind: "refused", reasons: [NO_STATEMENT] }
  const text = mergedText(kept.trim() === "" ? statements : kept, statements)
  if (text.length > DESCRIPTION_CHARS) return { kind: "refused", reasons: [tooLong(text)] }
  const problems = problemsIn(text)
  const added = problems.length === 0 ? [] : introduced(kept, text, new Set(sent.map((one) => one.name)), problems)
  const reasons = added.length > 0 ? reasonsFor(added) : pagedTwiceIn(text)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const now = statementsIn(text).map((one) => one.name)
  const before = [...statementsIn(kept).map((one) => one.name), ...sent.filter((one) => !one.removes).map((one) => one.name)]
  const removed = new Set(sent.filter((one) => one.removes).map((one) => one.name))
  const remaining = problems.length === 0 ? {} : { remaining: reasonsFor(problems) }
  return { kind: "described", ...remaining, text, kit: KIT_VERSION, statements: now, dropped: [...new Set(before)].filter((name) => !now.includes(name) && !removed.has(name)) }
}
