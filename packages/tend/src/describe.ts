import { mergeStatements, split, tokenize } from "@openuidev/lang-core"

import { KIT_VERSION, pressesIn, problemsIn, type Pressable, type Problem } from "../../kit/src/index"
import type { Answer, Described } from "../../protocol/src/index"
import { done, doneAll, refused } from "./answers"

export const DESCRIPTION_CHARS = 131_072

export type Describing =
  | { readonly kind: "described"; readonly text: string; readonly statements: readonly string[]; readonly dropped: readonly string[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] }

const NO_STATEMENT = "statements holds no statement: write one per line as name = Part(...), and name = null to take one out"

type Statement = { readonly name: string; readonly removes: boolean }

const statementsOf = (text: string): readonly Statement[] => split(tokenize(text)).map((one) => ({ name: one.id, removes: /=\s*null\s*$/.test(text.slice(one.start, one.end)) }))

const problemWords = (problem: Problem): string => {
  if (problem.about === "text") return `the description: ${problem.message}`
  if (problem.about === "statement") return `${problem.statement}: ${problem.message}`
  return `${problem.statement}, a ${problem.part}: ${problem.message}`
}

const refusedFor = (text: string): readonly string[] => {
  if (text.length > DESCRIPTION_CHARS) return [`the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`]
  return problemsIn(text).map(problemWords)
}

export const describedWith = (kept: string, statements: string): Describing => {
  const sent = statementsOf(statements)
  if (sent.length === 0) return { kind: "refused", reasons: [NO_STATEMENT] }
  const text = mergeStatements(kept.trim() === "" ? statements : kept, statements)
  const reasons = refusedFor(text)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const now = statementsOf(text).map((one) => one.name)
  const before = [...statementsOf(kept).map((one) => one.name), ...sent.filter((one) => !one.removes).map((one) => one.name)]
  const removed = new Set(sent.filter((one) => one.removes).map((one) => one.name))
  return { kind: "described", text, statements: now, dropped: [...new Set(before)].filter((name) => !now.includes(name) && !removed.has(name)) }
}

export const DESCRIBED_BY_ITS_TENDY = "a garden's description is written and read by its own Tendy, in its own call: the person, a supervisor and a toolkit's own hand write none"

export const NO_DESCRIPTION = "your garden has no description yet: write one with board.describe"

export const describedAnswer = (describing: Describing): Answer =>
  describing.kind === "described"
    ? doneAll({ statements: [...describing.statements], dropped: [...describing.dropped] })
    : refused("invalid", `the description was refused, so nothing was kept and your garden still shows what it did: ${describing.reasons.join("; ")}`)

export const descriptionAnswer = (described: Described): Answer => (described.kind === "described" ? doneAll({ description: described.text, kit: described.kit }) : done("none", NO_DESCRIPTION))

export const pressedWords = (press: Pressable): string => `The person pressed ${JSON.stringify(press.word)} in your garden, which does ${JSON.stringify(press.what)}.`

export type PressFound = { readonly kind: "press"; readonly press: Pressable } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (name: string, described: Described, what: string): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: nothing was told`) }
  const press = pressesIn(described.text).find((one) => one.what === what)
  return press === undefined ? { kind: "refused", answer: refused("denied", `${name}'s garden holds no press that does ${JSON.stringify(what)}, so nothing was told`) } : { kind: "press", press }
}
