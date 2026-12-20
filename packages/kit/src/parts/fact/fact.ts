import { z } from "zod/v4";

import { ASK_FACT } from "../../../../protocol/src/index";
import { lines, part, words } from "../../part";
import { SIGNED } from "./fact.signature";

const HANDLE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const askWrong = (props: {
  readonly params: string;
  readonly field: string;
}): readonly string[] => [
  ...(/^ask=[^&=]+$/.test(props.params)
    ? []
    : [
        `a Fact read from ${ASK_FACT} is given ask=<the ask's id>, not ${JSON.stringify(props.params)}`,
      ]),
  ...(props.field === "state"
    ? []
    : [
        `a Fact read from ${ASK_FACT} shows its state, not ${JSON.stringify(props.field)}`,
      ]),
];

export const Fact = part({
  name: "Fact",
  description: `A live fact on a note: Tend reads it from its source and keeps it current with no turn of yours, showing its age when a read fails. Its id, a handle Cited names; its label; the source, a source a toolkit publishes or ${ASK_FACT} for one of your asks; what the source is given, as name=value pairs joined by &; and the field shown, with dots for a field inside another.`,
  props: z
    .object({
      id: words,
      label: words,
      source: words,
      params: z.string(),
      field: words,
    })
    .superRefine((props, context) => {
      const reasons = [
        ...(HANDLE.test(props.id)
          ? []
          : [
              `a Fact's id is written in small letters and digits, its words joined by -, not ${JSON.stringify(props.id)}`,
            ]),
        ...(props.source === ASK_FACT ? askWrong(props) : []),
      ];
      reasons.forEach((message) =>
        context.addIssue({ code: "custom", message }),
      );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("cards", [release, decision])',
      'release = Fact("release", "Release", "shop.change", "change=41", "state")',
      `decision = Fact("decision", "Decision", "${ASK_FACT}", "ask=ask-7", "state")`,
    ),
    narrow: false,
  },
});
