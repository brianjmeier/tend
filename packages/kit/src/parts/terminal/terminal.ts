import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./terminal.signature";

export const Terminal = part({
  name: "Terminal",
  description:
    "The holder for a program's own output: its name over the lines it printed.",
  props: z.object({ name: words, lines: z.array(z.string()) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Terminal("Replaying Tuesday on a copy", ["$ replay --day tue", "412 orders replayed", "3 failed at the tax step"])])',
    narrow: false,
  },
});
