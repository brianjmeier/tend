import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, sets, part, words } from "../../part";
import { SIGNED } from "./keyfield.signature";

export const KeyField = part({
  name: "KeyField",
  description:
    "The keys that do something. Change listens for the next keys pressed and hands them on.",
  props: z.object({ name: words, keys: words, does: Do.ref }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [KeyField("Step in", "Enter", @Do("Step into a garden with the keys the person set.")), KeyField("Jump", "⌘K", @Do("Open the jump box with the keys the person set."))])',
    narrow: false,
  },
});
