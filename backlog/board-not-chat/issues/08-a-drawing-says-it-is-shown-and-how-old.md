ID: BNC-08
Status: ready-for-agent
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
