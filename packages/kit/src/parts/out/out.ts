import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./out.signature";

export const Out = part({
  name: "Out",
  description:
    "A press, also Esc, that steps out of the garden in view to the garden around it; at Home there is nowhere out to go, so it is not drawn.",
  props: z.object({ word: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Out("Out")])', narrow: false },
});
