# UPK-273 — Upkeep's keeper messages any Worker on any machine and reads every machine's reports and logs through Tend, with no ssh

ID: UPK-273
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-385. Upkeep runs only on the Mac, and Workers on every machine report to it, but its keeper could not reach them through Tend. On 2026-10-29, diagnosing R-371 and the intake stall, the keeper used `ssh dev-brian` with journalctl, python and the devbox's `tend call` to read the devbox report list and Backlog's state, and to reach the spec Workers that filed reports. That bypasses Tend's grants and record.

- An agent's `sessions.transcript` read only a peer's: a session sharing a ref with it (`peers.transcript`), and never crossed machines.
- `reports.list` and `logs.groups` refused every session credential (`requireUser`), and the router's `acrossMachines` answered an agent only this machine's hosts.
- `sessions.send` already crossed machines by id or callsign under base mail reach (`forwardAgentMail`), stamped with the sender. A station that narrows mail to `"granted"` had no grant that named "every session", only one grant per session id.

## What

- **A grant on every session of the installation.** `INSTALLATION_SESSIONS_RESOURCE` (`"@sessions"`, `packages/tend/src/catalogue.ts`) is a grant resource any station may declare for a role through `sessionCapabilities`. It goes through the ordinary grant model: it is minted as a declared grant, shows in the session's grant list, and its calls are journalled under the grant.
  - `sessions.send` under granted mail: when no grant names the target itself, admission (`grantedMailResource` in `transport/procedures.ts`) admits the send under the `@sessions` grant. A reviewed grant that withholds send from a target still withholds it. The tool menu leaves `id` open instead of listing the named sessions.
  - `sessions.transcript`: a session holding the grant reads any session's transcript, by id or callsign, as the person does (`installationReadAdmission`). For a session on another machine, the Mac's router admits the read under the grant first, then asks the owning machine as a daemon call; no agent identity crosses (`forwardAgentTranscript` in `machines/remote-routing.ts`). Without the grant, a transcript read stays as before: peers only.
  - Both tools tell a holder that its grant reaches every session on every machine.
- **Readable listings.** `reports.list` and `logs.groups` are now in an agent's reach with a grant on them (`@tool`), like `updates.install`. A session the local daemon admits reads every machine's, merged as the person sees them. Credentials, policy, accounts, health and memory still answer an agent only for this machine. A forwarded caller is still refused.
- **Upkeep.** The keeper's declared capabilities add `sessions.send` + `sessions.transcript` on `@sessions`, and `reports.list` + `logs.groups` on `@tool`. Builders and other sessions get neither. The keeper brief says to reach Workers and read other machines through these calls, never ssh. It also says a Tend that predates the grants refuses them, so that is Brian's install.
- **Feature detection.** The station calls no new procedure; it only declares scopes. A daemon from before this change mints them as grants that never match: the keeper is refused as today, with the daemon's reason.

Tests: `transport/procedures.test.ts` (a session holding the declared grant mails another session by callsign under granted mail; the grant shows in its grant list and the menu leaves `id` open; a session without it is refused with "no current grant"; `reports.list` and `logs.groups` answer a granted session, are refused without the grant and refused to a forwarded caller), `transport/session-peers.test.ts` (a granted session reads a non-peer's transcript by id or callsign; an ungranted one stays closed), `machines/remote-routing.test.ts` (a granted agent reads a devbox session's transcript by callsign, admitted here and answered there without an agent identity; without the grant it stays local; an admitted agent's `reports.list` and `logs.groups` include the remote host; credentials, policy, accounts and health stay local), `stations/upkeep/tend.station.test.ts` (the keeper alone declares the reach and listings grants; its brief says never ssh).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- The keeper's mail to a devbox session already crossed with the keeper as sender under base mail (`remote-routing.test.ts`: "an agent's mail addressed by a remote session's callsign crosses to that session's machine"). The new grant matters where a station narrows mail to granted.
