import { z } from "zod/v4";

import { bothWidths, part } from "../../part";
import { SIGNED } from "./strips.signature";

export const Strips = part({
  name: "Strips",
  description:
    "Shows changes to the garden’s layout to lock or discard in the corner of a Head. Shows Listeners on or Listeners off at Home and wherever a garden differs from its parent. The repository is the chip at the end of the Head.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: bothWidths("stack", "Head([Strips()])"),
});
