import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./need.signature";

export const Need = part({
  name: "Need",
  description:
    "One question that waits on the person, named by its ask, with a press that opens it. Its words are read live.",
  props: z.object({ ask: words }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly("stack", 'Need("ask-cap"), Need("ask-gone")'),
});
