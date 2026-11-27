ID: RENDER-09
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The render layer: every screen is a description](../spec.md)

# Keys move between stops that parts register, with no DOM query

**Why**: The keyboard finds where to go by querying the page's markup (`frame/reach.ts`). Slice 9, independent of the others.

**What**: Parts register their stops; arrow keys, Tend's next need and the key hints read that register.

**How it is proved**: `frame/hints.test.tsx` and the keyboard page cases pass.

**Ref**: `apps/app/src/frame/reach.ts`.

## Comments
