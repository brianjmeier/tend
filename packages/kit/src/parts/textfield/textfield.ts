import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, sets, part, words } from "../../part";
import { SIGNED } from "./textfield.signature";

export const TextField = part({
  name: "TextField",
  description:
    "A line of words to set, under its name. What is typed is handed on when you leave the box or press Enter.",
  props: z.object({ name: words, value: z.string(), does: Do.ref }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [TextField("Name", "Billing rewrite", @Do("Call this garden by the name the person typed.")), TextField("Account name", "", @Do("Use the account name the person typed."))])',
    narrow: true,
  },
});
