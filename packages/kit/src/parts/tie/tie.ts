import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./tie.signature";

export const Tie = part({
  name: "Tie",
  description:
    "Why one thing depends on another garden, in plain words, ending in that garden named live by its Tendy; pressing the name goes there.",
  props: z.object({ words, to: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Tie("waits for the rate limiter to land", "t-reed"), Tie("would break it", "t-nobody")])',
    narrow: false,
  },
});
