# UPK-365 — A station can declare which removed stations it succeeds, and restore their archived sessions

ID: UPK-365
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-492 (report 280). On #4319, "Answer and resume" failed twice: `The session "sess-f2479531-c77d" belongs to "prs" — a station restores only its own sessions … it is safe to retry.` The Fixers/Reviewers split moved only live sessions; sessions archived under `prs` stayed owned by it, and once `prs` was removed no station could ever restore them. `restoreSession` (`apps/daemon/src/sessions/session-host.ts`) required ownership, and the retry promise could never come true. Brian chose (2026-11-05) that a station may declare which removed stations it succeeds, and a successor may restore their archived sessions.

## What

- SDK: `StationConfig.succeeds?: readonly string[]`, admitted as well-formed station ids (never the station's own id) and documented in `packages/tend/README.md`. `STATION_FIELDS` lists the fields `defineStation` admits, so station code can feature-detect one.
- Daemon: `restoreSession` admits the acting station when the archived entry's station is gone and the acting station's config `succeeds` names it. The session lands in the acting station with `movedFrom`, without the old station's seat, parent or card, and with the lifecycle the gone station held passed to the successor (whose restore hook prepares it). The old station's grants on it are revoked. Like a move, the successor must be running on the session's machine and terminal (a conversation: its machine and program). A session-owned station's `succeeds` is ignored. Both conditions are re-checked inside the write. A station still on the board is never restorable by its successor. A caller that does not succeed the gone owner hears so plainly, without "safe to retry".
- Stations: Fixers and Reviewers (`prStationOf`) declare `succeeds: ["prs"]` when the running Tend hears the field. A restore refused for ownership reaches the PR page as is, without a retry; hook failures are still retried once and say it is safe to retry.
- ADR 2026-11-03 notes that both sides succeed `prs`.
- `tooling/release/local-channel.test.ts`: "no push ever forces" ran three real git release races in one 5 s test and timed out under load on main; it is one test per race now, with the same assertions.

## Comments

- Landed with the commit that adds this ticket. Install size: daemon and SDK changed.
