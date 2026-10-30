# UPK-310 — sessions.send and every session-id input take a unique id prefix, and a miss names the closest sessions

ID: UPK-310
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-429 (report 174). The Workers lead on dev-brian mailed `sess-b05600b5` (sage-yak) and `sess-9ec59e8b` (humble-heron). Both were refused with "No session called … Live peers: amber-bison, amber-eagle, …", the first eight callsigns in alphabetical order. A session reference resolved only by its exact full id or callsign: locally through `sessionIdOfReference` (`apps/daemon/src/state/callsign.ts`), on the router through `remoteSessionIdOf` (`apps/daemon/src/machines/remote-routing.ts`), and on both ends of home mail through `holds(reference)` (`apps/daemon/src/machines/home-mail.ts`). A miss listed peers by shared callsign words only, so an id had no near callsign and fell back to an alphabetical slice.

## What

- One resolver, `apps/daemon/src/state/session-reference.ts`, used by the local path (every verb whose input names a session goes through it), the router's agent mail and transcript reads, the remote machine's choice to keep or hand up mail, and the Mac's delivery of handed-up mail. It accepts an exact full id, an exact callsign, or an id prefix of `sess-` and at least eight hex characters that starts exactly one session.
- A reference naming two sessions (a prefix two ids share, or a callsign two machines share) is refused naming each by callsign and full id; it never picks one.
- A missed partial id names the sessions whose ids share its longest prefix, archived ones marked so. A missed callsign names only live callsigns that share a word with it; with none near, the refusal says so and points to `sessions.peers`. An unknown full-length id still reaches the verb, which answers as before.
- The Mac delivers a handed-up letter under the full id its reference named.
- Displayed ids: Tend shows one form already. A session id is `sess-` plus 13 characters (`sess-e9084c95-763b`), which is what the overview shows; nothing in Tend truncates it. The reporter's eight-hex form came from outside Tend's surfaces, and now resolves.

## Comments

- Landed in the commit carrying `Upkeep: R-429 · UPK-310`. Size: install (daemon code).
- Follow-up commits close a gap the prefix widened: a remote machine admits mail it hands up against the reference as written, because it cannot see the Mac's sessions, so a reviewed grant withholding `sessions.send` matched only an exact full id. A Mac callsign handed up had the same gap before this change. Now, when a remote machine hands up mail by a reference it cannot resolve that is not a full id, it refuses while the sender holds any reviewed grant on a session (one that withholds mail, or one that carries `sessions.send` and so sends each letter to review), asking for the full id (`remoteAgentMailAdmission` in `apps/daemon/src/transport/procedures.ts`). A full id is still matched exactly.
