import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./record.signature";

export const RecordPart = part({
  name: "Record",
  description:
    "Something that happened, kept as one quiet line with when, and its references if it has any.",
  props: z.object({ what: words, when: words, refs: z.array(words) }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    "landed, watching",
    'landed = Record("Currency rounding audit landed on main", "10:42", ["#479"])',
    'watching = Record("Started watching", "19:00", [])',
  ),
});
