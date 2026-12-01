import type { Describer } from "../../tend/src/describe"
import { KIT_LANGUAGE } from "./kit"
import { DESCRIPTION_CHARS, merged } from "./merge"
import { tendiesOf } from "./parts/graph/graph"
import { placedIn, statementsIn } from "./language"
import { placedDeepIn, pressesIn } from "./presses"
import { KIT_VERSION } from "./version"

const tendiesIn = (text: string): readonly string[] => [...new Set(placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap((placed) => (placed.part === "Graph" ? tendiesOf(placed.props.nodes) : [])))]

const NOTE_PARTS: readonly string[] = ["Table", "Graph", "Explain"]

const NOTE_PARTS_WORDS = 'parts holds Table(...), Graph(...) and Explain(...) calls only, on one line and separated by commas, as Graph("Who reads the list", [["rule", "Read rule", "", "", ""]], []), or "" for none: write anything else in the markdown'

const noteParts = (parts: string): readonly string[] => {
  if (parts.trim() === "") return []
  if (/[\r\n]/.test(parts)) return [NOTE_PARTS_WORDS]
  const text = `root = Stack("stack", [${parts}])`
  const children = placedIn(KIT_LANGUAGE.parse(text).root)?.props.children
  const held = Array.isArray(children) ? children.map(placedIn) : []
  const only = statementsIn(text).length === 1 && held.length > 0 && held.every((one) => one !== null && NOTE_PARTS.includes(one.part))
  return only ? [] : [NOTE_PARTS_WORDS]
}

export const KIT_DESCRIBER: Describer = { merged, pressesIn, tendiesIn, noteParts, valueChars: DESCRIPTION_CHARS, kit: KIT_VERSION }
