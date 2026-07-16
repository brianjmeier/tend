# Tend UI design lock

Status: approved by Brian on 2026-07-14.

## Product shape

- The main surface is a spatial canvas of context regions, not a list, graph,
  workflow diagram, or progress dashboard.
- Each context owns one visible region containing its active sessions. Healthy
  state is quiet; status text sits beside the context title.
- Sessions open in independent, non-modal attachment windows over the canvas.
  They can be raised, moved, resized, maximized, minimized, and closed without
  stopping the underlying session.
- Session-window chrome uses maximize, minimize, and close icons. Closing only
  detaches the attachment surface; the session keeps running.
- Each active session has a direct archive control. Archive is a lifecycle
  action, not a visibility toggle: it removes the session from the active
  canvas, asks the program adapter to close while retaining resumable history,
  and closes the Zellij session. For Pi, this means close without delete.
  Moving a session is direct manipulation: drag the session onto another
  context.
- During production drag-to-transfer, a visible preview of the session card
  follows the cursor and the eligible destination context is highlighted.
- Create context is a plus control in the compact top bar. It starts a special
  Tend-aware agent session that interviews the user and creates the context;
  Tend does not present a conventional scaffold form. When that special
  attachment was deliberately closed, the same control becomes an explicit
  resume action. The top bar also contains a labelled local canvas search and
  the Settings icon.
- Archived sessions are deliberately outside the active canvas: an explicit
  top-bar control opens their inventory, and explicit restore returns a session
  through the normal authoritative canvas snapshot. It is not a client-side
  visibility toggle.
- Healthy daemon and session connections have no Connected label. A connection
  problem appears only while broken and includes an actionable retry.
- A context that cannot load says what failed, keeps known sessions visible,
  disables new-session creation, and offers Retry and Open source actions. The
  UI does not use the ambiguous word unavailable by itself.

## Visual language

- The compact Tend wordmark uses the leaf mark from the approved canvas
  reference. It is a quiet charcoal product identifier, not a connection or
  session-status indicator, and production must use a real icon asset matched
  to that reference.
- Warm paper background, thin charcoal ink lines, shallow imperfect radii,
  sparse cobalt interaction color, and restrained semantic status colors.
- Hand-drawn typography is reserved for interface hierarchy; session content
  uses monospace.
- State-driven paper-and-ink reveal motion may be refined during production,
  but it must never block interaction and must respect reduced motion.
- The app and focused-session title bars are compact. The session attachment
  surface uses an even inset and retains a practical full-window work area.
- Prototype controls use local Lucide source assets. Production may keep Lucide
  if the implementation review confirms the fit.

## Approved evidence

- Interactive prototype: `prototype/`
- Visual and interaction QA: `design-qa.md`
- Canonical review states: living canvas, multiple windows, focused session,
  retained stale canvas, actionable context-load errors, and dense canvas.

The prototype is product truth for layout and interaction intent, not a source
module to import into production. Production remains React view models over the
daemon client inside a minimal Tauri shell.

## Initial non-goals

- Tend does not manage worktrees in this implementation. One configured
  repository path remains the default and source repository, while trusted
  context code may prepare a new session with an isolated absolute working
  directory. Tend does not manage workspace inventory; session archive cleanup
  is durably checkpointed by the generic lifecycle.
- Generic context-owned setup remains policy code. A context-owned
  `onSessionCleanup` callback is durably checkpointed after program and Zellij
  close. Delivery is at-least-once when that checkpoint is uncertain, so a
  cleanup handler deduplicates the shared `archiveOperationId` before repeating
  a side effect.
