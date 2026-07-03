# Pi-Only Terrarium Branch

This branch is a fresh start for Terrarium as a local Tauri shell around Pi
contexts.

Pi is the only agent engine here. The branch is seeded from the `michiadas/pi`
setup so the existing Pi runtime, permissions, contexts, monitors, tool code, and
subagent behavior remain the source of truth.

## Scope

First milestone:

1. Show the context board from Pi context state.
2. Enter an existing context session and detach back to the board without
   stopping the Pi session.
3. Start a manual Working Context session.
4. Render context-specific session/card summaries from context config.
5. Preview workspace diffs for a selected session.

## Reuse Later

Pull selected pieces from Terrarium, not the old engine wholesale:

- Tauri shell and `@terrarium/ui` design system.
- SSH/devbox config and path handling.
- Shallow-clone workspace isolation.
- PTY attach/detach lifecycle.
- Safe workspace file upload/write primitives.
- Workspace browse/search and diff preview.
- ~~Local browser tunnel topology.~~ *(Removed 2026-06-24: the Browser Bridge /
  SSH-tunnel / local-browser-CDP feature was cut from the contexts package
  wholesale; kept here for history.)*
- Review UI primitives with stable diff-hash guarded decisions.

## Exclusions

Do not reintroduce the old Terrarium sidecar/t3code engine as an agent engine.
Do not carry habitat runtime packaging as the primary execution path. Do not
make Playwright or zellij the product model for browser control or file drop;
those scripts are prototypes for the underlying topology only.
