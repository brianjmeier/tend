# TICKET-020: Review feedback spine (`tend_session_feedback`)

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** — (Rust-only; parallel to 021/022)
**Relates to:** 011, 018, 021, 022
**Created:** 2026-07-01

## Summary

One command that turns human review feedback — code-review line comments and
review-doc block comments/answers/checks — into (1) a durable, anchored ledger
file in the session workspace and (2) a one-line prompt delivered into the
session's RPC pipe. This is the shared spine both review surfaces send
through. Full spec: `docs/review-surfaces-plan.md` (Spec A).

## Context

- Persistence pattern to copy: `tend_review.rs` `persist_decision_record`
  (symlink-guarded `.pi/` dirs, remote via streamed stdin over the transport).
- Delivery pattern to copy: `tend_workspace.rs` `context_command_spec` +
  `ProcessRecoveryRunner` running one-shot `tend send <sessionId> <line>`
  (`tools/tend` → `tend-runtime.mjs` `sendMessage`).
- Authorization: `tend_authz::focused_session_request` exactly as review
  snapshot/decide use it.

## Acceptance criteria

- [ ] `tend_session_feedback` registered in `main.rs` dispatch +
      `tend_command_names` (kind `write-remote`) + native-only handler in
      `src/tend-command-contract.mjs` with a contract test.
- [ ] Ledger persisted to `.pi/review-feedback/<file>.json` under the
      **canonical** focused-session workspace, local and SSH, symlink-guarded,
      `safe_component` file naming.
- [ ] Payload validation: 1–200 items, per-item text ≤ 10 000 chars, total
      ≤ 256 KB, coded errors; anchors stored as opaque data (never
      dereferenced by Rust).
- [ ] Delivery via one-shot `tend send`; a dead session yields
      `delivered: false` + reason with the ledger still written (pin
      `sendMessage` dead-session semantics in a test).
- [ ] Cargo tests mirroring `tend_review.rs`: forged workspace/transport
      ignored, non-focused session rejected, oversized payload rejected.

## Notes

- The prompt line format and ledger record shape are pinned in the plan doc —
  keep them stable; the `review-doc` skill (022) documents them to agents.
