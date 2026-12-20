import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { SIGNED } from "./reading.signature";

export const Reading = part({
  name: "Reading",
  description:
    "One measured thing: its name, its value, a note, and where it has been if that is known.",
  props: z.object({
    name: words,
    value: words,
    note: words,
    trend: z.array(z.number()),
  }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("cards", [queue, builders])',
      'queue = Reading("Payment queue", "12 waiting", "Drains in under a minute", [2, 4, 3, 6, 2, 3, 5, 2, 3, 2, 4, 3])',
      'builders = Reading("Builders working", "24", "Six per batch", [])',
    ),
    narrow: false,
  },
});
