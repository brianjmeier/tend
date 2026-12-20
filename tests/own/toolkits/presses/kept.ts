import type { View } from "tend";

export const MERGE_CARD: View = {
  kind: "card",
  items: [
    { kind: "heading", text: "Pull request #42 is ready to merge", level: 3 },
    {
      kind: "prose",
      markdown: "Checks are green on every platform and the review is done.",
    },
    {
      kind: "press",
      label: "Merge #42",
      tool: "presses.merge",
      input: { pr: 42, method: "squash" },
      open: [],
      glyph: "play",
    },
  ],
};

export const HANDOFF = [
  "# Handing over #42",
  "",
  "The rename the review asked for landed in the second commit.",
  "",
  "The migration was tried on a copy of last week's data, and the row counts did not change.",
].join("\n");
