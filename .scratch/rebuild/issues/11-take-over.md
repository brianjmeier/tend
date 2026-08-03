# 11 — Take-over

Status: ready-for-agent
Blocked by: 08
Plan: §7 (sessions.attach), §10 (AttachCommand, app PTY), §5 (how the
user holds it)

The user's hands on a session: the app's PTY attaches through the
session's own machine and terminal.

## What must be true

- `sessions.attach` procedure answers the `AttachCommand` ({argv,
  env?}) obtained from the session's recorded terminal.
- The app runs it in its own PTY (src-tauri attachment machinery,
  re-cut to the new wire); works through both shipped adapters.
- Session affordances in the default components — take-over, kill,
  move — wired to the verbs; a call without a token is the user.
- `uds.rs` arms for every new route.

## Manual smoke

Spawn, attach, type, detach, kill — both adapters.
