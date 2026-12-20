import { z } from "zod/v4";

import { part, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./tip.signature";

export const Tip = part({
  name: "Tip",
  description:
    "A glyph with no room for its word, which shows the word when you rest on it or reach it from the keyboard.",
  props: z.object({ words, glyph: z.enum(GLYPHS) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("row", [Tip("Billing rewrite", "sprout"), Tip("Settings", "settings"), Tip("Waiting on you", "inbox")])',
    narrow: false,
  },
});
