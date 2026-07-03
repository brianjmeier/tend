# TICKET-004: Real remote-devbox E2E with live evidence

**Status:** backlog
**Label:** P0
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Prove the actual local-app + remote-Pi path with live evidence, not mocked
command contracts. Workstream 3 of the prod-readiness plan is entirely
unchecked.

## Context

- `scripts/smoke-remote-devbox.mjs` and `docs/remote-devbox-e2e.md` define the
  manual run and expected evidence; the live run has never been done.
- Default operator profile: `dev-brian`, `~/.pi/tend`.

## Acceptance criteria

- [ ] Board loads remote Pi context state over SSH.
- [ ] Working Context starts against a selected branch on the devbox.
- [ ] Enter / detach / reattach keeps the remote Pi session alive.
- [ ] Local file upload lands in the remote workspace and sends refs.
- [ ] Remote file list/preview and diff preview work.
- [ ] Each item has captured pass/fail evidence.

## Notes

- Operator-run (Brian) against the real devbox; agents should not perform live
  devbox QC. Run after 003 so local is proven first.
