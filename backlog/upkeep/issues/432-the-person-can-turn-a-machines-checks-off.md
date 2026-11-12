# UPK-432 — The person can turn a machine's checks off, and every surface says so

ID: UPK-432
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-605 (report 315). When Safety's reviewers stalled on dev-brian (DeepSeek Flash timed out 00:13–00:19 UTC on 12 Nov), every Worker's local command was refused as "checker unavailable" and Brian had no way to turn Safety off. The call gate (`apps/daemon/src/permissions/call-gate.ts`) always asked the checker station. Brian asked for a yolo mode he flips himself; he rejected any automatic degraded mode ("the reviewer should just not be down").

## What

- A machine's daemon keeps `checksOff: { since }` in its own state document. Only `permissions.switch {stationId, checks: "on" | "off"}` writes it. That procedure takes a person in the app: a session credential (granted or forwarded) and a phone are refused, and it is not in the catalogue, so no agent tool, MCP or CLI credential, station handle or saved program reaches it. It refuses a station that is not this machine's checker. Turning checks off twice keeps the first time.
- While it is set, `judge` records each gated call as allowed `by: "off"` with the reason "<checker title> is off on this machine." and runs it without asking the checker. No deny-absolute rules apply while it is off: those rules live in the Safety station, which is not asked. Calls stay journaled. Turning checks on asks the checker about the very next call. A checker outage still answers `unavailable` and never sets it.
- The snapshot gives the checker station `checker: {offSince}` (null while it checks). The renderer shows a top-of-window banner per machine with checks off ("Safety is off on dev-brian since 12:25 AM: agents' calls there run without a check." plus Turn Safety back on), an "Off since …" row under the checker in the sidebar, a header state on the checker's page with the switch (Turn Safety off / Turn Safety back on), and the same switch in Settings → Agents. The switch call routes to the machine that holds the checker.
- No station code changes: Safety never reads `by`.

Tests: `call-gate.test.ts` (checks off), `session-host.test.ts` (the person's switch for this machine's checks), `procedures.test.ts` (only the person in the app turns checks off), `checks-off.test.tsx`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- Follow-up: the Mac daemon forwarded a phone's `permissions.switch` to the machine holding the checker without its device identity, where it read as the person. `INSTALLATION_DESKTOP_ONLY` now refuses a phone in `forwardStation` before anything is forwarded (`remote-routing.test.ts`).
