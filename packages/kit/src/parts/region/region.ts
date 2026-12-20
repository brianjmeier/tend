import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./region.signature";

export const Region = part({
  name: "Region",
  description:
    "Any one region of the garden in view, named by its id and drawn live as its board draws it, with the changes proposed to it and a press to keep or drop each.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Region("asks")])', narrow: true },
});
