import { createContext, useContext, type ReactNode } from "react"

import { KIT_LANGUAGE } from "../../../../packages/kit/src/kit"
import { mergedText, rootRenamed } from "../../../../packages/kit/src/language"
import { partsIn } from "../../../../packages/kit/src/presses"

export type Covered = { readonly drawn: ReadonlySet<string>; readonly named: ReadonlySet<string>; readonly kinds: ReadonlySet<string> }

const DRAWN_BY_THE_FRAME = ["needs-you", "conversation"]

const KINDS_DRAWN_BY: Readonly<Record<string, readonly string[]>> = {
  Plots: ["gardens", "tendies-started"],
  Tendies: ["gardens", "tendies-started"],
  Head: ["tendy-header"],
  Running: ["always-running"],
}

const regionOf = (props: Readonly<Record<string, unknown>>): readonly string[] => (typeof props.region === "string" ? [props.region] : [])

export const coveredBy = (text: string): Covered => {
  const placed = partsIn(text)
  return {
    drawn: new Set(placed.flatMap((one) => (one.part === "Region" ? regionOf(one.props) : []))),
    named: new Set(placed.flatMap((one) => regionOf(one.props))),
    kinds: new Set([...DRAWN_BY_THE_FRAME, ...placed.flatMap((one) => KINDS_DRAWN_BY[one.part] ?? [])]),
  }
}

const STANDARD: readonly { readonly part: string; readonly statement: string }[] = [
  { part: "Asks", statement: 'Asks("own")' },
  { part: "Proposals", statement: 'Proposals("asks")' },
  { part: "Regions", statement: "Regions()" },
]

export const standardAfter = (text: string, holdsAsks: boolean): string | null => {
  const named = new Set(partsIn(text).map((one) => one.part))
  const missing = STANDARD.filter((one) => !named.has(one.part) && (one.part !== "Proposals" || holdsAsks))
  return missing.length === 0 ? null : `root = Stack("stack", [${missing.map((one) => one.statement).join(", ")}])`
}

export const namesHead = (text: string): boolean => partsIn(text).some((one) => one.part === "Head")

type Child = { readonly typeName: unknown; readonly statementId: unknown }

const childrenOf = (root: unknown): readonly Child[] => {
  const node = root as { readonly typeName: unknown; readonly props: { readonly children: unknown } }
  return node.typeName === "Stack" && Array.isArray(node.props.children) ? node.props.children : [root as Child]
}

const named = (child: Child): child is Child & { readonly statementId: string } => typeof child.statementId === "string" && child.statementId !== "root"

const ON_CANVAS = "onCanvas"

const canvasRoot = (outside: readonly string[], inside: readonly string[]): string => `root = Stack("stack", [${[...outside, `Conversation("Talk", [${inside.join(", ")}])`].join(", ")}])`

export const onCanvas = (text: string): string => {
  if (partsIn(text).some((one) => one.part === "Conversation")) return text
  const children = childrenOf(KIT_LANGUAGE.parse(text).root)
  if (!children.every(named)) return mergedText(rootRenamed(text, ON_CANVAS), canvasRoot([], [ON_CANVAS]))
  const heads = children.filter((child) => child.typeName === "Head")
  return mergedText(text, canvasRoot(heads.map((one) => one.statementId), children.filter((child) => !heads.includes(child)).map((one) => one.statementId)))
}

export const NOTHING_COVERED: Covered = { drawn: new Set(), named: new Set(), kinds: new Set(DRAWN_BY_THE_FRAME) }

const Covering = createContext<Covered | null>(null)

export function CoveredIn({ covered, children }: { readonly covered: Covered; readonly children: ReactNode }) {
  return <Covering.Provider value={covered}>{children}</Covering.Provider>
}

export const useCovered = (): Covered => {
  const covered = useContext(Covering)
  if (covered === null) throw new Error("What a description's own parts already draw is handed in where it is drawn.")
  return covered
}
