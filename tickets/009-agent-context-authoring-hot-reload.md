# TICKET-009: Agent context authoring + auto hot-reload

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Close the "agents can create and edit contexts / the app builds itself" loop.
Agents can scaffold a new context and must manually sync; there is no automatic
hot-reload and the edit-existing path is unergonomic.

## Context

- `agent/extensions/tend.ts`: `scaffoldContextCode()` (~:1975) writes a new
  `agent/contexts/<id>.mjs`; `syncContextCode()` (~:1930) re-imports recipes with
  an mtime cache-bust and prunes orphans. There is no `fs.watch` auto-reload —
  reload is on-demand per `sync_code` call.
- Known prior gotcha: under bun, `import(url + "?mtime=...")` can cache by path
  and ignore the query string, so in-process CONTENT hot-reload may be a no-op
  even though the test passes. Must be confirmed under bun, not just node.
- The app UI for authoring was intentionally dropped (authoring is agent-driven
  "by talking to Pi"), so this is about the agent path, not new buttons.

## Acceptance criteria

- [ ] An agent can edit an existing context recipe's content and have it take
      effect (verified end-to-end), not only scaffold a new one.
- [ ] Recipe content edits hot-reload in a RUNNING Pi process — confirmed under
      bun (real cache-bust: unique temp path per load, or child process), with a
      test that fails on the pre-fix path.
- [ ] Optional `fs.watch`-driven debounced re-materialize that does not drop
      in-flight inbox events (prune-aware).
- [ ] DSL ergonomics: a `defineSource()` factory so contexts beyond GitHub (e.g.
      Linear) can be authored without hand-rolling source config.

## Notes

- The `define.mjs` DSL (defineContext/Inbox/Monitor/Route/Param/BoardSection) is a
  good base; the missing piece is source extensibility + reliable reload.
