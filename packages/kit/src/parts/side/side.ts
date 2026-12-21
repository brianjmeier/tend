import { z } from "zod/v4";

import { holdsAny, part, wideOnly, words } from "../../part";
import { TONES } from "../badge/badge";
import { SIGNED } from "./side.signature";

export const Side = part({
  name: "Side",
  description:
    "One labeled pane inside a Compare (for example Before or After), holding any parts.",
  props: z.object({ label: words, tone: z.enum(TONES), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    'Compare("Queue behavior", [before, after])',
    'before = Side("Before", "plain", [Text("Unbounded in-memory array.")])',
    'after = Side("After", "good", [Text("Bounded coalescing ring buffer.")])',
  ),
});
