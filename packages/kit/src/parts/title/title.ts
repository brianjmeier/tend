import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./title.signature";

export const Title = part({
  name: "Title",
  description: "A name, large.",
  props: z.object({ words }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Title("Gardens")])', narrow: false },
});
