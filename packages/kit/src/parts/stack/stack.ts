import { z } from "zod/v4";

import { holdsAny, part, wideOnly } from "../../part";
import { SIGNED } from "./stack.signature";

export const LAYOUTS = ["stack", "row", "cards"] as const;

export const Stack = part({
  name: "Stack",
  description:
    "Lays its children out: one under another, side by side, or as cards.",
  props: z.object({ as: z.enum(LAYOUTS), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "cards",
    'Card([Text("First")]), Card([Text("Second")]), Card([Text("Third")])',
  ),
});
