import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, oneOf, part, words } from "../../part";
import { SIGNED } from "./picker.signature";

export const Picker = part({
  name: "Picker",
  description:
    "One of a list, picked from a menu. The value is the one picked, or nothing for none yet.",
  props: z.object({
    name: words,
    value: z.string(),
    options: z.array(words).min(1),
    does: Do.ref,
  }),
  controls: { does: oneOf(namedBy("name"), "options") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Picker("Role", "Builder", ["Builder", "Reviewer", "Reader", "Gardener"], @Do("Give this Tendy the role the person picked.")), Picker("Machine", "", ["This machine", "devbox", "old-mini"], @Do("Run this Tendy on the machine the person picked."))])',
    narrow: false,
  },
});
