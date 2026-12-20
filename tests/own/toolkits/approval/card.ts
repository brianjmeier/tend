import type { View } from "tend";

export type Approval = {
  readonly what: string;
  readonly items: readonly string[];
};

const itemCard = (item: string, at: number, count: number): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: `${at + 1} of ${count}`, level: 4 },
    { kind: "prose", markdown: item },
  ],
});

export const approvalCard = (approval: Approval): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Waiting for your approval", level: 3 },
    { kind: "prose", markdown: approval.what },
    {
      kind: "list",
      items: approval.items.map((item, at) =>
        itemCard(item, at, approval.items.length),
      ),
    },
    {
      kind: "press",
      label: "Approve",
      tool: "approval.approve",
      input: { what: approval.what, items: [...approval.items] },
      open: [],
      glyph: "play",
    },
  ],
});
