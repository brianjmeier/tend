import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { SIGNED } from "./momentfield.signature";

export const MomentField = part({
  name: "MomentField",
  description:
    "A date and time to set, under its name, shown in the named time zone. The moment is written as an ISO time with its offset, such as 2026-12-01T09:00:00.000Z, or nothing for none; the one chosen is handed on the same way, and emptying it hands on nothing.",
  props: z.object({ name: words, at: z.string(), zone: words, does: Do.ref }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [MomentField("Until", "2026-12-01T09:00:00.000Z", "Europe/Zurich", @Do("Keep the decision until the moment the person chose.")), MomentField("Starts at", "", "UTC", @Do("Start the run at the moment the person chose."))])',
    narrow: true,
  },
});
