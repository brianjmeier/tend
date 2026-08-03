# 11 — Take-over

Status: resolved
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

## Answer

Take-over is whole, and the app knows nothing of the terminal behind
the string (§10):

- **Daemon**: `sessions.attach` answers the AttachCommand from the
  session's own recorded terminal (adapter resolved through the
  registry; malformed adapter answers refused speakably).
- **Renderer**: the attachment port asks the daemon first, then hands
  exactly that argv+env to the shell's PTY; the client port gained the
  user's session verbs (kill/revive/move + the amendment's
  archive/restore/rename procedures daemon-side); cards are back in
  0.1.7's shape — the body is the take-over button, icon affordances
  beside it (X = kill, revive swaps in on dead), refusals print under
  the card.
- **Shell** (subagent, verified): every zellij_* function deleted from
  attachment.rs; the PTY spawns exactly the given argv with the given
  env laid over the inherited one; empty argv refused before the
  reservation is taken; `daemon_arguments` is exactly
  `--socket-path` + `--contexts-directory` (registry plumbing gone);
  channel protocol and lifecycle untouched.
- **Smoke** (§13, scriptable half): real daemon + real tmux over the
  raw wire — spawn via a command, attach argv answered, kill, tmux
  empty. The attach-and-type half needs the app's PTY and lands with
  Brian's first run; the real-zellij pass waits for cutover (the
  installed 0.1.7's socket universe is out of bounds).
- Flagged by the shell agent: daemon.rs still pins the retired
  RegistryUnavailable health sentence via the wire-vocabulary ratchet —
  it leaves with the shell's health re-cut (noted in wire-vocabulary).

Gates: 334 bun / 0 fail · tsc clean · both builds · 61 cargo / 0 fail.
