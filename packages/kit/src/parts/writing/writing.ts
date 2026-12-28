import { z } from "zod/v4";

import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./writing.signature";

export const Writing = part({
  name: "Writing",
  description:
    'A title and texts the person writes in place while its garden is a draft, and reads once it has begun: Writing(title, asks, texts). asks is what the empty title asks for, and texts, at least one, are [["name", "what the empty text asks for", "the words"]]. Leave the title or a text\'s words "" for the person to write. Give it a card of its own with nothing else on it: only then can it be written. Its title stands on its garden\'s card wherever that is drawn.',
  props: z.object({
    title: z.string(),
    asks: words,
    texts: z.array(z.tuple([words, words, z.string()])).min(1),
  }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    'Writing("The clock is an hour off", "What is wrong, or missing?", [["Why", "Who runs into it, and when?", "Anyone who travels sees yesterday\'s times until they restart."], ["How to verify", "What would you look at?", ""]])',
  ),
});
