import type { Describer } from "../../tend/src/describe"
import { merged } from "./merge"
import { pressesIn } from "./presses"

export const KIT_DESCRIBER: Describer = { merged, pressesIn }
