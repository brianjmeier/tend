import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./path.signature";

export const Path = part({
  name: "Path",
  description:
    "Where you are, read live: a step for each garden around the one in view, from Home in, each pressed to step there; at Home nothing is around, so it is not drawn.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Path("Garden path")])',
    narrow: true,
  },
});
