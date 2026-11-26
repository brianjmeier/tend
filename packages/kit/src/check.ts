import { createParser } from "@openuidev/lang-core"
import type { z } from "zod/v4"

import { KIT, KIT_LIBRARY, KIT_ROOT } from "./kit"
import type { Holds, Part } from "./part"

export type Problem = { readonly part: string; readonly message: string }

type Element = { readonly type: "element"; readonly typeName: string; readonly props: Readonly<Record<string, unknown>> }

const isElement = (value: unknown): value is Element => typeof value === "object" && value !== null && (value as { readonly type?: unknown }).type === "element"

const isWord = (value: unknown): boolean => typeof value === "string" || typeof value === "number" || typeof value === "boolean"

const BY_NAME: ReadonlyMap<string, Part> = new Map(KIT.map((one) => [one.name, one]))

export const heldBy = (holds: Holds, child: unknown): boolean => holds === "any" || (holds !== "none" && isElement(child) && holds.includes(child.typeName))

export const wordsWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly Problem[] => {
  const shape = part.props.shape as Readonly<Record<string, z.ZodType>>
  return Object.entries(shape).flatMap(([key, schema]) => {
    const value = props[key]
    if (!isWord(value)) return []
    const checked = schema.safeParse(value)
    return checked.success ? [] : checked.error.issues.map((issue) => ({ part: part.name, message: `"${key}": ${issue.message}` }))
  })
}

const problemsOf = (part: Part, props: Readonly<Record<string, unknown>>): readonly Problem[] => {
  const children = Array.isArray(props.children) ? props.children : []
  const misplaced = children.filter((child) => !heldBy(part.holds, child)).map((child) => ({
    part: part.name,
    message: `holds only ${[part.holds].flat().join(", ")}, so the ${isElement(child) ? child.typeName : "value"} put in it is left out`,
  }))
  return [...wordsWrong(part, props), ...misplaced]
}

const walked = (value: unknown): readonly Problem[] => {
  if (Array.isArray(value)) return value.flatMap(walked)
  if (!isElement(value)) return []
  const part = BY_NAME.get(value.typeName)
  const own = part === undefined ? [] : problemsOf(part, value.props)
  return [...own, ...Object.values(value.props).flatMap(walked)]
}

const parser = createParser(KIT_LIBRARY.toJSONSchema(), KIT_ROOT)

export const problemsIn = (text: string): readonly Problem[] => {
  const parsed = parser.parse(text)
  return [...parsed.meta.errors.map((error) => ({ part: error.component, message: error.message })), ...walked(parsed.root)]
}
