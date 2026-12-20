import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./strips.signature";

export const Strips = part({
  name: "Strips",
  description:
    "The state of the garden in view and its presses, read live, made to sit in a Head's corner: changes to its layout to lock or discard, whether automations are on or off where that is set, at Home or where a garden differs from the one above, with a way to its settings. The repository it works in is the chip at the end of the Head.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Head([Strips()])])', narrow: true },
});
