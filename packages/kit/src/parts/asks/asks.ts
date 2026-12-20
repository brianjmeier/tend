import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./asks.signature";

export const ASKS_REACH = ["own", "inside"] as const;

export const Asks = part({
  name: "Asks",
  description:
    "The questions waiting on the person where they arise, read live: each one the garden in view's own Tendy or its helpers ask is a line that opens its Decision in place, the first open; with inside, each one asked further in is a line that steps into the garden it arose in.",
  props: z.object({ reach: z.enum(ASKS_REACH) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Asks("inside")])', narrow: false },
});
