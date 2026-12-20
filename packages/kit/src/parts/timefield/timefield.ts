import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { SIGNED } from "./timefield.signature";

export const TimeField = part({
  name: "TimeField",
  description:
    "A time of day to set, as HH:MM, under its name, or nothing for none yet. The time chosen is handed on as HH:MM.",
  props: z.object({ name: words, value: z.string(), does: Do.ref }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [TimeField("Resets daily at", "07:30", @Do("Reset the budget every day at the time the person chose."))])',
    narrow: true,
  },
});
