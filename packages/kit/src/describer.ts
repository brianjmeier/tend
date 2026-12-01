import type { Describer } from "../../tend/src/describe"
import { DESCRIPTION_CHARS, merged } from "./merge"
import { pressesIn } from "./presses"
import { KIT_VERSION } from "./version"

export const KIT_DESCRIBER: Describer = { merged, pressesIn, tendiesIn: () => [], valueChars: DESCRIPTION_CHARS, kit: KIT_VERSION }
