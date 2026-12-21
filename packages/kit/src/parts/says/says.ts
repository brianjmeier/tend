import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./says.signature";

export const Says = part({
  name: "Says",
  description:
    "One sentence a Tendy says about its own garden, in its own voice.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    'Says("Two gardens growing. One question waits on you.")',
  ),
});
