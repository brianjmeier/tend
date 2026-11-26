import { createParser } from "@openuidev/lang-core"

import { Do } from "./do"
import { KIT_LIBRARY, KIT_ROOT } from "./kit"
import { Press } from "./parts/press/press"

export type Pressable = { readonly word: string; readonly what: string }

type Node = { readonly type?: unknown; readonly typeName?: unknown; readonly props?: unknown }

type Does = { readonly k?: unknown; readonly name?: unknown; readonly mappedProps?: { readonly what?: { readonly v?: unknown } } }

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null

const elementsIn = (value: unknown): readonly Node[] => {
  if (Array.isArray(value)) return value.flatMap(elementsIn)
  if (!isNode(value) || value.type !== "element") return []
  return [value, ...Object.values(isNode(value.props) ? value.props : {}).flatMap(elementsIn)]
}

const whatOf = (does: unknown): string | null => {
  if (!isNode(does)) return null
  const said = does as Does
  const what = said.k === "Comp" && said.name === Do.name ? said.mappedProps?.what?.v : undefined
  return typeof what === "string" ? what : null
}

const parser = createParser(KIT_LIBRARY.toJSONSchema(), KIT_ROOT)

export const pressesIn = (text: string): readonly Pressable[] =>
  elementsIn(parser.parse(text).root).flatMap((element): readonly Pressable[] => {
    if (element.typeName !== Press.name || !isNode(element.props)) return []
    const props = element.props as { readonly word?: unknown; readonly does?: unknown }
    const what = whatOf(props.does)
    return typeof props.word === "string" && what !== null ? [{ word: props.word, what }] : []
  })
