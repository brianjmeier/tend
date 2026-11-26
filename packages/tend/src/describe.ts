import { createParser, mergeStatements, split, tokenize } from "@openuidev/lang-core"

import { KIT_LIBRARY, KIT_ROOT, problemsIn, type Problem } from "../../kit/src/index"
import type { Answer, Described } from "../../protocol/src/index"
import { done, doneAll, refused } from "./answers"

// replace with packages/kit's own version number once it exports one
export const KIT_VERSION = 1

export const DESCRIPTION_CHARS = 131_072

export type Describing =
  | { readonly kind: "described"; readonly text: string; readonly statements: readonly string[]; readonly dropped: readonly string[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] }

export type DescribedPress = { readonly word: string; readonly what: string }

const NO_STATEMENT = "statements holds no statement: write one per line as name = Part(...), and name = null to take one out"

const NOTHING_LEFT = "the garden would be described by nothing: write root = Part(...), the entry, and the statements it names"

const parser = createParser(KIT_LIBRARY.toJSONSchema(), KIT_ROOT)

type Statement = { readonly name: string; readonly removes: boolean }

const statementsOf = (text: string): readonly Statement[] => split(tokenize(text)).map((one) => ({ name: one.id, removes: /=\s*null\s*$/.test(text.slice(one.start, one.end)) }))

type Node = { readonly type?: unknown; readonly typeName?: unknown; readonly componentId?: unknown; readonly props?: unknown }

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null

const elementsIn = (value: unknown): readonly Node[] => {
  if (Array.isArray(value)) return value.flatMap(elementsIn)
  if (!isNode(value) || value.type !== "element") return []
  return [value, ...Object.values(isNode(value.props) ? value.props : {}).flatMap(elementsIn)]
}

const statementOf = (element: Node): string => String(element.componentId ?? "").split(".")[0] ?? ""

type Read = ReturnType<typeof parser.parse>

const namedBy = (read: Read, problem: Problem): readonly string[] => {
  const said = read.meta.errors.filter((one) => one.component === problem.part && one.message === problem.message).map((one) => one.statementId ?? "")
  const held = elementsIn(read.root).filter((one) => one.typeName === problem.part).map(statementOf)
  return [...new Set(said.length > 0 ? said : held)].filter((name) => name !== "")
}

const problemWords = (read: Read) => (problem: Problem): string => {
  const named = namedBy(read, problem)
  return named.length === 0 ? `a ${problem.part}: ${problem.message}` : `${named.join(" or ")}, a ${problem.part}: ${problem.message}`
}

const refusedFor = (text: string): readonly string[] => {
  if (text.trim() === "") return [NOTHING_LEFT]
  if (text.length > DESCRIPTION_CHARS) return [`the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: say it in fewer or shorter statements`]
  const problems = problemsIn(text)
  return problems.map(problemWords(parser.parse(text)))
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

type Does = { readonly mappedProps?: { readonly what?: { readonly v?: unknown } } }

const whatOf = (does: unknown): string | null => {
  const what = isNode(does) ? (does as Does).mappedProps?.what?.v : undefined
  return typeof what === "string" ? what : null
}

export const pressesIn = (text: string): readonly DescribedPress[] =>
  elementsIn(parser.parse(text).root).flatMap((element): readonly DescribedPress[] => {
    if (element.typeName !== "Press" || !isNode(element.props)) return []
    const props = element.props as { readonly word?: unknown; readonly does?: unknown }
    const what = whatOf(props.does)
    return typeof props.word === "string" && what !== null ? [{ word: props.word, what }] : []
  })

export const DESCRIBED_BY_ITS_TENDY = "a garden's description is written and read by its own Tendy, in its own call: the person, a supervisor and a toolkit's own hand write none"

export const NO_DESCRIPTION = "your garden has no description yet: write one with board.describe"

export const describedAnswer = (describing: Describing): Answer =>
  describing.kind === "described"
    ? doneAll({ statements: [...describing.statements], dropped: [...describing.dropped] })
    : refused("invalid", `the description was refused, so nothing was kept and your garden still shows what it did: ${describing.reasons.join("; ")}`)

export const descriptionAnswer = (described: Described): Answer => (described.kind === "described" ? doneAll({ description: described.text, kit: described.kit }) : done("none", NO_DESCRIPTION))

export const pressedWords = (press: DescribedPress): string => `The person pressed ${JSON.stringify(press.word)} in your garden, which does ${JSON.stringify(press.what)}.`

export type PressFound = { readonly kind: "press"; readonly press: DescribedPress } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (name: string, described: Described, what: string): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: nothing was told`) }
  const press = pressesIn(described.text).find((one) => one.what === what)
  return press === undefined ? { kind: "refused", answer: refused("denied", `${name}'s garden holds no press that does ${JSON.stringify(what)}, so nothing was told`) } : { kind: "press", press }
}
