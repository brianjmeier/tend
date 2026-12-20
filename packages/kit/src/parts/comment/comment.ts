import { z } from "zod/v4";

import { Do } from "../../language";
import { part, sets, shown, words } from "../../part";
import { SIGNED } from "./comment.signature";

const percent = z.number().min(0).max(100);

export const Comment = part({
  name: "Comment",
  description:
    "A remark pinned to one spot of a Sketch, across and down from its top left in percent, with its thread of who said what. What is added to it is handed on.",
  props: z.object({
    about: words,
    x: percent,
    y: percent,
    thread: z.array(z.tuple([words, words])),
    does: Do.ref,
  }),
  controls: { does: sets(shown("Add"), "said") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Sketch("One question", [Comment("The folder box", 62, 46, [["You", "Should this be a picker?"], ["Iris", "Yes. Typed paths go wrong."]], @Do("Answer the remark on the folder box in the sketch."))])])',
    narrow: false,
  },
});
