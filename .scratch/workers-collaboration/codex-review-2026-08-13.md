# Codex CLI review — 2026-08-13

`codex review --commit` (codex-cli 0.146.0, gpt-5.6-sol, high reasoning) over
the two landed commits. Every finding below was re-verified against the tree
by the Fable lead before recording; none are applied yet. Raw transcripts:
scratchpad `codex-review-{44f59213,00d44c2d}.log`.

## Commit `44f59213` (workers-collaboration contract) — 4 findings

1. **P1 CONFIRMED — lifecycle hook vs move race** (`src/session-host.ts`
   archive/kill path). Ordering is custody stop → owner hook (outside the
   writer lock) → commit; the commit re-checks the world and can refuse, but
   by then `dispatchRemoval` has already run the owner's remove hook. A user
   move that commits inside the hook window leaves a LIVE moved session whose
   managed workspace was just deleted. The fail-closed ordering protects the
   record, not the side effects. Fix direction: reserve the session id across
   stop→hook→commit (or make moves consult the same in-flight guard).
   **The headline finding — worth closing before daily driving.**
2. **P2 CONFIRMED, ALREADY KNOWN — pr-reviewers has no restore hook**
   (`examples/contexts/pr-reviewers/tend.context.ts`). Independent rediscovery
   of the open flag in the handoff: archived reviewer sessions delete their
   checkout on remove and nothing re-prepares it on restore, so revive fails.
   Brian's call (restore needs network re-prepare).
3. **P2 CONFIRMED (waste, not corruption) — restore hook runs before the
   destination is validated** (`src/session-host.ts` restore path). A missing
   destination context refuses at commit, but the owner has already
   reprovisioned an expensive checkout. Precheck before dispatch; keep the
   commit-time recheck.
4. **P2 CONFIRMED (minor) — mailbox drawer reads have no generation guard**
   (`ui/src/tend-ui.tsx` `SessionMail.read`; Codex cited wrong lines, real
   site is the read closure). Overlapping reads can settle out of order and
   a read settling after close advances `seenRevision` unseen. `max()` keeps
   the cursor monotonic, so it's a badge/staleness bug only — and the default
   card does not mount SessionMail today, so exposure is views-only.

## Merge `00d44c2d` (ui-reimagine kit) — 6 findings

1. **P1 CONFIRMED — duplicate card keys hide a session**
   (`ui/src/tend-ui.tsx` `useSessionIndex`). Last-wins index + unplaced
   filters every session whose key was drawn ⇒ one of two same-key sessions
   disappears entirely (no kill/move/archive reach). Violates the kit's own
   nothing-hidden law. Fix-now candidate.
2. **P2 CONFIRMED — `key={index}` on CardStack items remounts children on
   reorder**, wiping in-flight ActionButton/refusal/rename state; permits a
   duplicate dispatch. Fix-now candidate (child key first, index fallback).
3. **P2 CONFIRMED — plate fires aggregate only CI tone** in
   `PullRequestStack`; a collapsed stack can hide a critical agent slot with
   no fire on the plate. Fires-bubble law says strongest tone marks the
   plate. Fix-now candidate.
4. **P1 LAW/CODE CONFLICT (deliberate) — no mail on the default card.** The
   kit deliberately unmounted SessionMail (glance-only card); the amended law
   still promises "the default card's mail affordances". Brian rules: amend
   the law sentence or remount.
5. **P2 CONTRACT TENSION (deliberate) — PullRequestStack in `tend/ui` core**
   vs the AGENTS.md no-workflow-code rule. The three-layer design pinned the
   policy on the kit surface on purpose. Brian rules: bless the high-middle
   layer in AGENTS.md or move the policy to `@ui` source.
6. **P1 CONFIRMED, PROTECTED TERRITORY — symlinked context dirs split the
   shared-UI root** (`src/context-discovery.ts` uses the canonical directory;
   the view builder in `src/context-view.ts` probes beside the logical path).
   A symlinked context can build `@ui/…` against one root and hash/collect
   from another. context-discovery.ts is the other session's dirty file —
   hands off until coordinated.

## Outcomes (Brian's triage, applied same day)

All ten findings closed:

- **SDK 1** → `848b31d9`: an owned removal holds the session id across
  custody stop → hook → commit; move/revive/second-removal refuse while
  held, a queued move re-judges the hold inside its own commit.
- **SDK 2** → `80700ade` (examples) + brian-setup (uncommitted there —
  tree still untracked): all three reactive specialist contexts gained
  restore; brian-setup got `specialist-recipes.ts` (durable per-slot
  recipe before the clone, kept past reclamation) since a clone's
  metadata died with it. Personal suite 136/0.
- **SDK 3** → in `848b31d9`: `requireRestorableCanvas` judged before the
  restore hook and again at commit.
- **SDK 4, merge 1–3** → `ff8864ef`: generation-guarded mail reads,
  duplicate-key sessions fall to the tail, child-keyed stack items,
  plates fold both card slots.
- **merge 4** → `c38084a0`: Brian ruled AGAINST remounting — the law now
  publishes `SessionMail` instead of imposing it.
- **merge 5** → `54528eb9`: Brian ruled the policy OUT of the kit —
  PullRequestStack + PullRequest moved to `examples/ui/`, imported as
  `@ui/pull-request-stack`; ratchet sweeps the shared layer; his
  personal views never imported it. Rule of record: workflow policy is
  source we give the user with a template, never a `tend/ui` export.
- **merge 6** → `8cb9ef9c`: shared-ui root follows the logical context
  directory (the protected-file concern dissolved — its dirty state had
  been committed in `44f59213`).
