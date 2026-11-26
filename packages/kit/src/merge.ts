import { problemsIn, type Problem } from "./check"
import { mergedText, statementsIn } from "./language"
import { KIT_VERSION } from "./version"

export const DESCRIPTION_CHARS = 131_072

export type Merged =
  | { readonly kind: "described"; readonly text: string; readonly kit: number; readonly statements: readonly string[]; readonly dropped: readonly string[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] }

const NO_STATEMENT = "statements holds no statement: write one per line as name = Part(...), and name = null to take one out"

const problemWords = (problem: Problem): string => {
  if (problem.about === "text") return `the description: ${problem.message}`
  if (problem.about === "statement") return `${problem.statement}: ${problem.message}`
  return `${problem.statement}, a ${problem.part}: ${problem.message}`
}

const refusedFor = (text: string): readonly string[] => {
  if (text.length > DESCRIPTION_CHARS) return [`the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`]
  return problemsIn(text).map(problemWords)
}

export const merged = (kept: string, statements: string): Merged => {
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
