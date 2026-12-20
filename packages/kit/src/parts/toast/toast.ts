import { z } from "zod/v4";

import { Do } from "../../language";
import { lines, namedBy, part, shown, words } from "../../part";
import { GLYPHS } from "../press/press";
import { SIGNED } from "./toast.signature";

export const Toast = part({
  name: "Toast",
  description:
    "One line saying what just happened, with the press that takes it back and a Dismiss press. It does not take the keyboard. It is shown while it is in the description; Dismiss, or Esc while in it, does closes.",
  props: z.object({
    said: words,
    word: words,
    glyph: z.enum(GLYPHS),
    does: Do.ref,
    closes: Do.ref,
  }),
  controls: { does: namedBy("word"), closes: shown("Dismiss") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [answered])',
      'answered = Toast("Answered: one migration, tonight.", "Take back", "retry", @Do("Take back the answer about the migration, and ask again."), @Do("Let the answer stand, and say nothing more about it."))',
    ),
    narrow: true,
  },
});
