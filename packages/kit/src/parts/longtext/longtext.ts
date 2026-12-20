import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { SIGNED } from "./longtext.signature";

export const LongText = part({
  name: "LongText",
  description:
    "Many lines of words to set, under its name, handed on whole with Save; Cancel puts back what it was. With json true, a text that is not JSON is refused on the page and nothing is handed on.",
  props: z.object({
    name: words,
    value: z.string(),
    json: z.boolean(),
    does: Do.ref,
  }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [LongText("Checkout recipe", "git worktree add ../shop-checkout\\ncd ../shop-checkout\\nbun install", false, @Do("Check the database out with the recipe the person wrote.")), LongText("Rules", "{\\"allow\\": [\\"git status\\"]}", true, @Do("Hold commands to the rules the person wrote."))])',
    narrow: true,
  },
});
