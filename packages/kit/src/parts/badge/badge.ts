import { z } from "zod/v4"

import { part, words } from "../../part"
import { SIGNED } from "./badge.signature"

export const TONES = ["plain", "good", "warn"] as const

export const Badge = part({
  name: "Badge",
  description: "One or two words about a thing.",
  props: z.object({ words, tone: z.enum(TONES) }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Badge("Plain", "plain"), Badge("Going", "good"), Badge("Waiting on you", "warn")])', narrow: false },
})
