# TICKET-013: Packaging — signed bundle + migration + rollback

**Status:** backlog
**Label:** P2
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Ship a real, drivable `.app` bundle with a boring install/update/rollback path.
Unblocks native GUI verification (ticket 003).

## Context

- `scripts/tend-app` runs/checks/builds via `cargo` directly (no global Tauri
  CLI assumption) — done. But `app:dev` produces a bare binary with no bundle id
  and a 115-byte stub icon, so the computer-use MCP cannot grant/capture it.
- Workstream 8: version/config migration, rollback, and the build/signing/update
  decision remain unchecked.

## Acceptance criteria

- [ ] Produce a real macOS `.app` bundle with a proper bundle id and icon.
- [ ] Version/config migrations are explicit.
- [ ] Rollback path restores prior Pi config links/files.
- [ ] Build artifact / signing / update decision is documented.

## Notes

- This is the prerequisite for ticket 003. Prioritize the bundle id + icon first;
  signing/auto-update can follow.
