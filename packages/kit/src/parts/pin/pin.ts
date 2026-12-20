import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { TONES } from "../badge/badge";
import {
  DIAGRAM_PIN_MARK_CHARS,
  DIAGRAM_PIN_WORDS,
  shortWordsWrong,
} from "../diagram/shared";
import { SIGNED } from "./pin.signature";

export const Pin = part({
  name: "Pin",
  description:
    'A semantic annotation anchored to a Node, Entity, TendyNode, Group (by its id) or Edge (written "from->to") inside a Diagram: target, short mark (as "1", "!" or "?"), concise note (at most 24 words), and tone.',
  props: z
    .object({
      target: words,
      mark: words,
      note: words,
      tone: z.enum(TONES),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...(props.mark.length > DIAGRAM_PIN_MARK_CHARS
          ? [
              `a Pin's mark holds at most ${DIAGRAM_PIN_MARK_CHARS} characters, and "${props.mark}" holds ${props.mark.length}`,
            ]
          : []),
        ...shortWordsWrong(props.note, DIAGRAM_PIN_WORDS, "a Pin's note"),
      ];
      reasons.forEach((message) =>
        context.addIssue({ code: "custom", message }),
      );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [flow])',
      'flow = Diagram("Retry point", "flow", [Node("queue", "Sync queue", ["50 ms batch"], ["bottleneck", "warn"], "changed"), Node("recv", "Receiver", [], "", "same"), Edge("queue", "recv", "sealed batch", "dashed", "", "added"), Pin("queue", "1", "Unbounded memory growth under burst today.", "warn"), Pin("queue->recv", "2", "Retry boundary with backoff.", "waits")])',
    ),
    narrow: false,
  },
});
