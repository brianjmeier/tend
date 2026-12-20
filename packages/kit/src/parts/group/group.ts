import { z } from "zod/v4";

import { longWordIn } from "../../given";
import { holdsNamed, lines, part, words } from "../../part";
import {
  CHANGES,
  DIAGRAM_GROUP_WORDS,
  shortWordsWrong,
} from "../diagram/shared";
import { Entity } from "../entity/entity";
import { Node } from "../node/node";
import { TendyNode } from "../tendynode/tendynode";
import { SIGNED } from "./group.signature";

export const Group = part({
  name: "Group",
  description:
    'A semantic boundary inside a Diagram (module, package, service, layer, or PR): id, title (at most 5 words), change ("same", "added", "removed" or "changed"), and child Nodes, Entities, TendyNodes, or nested Groups (up to 3 deep).',
  props: z
    .object({
      id: words,
      title: words,
      change: z.enum(CHANGES),
      children: holdsNamed("Group", Node, Entity, TendyNode),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...longWordIn(props.id, "a Group's id has"),
        ...shortWordsWrong(props.title, DIAGRAM_GROUP_WORDS, "a Group's title"),
        ...(props.children.length === 0
          ? [
              "a Group holds at least one Node, Entity, TendyNode or nested Group",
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
      'root = Stack("stack", [arch])',
      'arch = Diagram("Modules", "map", [daemon, ui, Edge("store", "page", "snapshots", "solid", "", "same")])',
      'daemon = Group("daemon", "Daemon", "same", [Node("store", "State store", ["atomic commits"], "", "same")])',
      'ui = Group("ui", "App", "same", [Node("page", "OpenUI Surface", ["renders kit"], "", "same")])',
    ),
    narrow: false,
  },
});
