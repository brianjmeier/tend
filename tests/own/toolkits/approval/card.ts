import type { View } from "tend"

export const approvalCard = (what: string): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Waiting for your approval", level: 3 },
    { kind: "prose", markdown: what },
    { kind: "press", label: "Approve", tool: "approval.approve", input: { what }, open: [], glyph: "play" },
  ],
})
