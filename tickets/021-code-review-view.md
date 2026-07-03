# TICKET-021: Code review view (diff + line comments, Codex-style)

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** 020 (send path); shares webview files with 022 — one owner at a time for `app/main.js` / `app/styles.css`
**Relates to:** 011, 017
**Created:** 2026-07-01

## Summary

A Review panel on the focused session: file-by-file unified diff of the
session workspace (working-tree and vs-base sources), line-anchored local
comments with an inline composer, "Send to agent" through
`tend_session_feedback`, and the existing hash-bound Approve/Reject. The
backend already exists (`tend_session_review_snapshot` / `_decide`) — this
ticket is the webview. Full spec: `docs/review-surfaces-plan.md` (Spec B, M1+M3).

## Context

- `src/review-diff-preview.mjs` `parseUnifiedDiff` already produces
  line records with old/new numbers — extract it to a browser-safe
  `app/diff-doc.js` (node code re-imports; same pattern as
  `src/view-schema.test.mjs` importing `../app/view-schema.js`).
- Session panel structure: `#session-panel` + HUD in `app/index.html`;
  terminal-first discipline from ticket 017 (panel toggles, xterm re-fit on
  return, mirror the `⌘ Shell` toggle).
- Decision UX: reject restores the worktree to HEAD → double-confirm;
  `STALE_REVIEW_DIFF` → "diff moved — refresh", never auto-retry.

## Acceptance criteria

- [ ] `app/diff-doc.js` owns the unified-diff parser; existing
      `src/review-diff-preview.test.mjs` stays green; new
      `src/diff-doc.test.mjs` covers parser + view-node building.
- [ ] Review toggle in the session HUD; file rail + toned unified diff for
      each snapshot source; explicit loading/error/empty/truncated states.
- [ ] Gutter click/drag opens the inline composer; drafts render as chips,
      are editable/deletable, and persist to `localStorage` keyed by
      session + `diffHash`.
- [ ] Send posts anchors `{file, side, lineStart, lineEnd, quote}` +
      `diffHash` via `tend_session_feedback`; sent items marked; stale-hash
      drafts flagged, not silently rebased.
- [ ] Approve/Reject wired to `tend_session_review_decide` with fresh-hash
      flow and reject confirmation.
- [ ] No new dependencies; textContent-only rendering; no syntax
      highlighting in v1.

## Notes

- This closes the "annotation/comment composer" half of ticket 011;
  checkpoint-aware revert stays in 011.
