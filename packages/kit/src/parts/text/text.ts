import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./text.signature";

export const Text = part({
  name: "Text",
  description: "A paragraph.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Text("A Tendy works in its garden and says what it needs.")])',
    narrow: false,
  },
});
