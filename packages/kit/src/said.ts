import { problemsIn, type Problem } from "./check"

export const line = (problem: Problem): string => {
  if (problem.about === "text") return `the text: ${problem.message}`
  if (problem.about === "statement") return `${problem.statement}: ${problem.message}`
  return `${problem.statement} ${problem.part}: ${problem.message}`
}

export const said = (text: string): readonly string[] => problemsIn(text).map(line)

export const inStack = (...parts: readonly string[]): string => `root = Stack("stack", [${parts.join(", ")}])`
