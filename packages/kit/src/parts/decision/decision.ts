import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./decision.signature";

export const Decision = part({
  name: "Decision",
  description:
    "A whole question, answered where it is asked: each option with what it leads to, nothing picked for you. Named by its ask and read live; about names the statements of the board the question concerns, each marked with the question's state, or [] for none.",
  props: z.object({ ask: words, about: z.array(z.any()) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Decision("ask-cap", [])])',
    narrow: true,
  },
});
