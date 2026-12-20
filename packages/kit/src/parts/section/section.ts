import { z } from "zod/v4";

import { holdsAny, lines, part, words } from "../../part";
import { LAYOUTS } from "../stack/stack";
import { SIGNED } from "./section.signature";

export const Section = part({
  name: "Section",
  description: "A Stack with a name over it.",
  props: z.object({ name: words, as: z.enum(LAYOUTS), children: holdsAny }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [projects])',
      'projects = Section("Projects", "cards", [billing, kit])',
      'billing = Card([Title("Billing rewrite"), Text("Moving invoices to the new ledger.")])',
      'kit = Card([Title("The kit"), Text("Drawing parts from descriptions.")])',
    ),
    narrow: false,
  },
});
