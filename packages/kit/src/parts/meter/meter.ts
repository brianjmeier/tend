import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./meter.signature";

export const Meter = part({
  name: "Meter",
  description: "How far along: a short bar and the words that say it.",
  props: z.object({
    words,
    done: z.number().int().min(0),
    of: z.number().int().min(1),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Meter("11 of 12 checks green", 11, 12), Meter("3 of 8 services moved", 3, 8)])',
    narrow: false,
  },
});
