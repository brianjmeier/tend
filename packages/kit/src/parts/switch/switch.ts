import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, sets, part, words } from "../../part";
import { SIGNED } from "./switch.signature";

export const Switch = part({
  name: "Switch",
  description: "Something that is on or off, under its name.",
  props: z.object({ name: words, on: z.boolean(), does: Do.ref }),
  controls: { does: sets(namedBy("name"), "on or off") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Switch("Starts work by itself", true, @Do("Start work by yourself, or wait to be asked, as the person set.")), Switch("Tendy stands out of the bar", false, @Do("Stand out of the bar, or sit in it, as the person set."))])',
    narrow: false,
  },
});
