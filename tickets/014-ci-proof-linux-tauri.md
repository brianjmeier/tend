# TICKET-014: CI proof on Linux Tauri deps

**Status:** backlog
**Label:** P2
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Prove the CI gate actually runs green on a real runner, and add a committed
browser-smoke harness.

## Context

- Local gate `npm run check` (node + bun + cargo test + cargo check) is green.
- `.github/workflows/check.yml` (in `contexts/`) plus a root `contexts` CI job
  exist, but the first GitHub Actions run on Linux Tauri dependencies has never
  been proven green.
- Workstream 9: "Browser smoke has a committed mocked-Tauri harness" is
  unchecked (the QC server `scripts/qc-server.mjs` exists but is not a CI smoke).

## Acceptance criteria

- [ ] A green Actions run on the contexts job, proving the Linux Tauri dependency
      set installs and `npm run check` passes on CI.
- [ ] A committed mocked-Tauri browser-smoke step (or documented script) that
      catches renderer-execution regressions (e.g. the TDZ class of bug that
      `node --check` misses).

## Notes

- The monorepo is not a pnpm workspace; the contexts CI job is zero-install
  (node + bun + cargo). Keep it that way.
