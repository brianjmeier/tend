import { z } from "zod/v4";

import { longWordIn } from "../../given";
import { lines, part, words } from "../../part";
import { DIAGRAM_LINE_WORDS, shortWordsWrong } from "../diagram/shared";
import { SIGNED } from "./tendynode.signature";

export const TendyNode = part({
  name: "TendyNode",
  description:
    'A live Tendy card inside a Diagram or Group, named by its Tendy id, with an optional one-line standing note ("" for none).',
  props: z
    .object({
      id: words,
      line: z.string(),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...longWordIn(props.id, "a TendyNode's id has"),
        ...(props.line === ""
          ? []
          : shortWordsWrong(
              props.line,
              DIAGRAM_LINE_WORDS,
              "a TendyNode's line",
            )),
      ];
      reasons.forEach((message) =>
        context.addIssue({ code: "custom", message }),
      );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [work])',
      'work = Diagram("Active handoff", "flow", [TendyNode("t-fern", "Waiting on checks"), Node("merge", "Land PR #412", ["checks queued"], ["waits on you", "waits"], "same"), Edge("t-fern", "merge", "opens", "solid", "", "same")])',
    ),
    narrow: false,
  },
});
