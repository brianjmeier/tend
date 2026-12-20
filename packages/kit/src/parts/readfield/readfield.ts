import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./readfield.signature";

export const ReadField = part({
  name: "ReadField",
  description: "A setting to read and not change here, under its name.",
  props: z.object({ name: words, value: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [ReadField("Started from", "The lead template")])',
    narrow: false,
  },
});
