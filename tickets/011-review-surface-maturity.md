# TICKET-011: Review surface maturity

**Status:** backlog
**Label:** P2
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Move the review surface from approve/reject records to a useful human-gated
review tool.

## Context

- Workstream 5. Done: file-by-file diff viewer, diff-hash-bound decisions,
  GitHub posting blocked until explicit approval, `contexts_session_review_decide`
  (approve/reject with stale-hash rejection + reject restores to HEAD).
- Missing: an annotation/comment composer, and checkpoint-aware reject/revert.

## Acceptance criteria

- [ ] In-app annotation/comment composer for local review drafts.
- [ ] Reject/revert is checkpoint-aware (restore to an approved baseline/
      checkpoint, not only `HEAD`).
- [ ] Review drafts remain local until explicit human approval to post.

## Notes

- `engine_checkpoints.rs` patterns from Terrarium are the reference for
  checkpoint-aware revert.
- 2026-07-01: the annotation/comment composer criterion is now owned by
  ticket 021 (code review view) per the locked plan in
  `docs/review-surfaces-plan.md`; this ticket keeps checkpoint-aware
  reject/revert.
