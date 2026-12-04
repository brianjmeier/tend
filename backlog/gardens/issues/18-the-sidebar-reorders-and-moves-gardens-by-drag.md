ID: GDN-18
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: gardens
Spec: [Gardens](../README.md)

# The sidebar reorders gardens and moves one into any other by drag, at any depth

**Why**: Brian, 4 Dec: "the sidebar should allow reordering and drag and drop to move gardens around, no matter the nesting." Remember the rule: everything I can do agents can do.

**What**: A garden's row in the sidebar drags up or down to change its order among its siblings, and onto another garden's row to grow there, at any depth. Order is kept. An agent orders and moves with the same tools.

**How**: The move is `garden.move` (`toolkits/garden/index.ts:151`, GDN-01 slice 1), today the person's "Grows in" in a row's ⋯ menu (`region-kinds/regions.tsx:331-354`). Order has no owner yet: add it to the garden's record and one tool to set it. The drag lives in `parts/gardens/gardens.tsx`, beside the existing drag of a row into a pane. Reach, ruled 4 Dec (replaces FD-R539's narrowing): an agent moves any garden, as the person does. Brian: "yes but the Gardeners should agree and be notified. No need for my approval since this is not destructive. Both my action and the agent's should notify / handshake the Gardeners. The tool should be something like \"I want to grab this from you because of X organization reason\" so there's always context and traceability." So every move, by his drag or an agent's call, is a request with a required reason, sent to the Gardener the garden leaves and the one it joins; it lands when they agree, and both are told. The reason stays on the garden's history. What FD-R539 guarded against (a moved Tendy takes the settings and secrets of where it lands) is now the receiving Gardener's agreement, made knowingly.

**How it is proved**: In the WebKit bed, a row drags to a new place and into a nested garden; a reload keeps both.

## Comments
