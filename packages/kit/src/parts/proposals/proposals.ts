import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./proposals.signature";

export const Proposals = part({
  name: "Proposals",
  description:
    "Each call in one region of the garden in view that waits for a machine's link, read live with its Drop.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Proposals("asks")])', narrow: true },
});
