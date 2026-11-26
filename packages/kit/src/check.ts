import { createParser, tokenize } from "@openuidev/lang-core"
import type { z } from "zod/v4"

import { Do } from "./do"
import { KIT, KIT_LIBRARY, KIT_ROOT } from "./kit"
import type { Holds, Part } from "./part"

export const DEEPEST = 64

export const MOST_STATEMENTS = 500

export const MOST_PARTS = 2000

export const DEEPEST_PARTS = 32

export type Problem =
  | { readonly about: "part"; readonly statement: string; readonly part: string; readonly message: string }
  | { readonly about: "statement"; readonly statement: string; readonly message: string }
  | { readonly about: "text"; readonly message: string }

type Element = { readonly type: "element"; readonly typeName: string; readonly props: Readonly<Record<string, unknown>>; readonly statementId?: string }

type Said = { readonly k: string; readonly [key: string]: unknown }

type Step = { readonly type: string; readonly name?: string; readonly params?: { readonly what?: unknown } }

const LITERAL = "a description is literal"

const START = "a description starts with root = Stack(...)"

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null

const isElement = (value: unknown): value is Element => isObject(value) && value.type === "element"

const isSaid = (value: unknown): value is Said => isObject(value) && !isElement(value) && typeof value.k === "string"

const isWord = (value: unknown): boolean => typeof value === "string" || typeof value === "number" || typeof value === "boolean"

const BY_NAME: ReadonlyMap<string, Part> = new Map(KIT.map((one) => [one.name, one]))

const shapeOf = (part: Part): Readonly<Record<string, z.ZodType>> => part.props.shape as Readonly<Record<string, z.ZodType>>

const isAction = (part: Part, key: string): boolean => shapeOf(part)[key] === Do.ref

const SAYING: Readonly<Record<string, (said: Said) => string>> = {
  StateRef: (said) => `reads ${String(said.n)}`,
  RuntimeRef: (said) => `reads ${String(said.n)}`,
  Member: () => "reads a field of something",
  Index: () => "reads an item of something",
  Ternary: () => "is a condition",
  BinOp: (said) => `uses the operator ${String(said.op)}`,
  UnaryOp: (said) => `uses the operator ${String(said.op)}`,
  Comp: (said) => `calls @${String(said.name)}`,
}

const whatSaid = (said: Said): string => SAYING[said.k]?.(said) ?? `is an expression (${said.k})`

const isDo = (said: Said): boolean => {
  const args = Array.isArray(said.args) ? (said.args as readonly unknown[]) : []
  const [word] = args
  return args.length === 1 && isSaid(word) && word.k === "Str" && typeof word.v === "string" && word.v.length > 0
}

const wrapsOneDo = (said: Said): boolean => {
  const [list] = said.k === "Comp" && said.name === "Action" && Array.isArray(said.args) ? (said.args as readonly unknown[]) : []
  const steps = isSaid(list) && Array.isArray(list.els) ? (list.els as readonly unknown[]) : []
  const [step] = steps
  return steps.length === 1 && isSaid(step) && step.k === "Comp" && step.name === Do.name && isDo(step)
}

export const heldBy = (holds: Holds, child: unknown): boolean => holds === "any" || (holds !== "none" && isElement(child) && holds.includes(child.typeName))

export const wordsWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] =>
  Object.entries(shapeOf(part)).flatMap(([key, schema]) => {
    const value = props[key]
    if (!isWord(value)) return []
    const checked = schema.safeParse(value)
    return checked.success ? [] : checked.error.issues.map((issue) => `"${key}": ${issue.message}`)
  })

const actionWrong = (part: Part, key: string, value: unknown): readonly string[] => {
  if (!isSaid(value)) return []
  if (value.k === "Comp" && value.name === Do.name) return isDo(value) ? [] : [`"${key}": @${Do.name} takes one word, so this ${part.name} is left out`]
  if (wrapsOneDo(value)) return [`"${key}": write the @${Do.name} on its own; Action(...) is not the kit's own`]
  const named = value.k === "Comp" ? `@${String(value.name)}` : whatSaid(value)
  return [`"${key}": only @${Do.name}("word") is the kit's own, so ${named} does nothing here and this ${part.name} is left out`]
}

const valueWrong = (key: string, value: unknown): readonly string[] => {
  const values = Array.isArray(value) ? value : [value]
  return values.filter(isSaid).map((said) => `"${key}" ${whatSaid(said)}; ${LITERAL}`)
}

const childrenWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] => {
  const children = Array.isArray(props.children) ? props.children : []
  return children
    .filter((child) => !isSaid(child) && (!isElement(child) || !heldBy(part.holds, child)))
    .map((child) => (isElement(child) ? `holds only ${[part.holds].flat().join(", ")}, so the ${child.typeName} put in it is left out` : "holds only parts, so the value put in it is left out"))
}

const messagesOf = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] => [
  ...wordsWrong(part, props),
  ...Object.entries(props).flatMap(([key, value]) => (isAction(part, key) ? actionWrong(part, key, value) : valueWrong(key, value))),
  ...childrenWrong(part, props),
]

const walked = (value: unknown, statement: string): readonly Problem[] => {
  if (Array.isArray(value)) return value.flatMap((each) => walked(each, statement))
  if (!isElement(value)) return []
  const here = value.statementId ?? statement
  const part = BY_NAME.get(value.typeName)
  const own = part === undefined ? [] : messagesOf(part, value.props).map((message): Problem => ({ about: "part", statement: here, part: value.typeName, message }))
  return [...own, ...Object.values(value.props).flatMap((each) => walked(each, here))]
}

const OPEN: ReadonlySet<number> = new Set([1, 3, 5])

const CLOSE: ReadonlySet<number> = new Set([2, 4, 6])

const depthOf = (text: string): number =>
  tokenize(text).reduce(
    (at, token) => {
      const now = at.now + (OPEN.has(token.t) ? 1 : 0) - (CLOSE.has(token.t) ? 1 : 0)
      return { now, most: Math.max(at.most, now) }
    },
    { now: 0, most: 0 },
  ).most

const sizeOf = (root: unknown): { readonly parts: number; readonly deepest: number } => {
  let parts = 0
  let deepest = 0
  const visit = (value: unknown, depth: number): void => {
    if (parts > MOST_PARTS || deepest > DEEPEST_PARTS) return
    if (Array.isArray(value)) {
      value.forEach((each) => visit(each, depth))
      return
    }
    if (!isElement(value)) return
    parts += 1
    deepest = Math.max(deepest, depth)
    Object.values(value.props).forEach((each) => visit(each, depth + 1))
  }
  visit(root, 0)
  return { parts, deepest }
}

const parser = createParser(KIT_LIBRARY.toJSONSchema(), KIT_ROOT)

type Parsed = ReturnType<typeof parser.parse>

const whole = (message: string): Problem => ({ about: "text", message })

const about = (statement: string, message: string): Problem => ({ about: "statement", statement, message })

export const problemFrom = (error: { readonly message: string; readonly statementId?: string; readonly component?: string }): Problem => {
  if (error.statementId === undefined) return whole(error.message)
  if (error.component === undefined) return about(error.statementId, error.message)
  return { about: "part", statement: error.statementId, part: error.component, message: error.message }
}

const statementsOf = (parsed: Parsed): readonly Problem[] => [
  ...Object.keys(parsed.stateDeclarations ?? {}).map((name) => about(name, `is a $variable; ${LITERAL}, so write its value where it is used`)),
  ...(parsed.queryStatements ?? []).map((query) => about(query.statementId, `is a Query; ${LITERAL} and reaches no data`)),
  ...(parsed.mutationStatements ?? []).map((mutation) => about(mutation.statementId, `is a Mutation; ${LITERAL} and reaches no data`)),
  ...parsed.meta.unresolved.map((name) => about(name, "is used but never written")),
  ...parsed.meta.orphaned.map((name) => about(name, "is not reached from root, so it is not drawn")),
]

const rootOf = (parsed: Parsed): readonly Problem[] => {
  const root = parsed.root as Element | null
  if (root === null && parsed.meta.errors.some((error) => error.statementId === "root")) return []
  if (root === null) return [whole(parsed.meta.statementCount === 0 ? `has no statements; ${START}` : `has no root; ${START}`)]
  if (root.typeName === KIT_ROOT) return []
  return [about(root.statementId ?? "root", `is a ${root.typeName}, and a description's root is always a ${KIT_ROOT}`)]
}

export const problemsIn = (text: string): readonly Problem[] => {
  const depth = depthOf(text)
  if (depth > DEEPEST) return [whole(`nests brackets ${depth} deep; a description nests them at most ${DEEPEST} deep`)]
  const parsed = parser.parse(text)
  if (parsed.meta.statementCount > MOST_STATEMENTS) return [whole(`has ${parsed.meta.statementCount} statements; a description holds at most ${MOST_STATEMENTS}`)]
  const size = sizeOf(parsed.root)
  if (size.parts > MOST_PARTS) return [whole(`draws more than ${MOST_PARTS} parts; a description draws at most ${MOST_PARTS}`)]
  if (size.deepest > DEEPEST_PARTS) return [whole(`nests parts more than ${DEEPEST_PARTS} deep; a description nests them at most ${DEEPEST_PARTS} deep`)]
  return [...rootOf(parsed), ...parsed.meta.errors.filter((error) => error.code !== "no-root").map(problemFrom), ...statementsOf(parsed), ...walked(parsed.root, "root")]
}

const onlyDo = (value: unknown): boolean => {
  const steps = isObject(value) && Array.isArray(value.steps) ? (value.steps as readonly Step[]) : []
  const [step] = steps
  return steps.length === 1 && step !== undefined && step.type === "custom_action" && step.name === Do.name && typeof step.params?.what === "string" && step.params.what.length > 0
}

export const drawable = (part: Part, props: Readonly<Record<string, unknown>>): boolean =>
  wordsWrong(part, props).length === 0 && Object.keys(shapeOf(part)).every((key) => !isAction(part, key) || onlyDo(props[key]))

export const drawsAs = (child: unknown): boolean => {
  const part = isElement(child) ? BY_NAME.get(child.typeName) : undefined
  return part !== undefined && isElement(child) && drawable(part, child.props)
}
