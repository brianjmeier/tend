# TICKET-016: Fresh-machine install proof + rollback

**Status:** backlog
**Label:** P2
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Prove another machine can bootstrap the Pi setup and app, and add backup/rollback
for blocked install paths.

## Context

- Workstream 2. Done: `scripts/setup-machine.sh --prerun` validates commands,
  the package manifest, and link targets before mutating; correct symlinks are
  reported `Link OK` and left untouched; dry-run explains actions.
- Open: a real clean-machine run with evidence, and backup/rollback when a link
  target is a blocked non-symlink.

## Acceptance criteria

- [ ] A documented fresh-profile or clean-machine run with captured evidence.
- [ ] Idempotent reruns proven not to damage existing config.
- [ ] Backup + rollback for blocked non-symlink targets.

## Notes

- Ties into ticket 013 (packaging rollback) — share the rollback primitive.
