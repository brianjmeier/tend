import { z } from "zod/v4";

import { lines, part, words } from "../../part";
import { SIGNED } from "./ask.signature";

export const ASK_MINUTES = { least: 10, most: 7 * 24 * 60 } as const;

const option = z.tuple([words, z.string(), z.enum(["lean", ""])]);

export const Ask = part({
  name: "Ask",
  description: `A question only the person can answer, drawn where its context is: Ask(key, question, options, holdsUp, assumption, minutes, about). It stands as its own statement, such as q1 = Ask(...). key names it among your open asks; options, at least one, are [["label", "what it leads to", "lean" or ""]], at most one leaning; holdsUp says in a few words what waiting on it holds up; assumption is "" when it blocks you, else the assumption you work on meanwhile; minutes, ${ASK_MINUTES.least} to ${ASK_MINUTES.most}, is how long the person has; about lists the statements of this board it concerns, or []. Tend raises it as your ask when the board is written, and the person answers it here or at the top of the board alike.`,
  props: z
    .object({
      key: words,
      question: words,
      options: z.array(option).min(1),
      holdsUp: words,
      assumption: z.string(),
      minutes: z.number().int().min(ASK_MINUTES.least).max(ASK_MINUTES.most),
      about: z.array(z.any()),
    })
    .superRefine((props, context) => {
      const leans = props.options.filter(
        ([, , lean]) => lean === "lean",
      ).length;
      if (leans > 1)
        context.addIssue({
          code: "custom",
          message: `${leans} options lean; at most one may`,
        });
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [plan, first])',
      'plan = Branches("Which dashboard first", "options", [ke, ops])',
      'ke = Branch("K&E report", "Built by its owner this cycle.", "recommended", [])',
      'ops = Branch("Ops overview", "Waits on two reader tickets.", "trade-off", [])',
      'first = Ask("first-dashboard", "Which dashboard is built first?", [["K&E report", "Built this cycle.", "lean"], ["Ops overview", "Waits on two tickets.", ""]], "the cycle plan", "", 1440, [ke, ops])',
    ),
    narrow: false,
  },
});
