# 18 — The daily driver and the cutover

Status: ready-for-agent
Blocked by: 16, 17
Plan: §13 (the daily driver), §12 (build id bump, upgrade handshake)

Version 0.1.0, the install ritual, and the one destructive act.

## What must be true

- Brian's copies of pr-babysitters / pr-reviewers / workers drive real
  work (archive holds their previous lives).
- Build id 0.1.0 in all three places (§12), bumped before install.
- Install ritual: quit → swap → open → health check; the handshake
  retires the installed 0.1.7 daemon through its salvaged paths.
- The cutover is a fresh start: delete `~/.config/tend/` whole;
  contexts written new from templates; state document begins empty;
  0.1.7's zellij universe wound down by hand, once.
- **Brian drives the cutover** — this ticket does not run without him.
