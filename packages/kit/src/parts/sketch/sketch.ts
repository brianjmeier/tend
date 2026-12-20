import { z } from "zod/v4";

import { holdsOnly, lines, part, words } from "../../part";
import { Comment } from "../comment/comment";
import { SIGNED } from "./sketch.signature";

export const Sketch = part({
  name: "Sketch",
  description:
    "The holder for a free drawing, under its name, with the Comments pinned to it.",
  props: z.object({ name: words, children: holdsOnly(Comment) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("cards", [plain, marked])',
      'plain = Sketch("A garden that teaches", [])',
      'marked = Sketch("One question", [box, start])',
      'box = Comment("The folder box", 62, 46, [["You", "Typing a path is where people give up."], ["Iris", "I can list the folders that hold code and let you pick one."]], @Do("Answer the remark on the folder box in the sketch."))',
      'start = Comment("Start", 24, 58, [], @Do("Answer the remark on the start of the sketch."))',
    ),
    narrow: false,
  },
});
