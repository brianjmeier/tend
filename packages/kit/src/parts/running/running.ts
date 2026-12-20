import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./running.signature";

export const Running = part({
  name: "Running",
  description:
    "Each role the Tendies growing in this garden run as, with how many run as it now, read live.",
  props: z.object({ name: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Running("Always running")])',
    narrow: true,
  },
});
