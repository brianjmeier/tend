import { createLibrary, createParser, defineAction, defineComponent, type DefinedComponent } from "@openuidev/lang-core"
import { z } from "zod/v4"

export const GLYPHS = ["plus", "check", "x", "search", "settings", "home", "leaf", "play", "pencil", "folder", "file", "external", "archive", "retry", "health", "terminal", "users", "list", "clock", "inbox"] as const

export type Glyph = (typeof GLYPHS)[number]

export const LAYOUTS = ["stack", "row", "cards"] as const

export const TONES = ["plain", "good", "warn"] as const

export type Holds = "none" | "any" | readonly string[]

export type Part<S extends z.ZodObject = z.ZodObject> = DefinedComponent<S, null> & { readonly holds: Holds }

const part = <S extends z.ZodObject>(name: string, description: string, props: S, holds: Holds): Part<S> => ({
  ...defineComponent({ name, description, props, component: null }),
  holds,
})

const words = z.string().min(1)

const anything = z.array(z.any())

export const Do = defineAction({
  name: "Do",
  description: "What pressing does, by the name the page that shows it knows it by.",
  params: z.object({ what: words }),
})

export const Stack = part("Stack", "Lays its children out: one under another, side by side, or as cards.", z.object({ as: z.enum(LAYOUTS), children: anything }), "any")

export const Section = part("Section", "A Stack with a name over it.", z.object({ name: words, as: z.enum(LAYOUTS), children: anything }), "any")

export const Card = part("Card", "A surface that holds whatever is put in it.", z.object({ children: anything }), "any")

export const Title = part("Title", "A name, large.", z.object({ words }), "none")

export const Label = part("Label", "A small name over a run of things.", z.object({ words }), "none")

export const Text = part("Text", "A paragraph.", z.object({ words }), "none")

export const Press = part("Press", "Something to press: a glyph beside a word, never one without the other.", z.object({ word: words, glyph: z.enum(GLYPHS), does: Do.ref }), "none")

export const Badge = part("Badge", "One or two words about a thing.", z.object({ words, tone: z.enum(TONES) }), "none")

export const Column = part("Column", "One column of a Board.", z.object({ name: words, children: anything }), "any")

export const Board = part("Board", "Columns side by side, each holding whatever is put in it. Stacks them when narrow.", z.object({ name: words, children: z.array(Column.ref) }), [Column.name])

export const KIT: readonly Part[] = [Stack, Section, Card, Title, Label, Text, Press, Badge, Board, Column]

export const KIT_ROOT = Stack.name

export const KIT_LIBRARY = createLibrary({ root: KIT_ROOT, components: [...KIT], actions: [Do] })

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
    message: `${part.name} holds only ${[part.holds].flat().join(", ")}, so the ${isElement(child) ? child.typeName : "value"} put in it is left out`,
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
