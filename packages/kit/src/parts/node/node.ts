import { z } from "zod/v4";

import { given, longWordIn } from "../../given";
import { lines, part, words } from "../../part";
import {
  CHANGES,
  detailLinesOf,
  DIAGRAM_TITLE_WORDS,
  diagramStateProp,
  shortWordsWrong,
} from "../diagram/shared";
import { SIGNED } from "./node.signature";

export const Node = part({
  name: "Node",
  description:
    'A box inside a Diagram or Group: id, concise title, up to 4 short detail lines ([] for none), state ("" or words or ["words", "tone"]), and change ("same", "added", "removed" or "changed").',
  props: z
    .object({
      id: words,
      title: words,
      lines: given(detailLinesOf, '["polls fs", "emits events"]'),
      state: diagramStateProp("of this Node"),
      change: z.enum(CHANGES),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...longWordIn(props.id, "a Node's id has"),
        ...shortWordsWrong(props.title, DIAGRAM_TITLE_WORDS, "a Node's title"),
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
      'flow = Diagram("Sync worker", "flow", [watch, queue, Edge("watch", "queue", "events", "solid", "", "same")])',
      'watch = Node("watch", "File watcher", ["polls worktree", "emits paths"], ["live", "good"], "same")',
      'queue = Node("queue", "Sync queue", ["50 ms batch"], ["bottleneck", "warn"], "changed")',
    ),
    narrow: false,
  },
});
