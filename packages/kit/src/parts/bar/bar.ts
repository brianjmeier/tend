import { z } from "zod/v4";

import { holdsAny, part } from "../../part";
import { SIGNED } from "./bar.signature";

export const BAR_PLACES = ["top", "foot"] as const;

export const Bar = part({
  name: "Bar",
  description:
    "A strip across the top or the foot of what holds it, holding any part in a row that wraps.",
  props: z.object({ at: z.enum(BAR_PLACES), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Bar("top", [Path("Garden path"), Jump("Jump")])])',
    narrow: true,
  },
});
