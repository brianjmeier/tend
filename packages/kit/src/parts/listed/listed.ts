import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./listed.signature";

export const Listed = part({
  name: "Listed",
  description:
    "The rows a toolkit publishes for one region of the garden in view, named by that region and read live: each row's reference, its title, its end, a word on it, and the press the toolkit offers on it.",
  props: z.object({ region: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Listed("databases")])',
    narrow: true,
  },
});
