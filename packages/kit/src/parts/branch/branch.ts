import { z } from "zod/v4";

import { holdsAny, lines, part, words } from "../../part";
import { diagramStateProp, shortWordsWrong } from "../diagram/shared";
import { SIGNED } from "./branch.signature";

export const BRANCH_SUMMARY_WORDS = 20;

export const Branch = part({
  name: "Branch",
  description:
    'One branch inside Branches (an option to discuss or a version step): name, one-line summary (at most 20 words or ""), state ("" or words or ["words", "tone"]), and any child parts.',
  props: z
    .object({
      name: words,
      summary: z.string(),
      state: diagramStateProp("of this Branch"),
      children: holdsAny,
    })
    .superRefine((props, context) => {
      if (props.summary === "") return;
      shortWordsWrong(
        props.summary,
        BRANCH_SUMMARY_WORDS,
        "a Branch's summary",
      ).forEach((message) => context.addIssue({ code: "custom", message }));
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [Branches("Storage choice", "options", [wal, log])])',
      'wal = Branch("Option A · SQLite WAL", "Local, transactional, zero extra files.", ["recommended", "good"], [Text("Keeps reads lock-free.")])',
      'log = Branch("Option B · Append log", "Replayable from byte zero.", "trade-off", [Text("Needs compaction.")])',
    ),
    narrow: false,
  },
});
