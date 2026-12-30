import { z } from "zod/v4";

import { given, longWordIn } from "../../given";
import { part, wideOnly, words } from "../../part";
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
    'A structured entity box inside a Diagram, a Migration or a Group, for ERDs, schemas, or module interfaces: id, title, 1 to 24 field rows [["name", "type", "PK"]], each with a fourth word "added", "removed" or "changed" where only that field differs, state ("" or words or ["words", "tone"]), and change ("same", "added", "removed" or "changed").',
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
  sample: wideOnly(
    "stack",
    "schema",
    'schema = Diagram("Garden model", "erd", [gardens, asks, Edge("gardens", "asks", "raises", "solid", "1..*", "same")])',
    'gardens = Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"], ["role", "text", ""]], "", "same")',
    'asks = Entity("asks", "asks", [["id", "uuid", "PK"], ["tendy_id", "uuid", "FK"], ["status", "enum", "", "added"]], ["indexed", "good"], "changed")',
  ),
});
