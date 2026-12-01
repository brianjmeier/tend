import type { Describer } from "../../tend/src/describe"
import { KIT_LANGUAGE } from "./kit"
import { DESCRIPTION_CHARS, merged } from "./merge"
import { tendiesOf } from "./parts/graph/graph"
import { placedDeepIn, pressesIn } from "./presses"
import { KIT_VERSION } from "./version"

const tendiesIn = (text: string): readonly string[] => [...new Set(placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap((placed) => (placed.part === "Graph" ? tendiesOf(placed.props.nodes) : [])))]

export const KIT_DESCRIBER: Describer = { merged, pressesIn, tendiesIn, valueChars: DESCRIPTION_CHARS, kit: KIT_VERSION }
