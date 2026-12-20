import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./wordmark.signature";

export const Wordmark = part({
  name: "Wordmark",
  description:
    'A name in the hand face with a glyph, as a mark heads a place: the glyph "beside" the words, or as their "initial", drawn in place of their first letter. It is read as its words, and nothing presses it.',
  props: z.object({
    words,
    glyph: z.enum(GLYPHS),
    glyphAt: z.enum(["beside", "initial"]),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [beside, initial])',
      'beside = Wordmark("Garden", "leaf", "beside")',
      'initial = Wordmark("Tend", "sprout", "initial")',
    ),
    narrow: false,
  },
});
