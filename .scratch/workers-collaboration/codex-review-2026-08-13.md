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

## Standing triage

Fix-now candidates awaiting Brian's go: merge 1–3 (kit-local) and SDK 1
(session-host reservation). Brian decisions: merge 4, merge 5, SDK 2.
Coordinate with the other session: merge 6. Polish queue: SDK 3, SDK 4.
