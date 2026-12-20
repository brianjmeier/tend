import { z } from "zod/v4";

import { holdsAny, lines, part, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./more.signature";

export const More = part({
  name: "More",
  description:
    "A press with its glyph and word that opens what it holds in a Sheet over the page, named by its word. It is closed until pressed; Close, Esc or pressing the dimmed page closes it. It tells no Tendy. Put in a Head it is no press of its own: it becomes an item of the Head's ⋯, by its glyph and word, with its count of what waits on the person.",
  props: z.object({ word: words, glyph: z.enum(GLYPHS), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [Head([details])])',
      'details = More("Details", "list", [Holds("Held here"), Listed("databases")])',
    ),
    narrow: true,
  },
});
