import { z } from "zod/v4";

import { Do } from "../../language";
import { part, shown, words } from "../../part";
import { SIGNED } from "./hold.signature";

export const Hold = part({
  name: "Hold",
  description:
    "Something a Safety reviewer is holding, named by the reviewer's Tendy: what it holds and why, with a press to let it go ahead and one to keep it held.",
  props: z.object({
    by: words,
    what: words,
    why: words,
    lift: Do.ref,
    keep: Do.ref,
  }),
  controls: { lift: shown("Let it go ahead"), keep: shown("Keep it held") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Hold("t-pale-rush", "Thistle\'s migration of the charges table", "It drops a column three services still read.", @Do("Let Thistle run the migration of the charges table now."), @Do("Keep the migration of the charges table held until the three services stop reading the column."))])',
    narrow: false,
  },
});
