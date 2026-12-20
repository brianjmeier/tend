import { z } from "zod/v4";

import { longWordIn } from "../../given";
import { lines, part, words } from "../../part";
import {
  CHANGES,
  DIAGRAM_CARDINALITY_CHARS,
  DIAGRAM_EDGE_WORDS,
  EDGE_STYLES,
  shortWordsWrong,
} from "../diagram/shared";
import { SIGNED } from "./edge.signature";

export const Edge = part({
  name: "Edge",
  description:
    'A directed connection inside a Diagram: from id, to id, concise label (at most 4 words or ""), style ("solid", "dashed", "thick" or "both"), cardinality (as "1..*" or ""), and change ("same", "added", "removed" or "changed").',
  props: z
    .object({
      from: words,
      to: words,
      label: z.string(),
      style: z.enum(EDGE_STYLES),
      cardinality: z.string(),
      change: z.enum(CHANGES),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...longWordIn(props.from, "an Edge's from id has"),
        ...longWordIn(props.to, "an Edge's to id has"),
        ...(props.label === ""
          ? []
          : shortWordsWrong(
              props.label,
              DIAGRAM_EDGE_WORDS,
              "an Edge's label",
            )),
        ...(props.cardinality.length > DIAGRAM_CARDINALITY_CHARS
          ? [
              `an Edge's cardinality holds at most ${DIAGRAM_CARDINALITY_CHARS} characters, and "${props.cardinality}" holds ${props.cardinality.length}`,
            ]
          : []),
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
      'flow = Diagram("Events", "flow", [Node("src", "Source", [], "", "same"), Node("dst", "Sink", [], "", "same"), Edge("src", "dst", "async push", "dashed", "", "added")])',
    ),
    narrow: false,
  },
});
