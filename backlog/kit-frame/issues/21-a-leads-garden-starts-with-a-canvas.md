ID: FRAME-21
Status: in-review
Type: task
Created: 2026-11-28
Project: upkeep
Blocked by: Brian's word
Spec: [The app drawn from the kit](../spec.md)

# A lead's garden starts with a canvas its Tendy can fill

**Why**: On 0.1.10 (28 November) a Gardener asked to "draw something random on the board" needed nine turns and two presses from the person. A Builder's garden starts with a canvas region its Tendy fills with `board.page`; a lead's garden starts with none, and a Gardener holds neither `board.draw` nor `board.describe`. So it had to propose a canvas region with `board.add`, the person had to press Keep and then Lock layout, and only then did `board.page` land. With FRAME-17 the board is two thirds of a garden, and a lead's opens on "Nothing is drawn on this board yet." His ruling of 13 November: every agent role starts on canvas two thirds and conversation one third.

**What**: A lead's garden holds a canvas region from the start, as a Builder's does, so its Tendy draws a page with one call and no press.

**How it is proved**: A fresh Gardener on the smallest model the fixtures name, asked to draw, has a page on its board within two tries and no press.

**Ref**: `toolkits/board/index.ts` (`LEAD_TEMPLATE`, `GARDEN_TEMPLATE`), `packages/protocol/src/garden-starter-boards.ts`, `roles/gardener/index.ts`; shot `tmp/frame-shots/install-0110-*`.

## Comments

2026-11-28, night-board: a lead's board (`board.lead`) now starts with a canvas region at row 4, drawn in the board column by the lead template's `Regions()`; a Gardener fills it with one `board.page` and no press. A garden with no board of its own takes it live; one whose person locked a layout keeps the layout it locked, with no canvas. The Gardener gains no tool. With nothing drawn the board says only "This Tendy has no canvas yet.", as a Builder's does.
