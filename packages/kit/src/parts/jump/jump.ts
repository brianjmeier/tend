import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./jump.signature";

export const Jump = part({
  name: "Jump",
  description:
    "A press, also ⌘K, that opens the jump box over the window: type to narrow every garden and every thing Tend can do, and press one to go there or do it.",
  props: z.object({ word: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Jump("Jump")])', narrow: false },
});
