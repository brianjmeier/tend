import { z } from "zod/v4";

import { Do } from "../../language";
import { lines, namedBy, part, shown, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./confirm.signature";

export const Confirm = part({
  name: "Confirm",
  description:
    "Asks once before something hard to undo: the question, a line naming what will happen, the press that does it, and Keep it. Neither press is picked for the person. It is open while it is in the description; Keep it, Esc or pressing the dimmed page does closes.",
  props: z.object({
    question: words,
    says: words,
    yes: words,
    glyph: z.enum(GLYPHS),
    does: Do.ref,
    closes: Do.ref,
  }),
  controls: { does: namedBy("yes"), closes: shown("Keep it") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [rest])',
      'rest = Confirm("Rest this garden?", "Its Tendy stops. Everything is kept, and you can wake it.", "Rest it", "archive", @Do("Rest this garden now: stop its Tendy and keep everything."), @Do("Keep this garden running, and ask nothing more about resting it."))',
    ),
    narrow: true,
  },
});
