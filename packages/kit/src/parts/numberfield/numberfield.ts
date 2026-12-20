import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, sets, part, words } from "../../part";
import { SIGNED } from "./numberfield.signature";

const whole = z.number().int();

export const NumberField = part({
  name: "NumberField",
  description:
    "A whole number to set between a least and a most, with the unit it counts.",
  props: z.object({
    name: words,
    value: whole,
    least: whole,
    most: whole,
    unit: words,
    does: Do.ref,
  }),
  controls: { does: sets(namedBy("name"), "whole number") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [NumberField("Stop starting Tendies after this much a day", 40, 0, 1000, "dollars", @Do("Stop starting new Tendies once a day has spent the dollars the person set."))])',
    narrow: false,
  },
});
