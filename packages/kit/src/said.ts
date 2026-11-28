import { problemsIn, shippedProblemsIn, type Problem } from "./check"

export type Piece = { readonly kind: "words" | "statement" | "part"; readonly text: string }

const piece = (kind: Piece["kind"], text: string): Piece => ({ kind, text })

export const problemPieces = (problem: Problem): readonly Piece[] => {
  if (problem.about === "text") return [piece("words", `The description ${problem.message}`)]
  if (problem.about === "statement") return [piece("statement", problem.statement), piece("words", ` ${problem.message}`)]
  return [piece("words", "In "), piece("statement", problem.statement), piece("words", ", "), piece("part", problem.part), piece("words", ` ${problem.message}`)]
}

export const problemWords = (problem: Problem): string => problemPieces(problem).map((one) => one.text).join("")

export const said = (text: string): readonly string[] => problemsIn(text).map(problemWords)

export const saidShipped = (text: string): readonly string[] => shippedProblemsIn(text).map(problemWords)
