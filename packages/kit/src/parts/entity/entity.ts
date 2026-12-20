import { z } from "zod/v4";

import { given, longWordIn } from "../../given";
import { lines, part, words } from "../../part";
import {
  CHANGES,
  DIAGRAM_TITLE_WORDS,
  diagramStateProp,
  entityFieldsOf,
  shortWordsWrong,
} from "../diagram/shared";
import { SIGNED } from "./entity.signature";

export const Entity = part({
  name: "Entity",
  description:
    'A structured entity box inside a Diagram or Group, for ERDs, schemas, or module interfaces: id, title, 1 to 10 field rows [["name", "type", "PK"]], state ("" or words or ["words", "tone"]), and change ("same", "added", "removed" or "changed").',
  props: z
    .object({
      id: words,
      title: words,
      fields: given(
        entityFieldsOf,
        '[["id", "uuid", "PK"], ["parent_id", "uuid", "FK"]]',
      ),
      state: diagramStateProp("of this Entity"),
      change: z.enum(CHANGES),
    })
    .superRefine((props, context) => {
      const reasons = [
        ...longWordIn(props.id, "an Entity's id has"),
        ...shortWordsWrong(
          props.title,
          DIAGRAM_TITLE_WORDS,
          "an Entity's title",
        ),
      ];
      reasons.forEach((message) =>
        context.addIssue({ code: "custom", message }),
      );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [schema])',
      'schema = Diagram("Garden model", "erd", [gardens, asks, Edge("gardens", "asks", "raises", "solid", "1..*", "same")])',
      'gardens = Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"], ["role", "text", ""]], "", "same")',
      'asks = Entity("asks", "asks", [["id", "uuid", "PK"], ["tendy_id", "uuid", "FK"], ["status", "enum", ""]], ["indexed", "good"], "changed")',
    ),
    narrow: false,
  },
});
