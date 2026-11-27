import { z } from "zod/v4"

import { part, words } from "../../part"
import { GLYPHS } from "../press/press"
import { SIGNED } from "./wordmark.signature"

export const Wordmark = part({
  name: "Wordmark",
  description: "A name in the hand face beside a glyph, as a mark heads a place. It is read as its words, and nothing presses it.",
  props: z.object({ words, glyph: z.enum(GLYPHS) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Wordmark("Tend", "leaf")])', narrow: false },
})
