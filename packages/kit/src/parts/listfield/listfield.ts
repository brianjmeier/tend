import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, sets, part, words } from "../../part";
import { SIGNED } from "./listfield.signature";

export const ListField = part({
  name: "ListField",
  description:
    "Several picked from a list: the ones in it, each taken out by pressing it, and a menu of the rest to add.",
  props: z.object({
    name: words,
    values: z.array(words),
    offers: z.array(words),
    does: Do.ref,
  }),
  controls: { does: sets(namedBy("name"), "list") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [ListField("Programs Tendies may run on", ["Claude Code", "Pi"], ["Claude Code", "Pi", "OpenCode"], @Do("Let Tendies run only on the programs the person picked."))])',
    narrow: true,
  },
});
