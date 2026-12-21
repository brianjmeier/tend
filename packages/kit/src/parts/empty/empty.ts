import { z } from "zod/v4";

import { part, wideOnly, words } from "../../part";
import { SIGNED } from "./empty.signature";

export const Empty = part({
  name: "Empty",
  description:
    "A place with nothing in it yet, said in a title and a sentence.",
  props: z.object({ title: words, says: words }),
  controls: {},
  signed: SIGNED,
  sample: wideOnly(
    "stack",
    'Empty("Nothing is growing here yet", "Say the word, or start a Tendy, and I begin.")',
  ),
});
