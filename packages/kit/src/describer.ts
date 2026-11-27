import type { Describer } from "../../tend/src/describe"
import { DESCRIPTION_CHARS, merged } from "./merge"
import { pressesIn } from "./presses"

export const KIT_DESCRIBER: Describer = { merged, pressesIn, valueChars: DESCRIPTION_CHARS }
