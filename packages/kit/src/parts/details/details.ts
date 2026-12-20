import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./details.signature";

export const Details = part({
  name: "Details",
  description:
    "Draws nothing. It is kept so that a description which names it still draws. Open terminal is in the Head's cluster, and where the garden's Tendy stands heads its conversation, or shows in the foot when the conversation is not on screen.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Text("Above"), Details("About Moss"), Text("Below")])',
    narrow: true,
  },
});
