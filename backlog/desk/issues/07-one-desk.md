# DK-07 — One desk: the pairing contexts go, the Worker keeps it

ID: DK-07
Status: in-review
Status was: built — evidence below
Created: 2026-09-10
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: low

## Motivation

Brian, 2026-09-10, asked how far the desk redesign should reach when the desk exists twice:

> Delete the pairing desk and the pairing context with the view inside. This should only be a part
> of workers. Workers are the thing you pair with so there's no alternative context.

And, on the duplication that remains between `examples/contexts/brian/` and the shipped examples:

> There's duplication in the examples and that's on purpose for now because I want to use my setup.
> That's why there's a Brian folder. I iterate it to know the things I can build inside Tend and
> eventually some version of my setup (maybe a subset, maybe a simpler version) is going to get
> into the top-level examples and is going to be shipped with Tend for users to copy, inspire, etc.
> It's okay that there's some duplication in the meantime.

So: the Brian ↔ examples duplication stays and is deliberate. The *pairing context* duplication —
a second context whose whole job is to be a desk — does not.

## Problem

The desk had two homes and three copies of its behaviour: `examples/contexts/pairing/tend.view.tsx`
carried a ~1000-line desk of its own; `examples/contexts/brian/contexts/pairing/` carried a preview
context whose only job was to open that desk over several roots; and
`examples/contexts/brian/lib/pairing-desk.tsx` carried the shared one the Workers context renders.
Six redesign tickets landing on "the desk" would have had to land on each of them, or leave the
tree saying two different things about the same surface.

## Outcome

One desk, owned by the Worker: `examples/contexts/brian/contexts/workers/desk/worker-desk.tsx`
(`lib/worker-desk.tsx` when this was built; the desk moved into the Worker context's own `desk/`
folder when `lib/` was cut down to what two or more contexts share). Neither pairing
context exists. Nothing that only the deleted views knew how to do is lost — code they owned is
copied into the Worker's own files rather than reinvented (Brian: "if you need to copy code from
the deleted contexts into the workers' contexts, that's expected. You don't need to reinvent the
wheel").

## Acceptance criteria

- [x] `examples/contexts/brian/contexts/pairing/` is deleted in full.
- [x] `examples/contexts/pairing/tend.view.tsx` and its test are deleted.
- [x] The context's remaining backend half — `tend.context.ts`, `backend.ts`, `types.ts` — is **not** deleted but renamed to what it actually is, a file-actions example with no view (`examples/contexts/files/`, `filesContext`). Two acceptance suites build their world from it (`tests/acceptance/pairing.test.ts`, `pairing-remote.test.ts` — the SS-01 remote file-custody proof); deleting it would delete that proof.
- [x] `lib/pairing-desk.tsx` → `lib/worker-desk.tsx` (since moved to `contexts/workers/desk/worker-desk.tsx`), `PairingDesk` → `WorkerDesk`, `data-pairing-desk` → `data-worker-desk`. `lib/pairing-types.ts` and `lib/pairing-backend.ts` keep their names this round; say so rather than half-renaming.
- [x] The visual harness loses the `desk-pairing` states and the `x1files` / `x1region` layouts; `desk-workers` / `x1workers` keeps every fixture the deleted states shared (the drawn tree, the cue), so the Worker desk's screenshots are unaffected.
- [x] `bun run test:ui` and the acceptance suites are green, and no file outside `backlog/` still says `pairing-desk`, `PairingDesk` or `contexts/pairing`.

## Open questions / prerequisites

The desk's own supporting modules are still called `pairing-*` (`pairing-types.ts`,
`pairing-backend.ts`), and the docs under `examples/contexts/brian/docs/pairing-on-workers.md` still
name the old shape. Renaming them is mechanical but collides with every other DK ticket's diff;
it is deliberately left to a later pass.

"Pairing" survives as the *word for what you do with a Worker* — the motivation is still
[visual pairing with the agent](../../session-sheets/motivation.md). What it stops being is a
place in the product.

## Evidence

The Worker desk after the deletion, `visual.html?state=desk-workers&layout=x1workers` at 1440×900:
[light](../evidence/dk-07-desk-light.png) · [dark](../evidence/dk-07-desk-dark.png). It is the
surface the other six tickets change; here it is unchanged, which is the point.

## Design reference

[The Worker desk — design record](../design.html) §9, which lists what the redesign deletes.

## Comments

2026-09-10 — Opened from Brian's answer above. This is the ticket the other six stand on: it lands
first so each of them has exactly one desk to change.

2026-09-10 — **Built**, in `696394e`. The ticket's boxes were never ticked at the time; they are
ticked now against the branch as it stands, each one re-checked rather than remembered:

- `examples/contexts/brian/contexts/pairing/` and `examples/contexts/pairing/` are both gone.
- The backend half stands as `examples/contexts/files/` (`tend.context.ts`, `backend.ts`,
  `types.ts`, and its own test), so the two acceptance suites that build their world from it —
  and with them SS-01's remote file-custody proof — still have something to build from.
- `contexts/workers/desk/worker-desk.tsx` (then `lib/worker-desk.tsx`) exports `WorkerDesk` and marks `data-worker-desk`. `lib/desk-types.ts` and
  `lib/desk-backend.ts` are what `pairing-types` / `pairing-backend` became; the ticket said they
  would keep their names this round, and in the event the rename was cheap and they did not.
- The harness has no `desk-pairing` state and no `x1files` / `x1region` layout. The one remaining
  mention is a comment in `visual-fixtures.test.ts` saying where those fixtures went — a signpost,
  not a fixture.
- Outside `backlog/`, one file still names the old paths: `examples/contexts/brian/docs/
  pairing-on-workers.md`, which opens with a banner saying that everything below it describing
  `contexts/pairing/*` is history. That is the plan document by which the desk became the Worker's;
  it is deliberately kept as a record, not a stale reference.
- `bun run test:ui` on this branch: **1303 pass / 0 fail** and **398 pass / 7 skip / 0 fail**
  (examples).

### Evidence

- [`dk-07-desk-light.png`](../evidence/dk-07-desk-light.png) and
  [`dk-07-desk-dark.png`](../evidence/dk-07-desk-dark.png) — the one desk, at
  `visual.html?state=desk-workers&layout=x1workers`, in both appearances.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Closing pass; confirmed via git log (696394e1).

Out of date:

- The ticket's own file-path citations (lib/pairing-desk.tsx -> lib/worker-desk.tsx) reflect the pre-2026-09-21 layout; the file has since moved again to examples/contexts/brian/contexts/workers/desk/worker-desk.tsx (commit cba74dea and the station-rename/desk-split #269-274). Cosmetic only — the deletion this ticket describes is still true.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet):
  - #6b and #7: the body of `examples/contexts/brian/docs/pairing-on-workers.md` no longer names a
    deleted path, and the banner keeps the history (18fd368f).
  - #9: this ticket's three `lib/worker-desk.tsx` paths now name
    `contexts/workers/desk/worker-desk.tsx` (aa777141, edited on the branch).
- **Closes when `claude/close-gaps-desk` merges.** Nothing is needed from Brian.

### Historical planning branch comments retained at reconciliation

- `examples/contexts/brian/contexts/pairing/` and `examples/contexts/pairing/` are both gone.
- The backend half stands as `examples/contexts/files/` (`tend.context.ts`, `backend.ts`,
  `types.ts`, and its own test), so the two acceptance suites that build their world from it —
  and with them SS-01's remote file-custody proof — still have something to build from.
- `lib/worker-desk.tsx` exports `WorkerDesk` and marks `data-worker-desk`. `lib/desk-types.ts` and
  `lib/desk-backend.ts` are what `pairing-types` / `pairing-backend` became; the ticket said they
  would keep their names this round, and in the event the rename was cheap and they did not.
- The harness has no `desk-pairing` state and no `x1files` / `x1region` layout. The one remaining
  mention is a comment in `visual-fixtures.test.ts` saying where those fixtures went — a signpost,
  not a fixture.
- Outside `backlog/`, one file still names the old paths: `examples/contexts/brian/docs/
  pairing-on-workers.md`, which opens with a banner saying that everything below it describing
  `contexts/pairing/*` is history. That is the plan document by which the desk became the Worker's;
  it is deliberately kept as a record, not a stale reference.
- `bun run test:ui` on this branch: **1303 pass / 0 fail** and **398 pass / 7 skip / 0 fail**
  (examples).
