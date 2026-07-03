# Contexts Tickets

Gap backlog from the 2026-06-22 goal audit: the Pi-only Contexts app measured
against the original product vision (agent harness; contexts-as-code hosting
visible Pi sessions; monitors that run loops/workflows and inject world context;
move/chain agents between contexts; agents author contexts; terminal-first; SSH
with a local-first default; background sessions; a visual canvas as the key
differentiator).

**Audit verdict:** the harness mechanics and Rust/runtime backend are
implemented and tested (node 77 ✓, bun 12 ✓, ~89 runtime tests). The gaps are
concentrated in the visual canvas, live/GUI verification, and the durability +
operator-visibility of the monitor automation — plus a security/packaging
hardening backlog before daily use.

## Priority order

| # | Ticket | P | Theme |
|---|--------|---|-------|
| 001 | Spatial context canvas | P0 | Product / the differentiator |
| 002 | ~~Live board activity (what agents are doing)~~ **done 2026-07-01** | P0 | Product |
| 003 | Native GUI end-to-end verification | P0 | Verification |
| 004 | Real remote-devbox E2E with live evidence | P0 | Verification |
| 005 | Free local-model QC loop | P1 | Verification |
| 006 | ~~Monitor route durability (leases/attempts/recovery)~~ **done 2026-07-01** | P1 | Automation |
| 007 | ~~Scheduler restart recovery~~ **done 2026-07-01** | P1 | Automation |
| 008 | ~~Monitor operator controls in the app~~ **done 2026-07-01** | P1 | Automation |
| 009 | Agent context authoring + auto hot-reload | P1 | "Build itself" |
| 010 | Security: close renderer-trust gaps | P2 | Hardening |
| 011 | Review surface maturity | P2 | Hardening |
| 012 | Runtime recovery | P2 | Hardening |
| 013 | Packaging: signed bundle + migration + rollback | P2 | Hardening (unblocks 003) |
| 014 | CI proof on Linux Tauri deps | P2 | Hardening |
| 015 | UI polish (responsive + explicit states) | P2 | Hardening |
| 016 | Fresh-machine install proof + rollback | P2 | Hardening |
| 017 | ~~Terminal-first in-session view (strip the dashboard)~~ **done, verified 2026-07-01** | P1 | Product / terminal-first |
| 018 | Agent-authored declarative UI surfaces (copy agent-native, then tweak) | P1 | Build-itself |
| 019 | Browser-runtime parity (desktop ≡ browser) + browser test harness | P0 | Verification / platform |
| 020 | Review feedback spine (`tend_session_feedback`) | P1 | Product / review |
| 021 | Code review view (diff + line comments, Codex-style) | P1 | Product / review |
| 022 | Surface DSL v2 + agent-published review documents | P1 | Build-itself / review |

Tickets 020–022 implement the locked review-surfaces design; the plan of
record is `docs/review-surfaces-plan.md` (2026-07-01).

## Suggested verification chain

`013 → 005 → 003 → 004` turns "tested in units" into "proven as a product":
bundle it so it's drivable, give it a free local model, drive the native GUI,
then prove the remote path live.

## What is already done (do not re-open)

- Terminal-first (backend + UI): xterm vendored, custom chat message-input
  removed, real `portable-pty` `pi --session` attach with scrollback replay,
  and the in-session view is now "just Pi + exit" (ticket 017, verified
  2026-07-01).
- Monitor automation durability + operator visibility: route leases/attempt
  history/backoff/dead-letter/circuit breaker, scheduler restart + mid-run
  recovery, board controls + health, live session activity (tickets 002, 006,
  007, 008 — done 2026-07-01).
- SSH one-shot resilience: a dropped ControlMaster is torn down, re-probed, and
  retried once in Rust (`run_recovered`); the renderer surfaces
  Reconnecting/Offline with backed-off re-probes instead of freezing stale
  (2026-07-01, un-ticketed).
- Background sessions: detach is state-only; only explicit close stops the PTY.
- Move/chain agents between contexts: `moveContextSession` + route `targetContextId`.
- Shallow-clone isolation; SSH/local transport parity with a local-first default.
- Canonical-authority security for terminal/file/upload/review commands.
- Babysit-PRs and Reviewers contexts as code; approval-gated review posting.
