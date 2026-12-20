import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./regions.signature";

export const Regions = part({
  name: "Regions",
  description:
    "Every region of the garden in view that no other part of its description draws, each drawn live as its board draws it, including a region a change proposes to add, and every change proposed to its layout with the words of what it changes and a press to keep or drop each.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Regions()])', narrow: true },
});
