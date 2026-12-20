import { z } from "zod/v4";

import { part } from "../../part";
import { SIGNED } from "./theme.signature";

export const Theme = part({
  name: "Theme",
  description:
    "A press that turns the window dark when it is light, and light when it is dark.",
  props: z.object({}),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("row", [Theme()])', narrow: false },
});
