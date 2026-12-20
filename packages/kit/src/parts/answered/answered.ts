import { z } from "zod/v4";

import { part } from "../../part";
import { ASKS_REACH } from "../asks/asks";
import { SIGNED } from "./answered.signature";

export const Answered = part({
  name: "Answered",
  description:
    "The questions the person answered, read live, newest first: each is a line of its question, what the person answered and when, naming who asked when it is not the garden in view's own Tendy. A line opens in place to the question as it stood, each option with its consequence and the answer marked; nothing in it can be answered again. own reaches the garden in view's Tendy and its helpers; inside adds every garden further in. With nothing answered it draws nothing.",
  props: z.object({ reach: z.enum(ASKS_REACH) }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Answered("inside")])',
    narrow: false,
  },
});
