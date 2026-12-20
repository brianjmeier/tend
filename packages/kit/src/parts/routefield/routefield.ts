import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { SIGNED } from "./routefield.signature";

export const RouteField = part({
  name: "RouteField",
  description:
    "What something runs on, under its name: the words of the route chosen, or nothing for none yet. Choose opens the route picker on the programs, accounts, models and Accounts maps the page reads live, and the words of the route taken are handed on, such as pi · gpt-6 · high, or an Accounts map's name.",
  props: z.object({ name: words, chosen: z.string(), does: Do.ref }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [RouteField("Runs on", "pi · gpt-6-luna · high", @Do("Run this Tendy on what the person chose from now on.")), RouteField("Reviewers run on", "", @Do("Run reviewers on what the person chose."))])',
    narrow: true,
  },
});
