import { z } from "zod/v4";

import { Do } from "../../language";
import { holdsAny, lines, part, shown, words } from "../../part";
import { SIGNED } from "./sheet.signature";

export const Sheet = part({
  name: "Sheet",
  description:
    "An Overlay with one Card in the middle, named at its top, with a Close press. It is open while it is in the description; Close, Esc or pressing the dimmed page does closes.",
  props: z.object({ name: words, closes: Do.ref, children: holdsAny }),
  controls: { closes: shown("Close") },
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [decide])',
      'decide = Sheet("Opened in place, in Billing rewrite", @Do("Close the question about the ledger, and ask it again later."), [Title("Which ledger do invoices move to?"), Text("Hazel found two. The new one keeps totals in minor units."), choices])',
      'choices = Stack("row", [Press("The new ledger", "check", @Do("Move invoices to the new ledger.")), Press("Ask me later", "clock", @Do("Ask the person about the ledger again tomorrow."))])',
    ),
    narrow: true,
  },
});
