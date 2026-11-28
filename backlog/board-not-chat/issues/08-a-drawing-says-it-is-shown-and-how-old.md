ID: BNC-08
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: BOARD-2 (in flight)
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as STATUS-2

# A drawing says who drew it and how long ago, and tells its agent it is shown

**Why**: "A board that is stale is trusted and wrong." A drawn region does not say when it was drawn, and drawing it tells the agent nothing about the person seeing it, so the agent says it again in prose. The second was ruled in on 12 November.

**What**: a drawing and a page keep when they were made; a drawn region says who drew it, how long ago, and when its Tendy has ended. `board.draw` and `board.page` answer that the person sees the region and the agent should not describe it.

**How it is proved**: a region shows its maker, its age and an ended maker; the agent's answer carries the words; a drawing kept before reads with its time unknown. `apps/daemon/src/draws/index.test.ts`, `toolkits/board/index.test.ts`, `packages/view/src/fill.test.ts`, a test beside `apps/app/src/regions/regions.tsx`, and a demo.

**Ref**: `apps/daemon/src/draws/index.ts:168-170` (the answer is only "drawn"), `backlog/gardens/README.md:837-845` (the ruling).

## Comments

- 2026-11-28: built on brian/night-drawn. A drawing keeps the time it was drawn, by the daemon's clock (kept when drawn again the same; a page takes a new time when its body changes). The line by a drawn region reads "Drawn by Moss 12m ago.", "Drawn 2h ago. The Tendy that drew it has ended." or, for one kept before, "Drawn by Moss at a time Tend did not keep." `board.draw`, `board.page` and every `tend.draw`/`tend.page` answer with `shown`: "The person sees this region on the board now: do not describe what it shows in your reply." No demo: port 5299 was taken.
- 2026-11-28: after review, a drawing kept from before without a time takes the time of its next draw even when it is drawn the same, and `shown` now reads "This is drawn on the person's board: do not describe what it shows in your reply.", since nobody may have the board open or the region may be folded.
- 2026-11-28: night-words: a page on the canvas now shows the same "Drawn by … ago" line as a drawn region, and the page's clock ticks each second so the age matches a reload (b618c35ddd).
- 2026-11-28: night-words review fixes: the page's clock ticks once a minute again (1c4b719af9), so nothing redraws at rest; a drawing's age may lag a reload by up to a minute, which is accepted.
