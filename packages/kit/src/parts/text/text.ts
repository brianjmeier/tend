import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./text.signature";

export const Text = part({
  name: "Text",
  description: "A paragraph.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    'Text("A Tendy works in its garden and says what it needs.")',
  ),
});
