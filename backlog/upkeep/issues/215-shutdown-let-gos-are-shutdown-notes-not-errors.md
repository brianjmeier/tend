# UPK-215 — A shutdown's let-gos are noted as shutdown's, not filed as trouble

ID: UPK-215
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-321 (report 189). Each build switch shuts the Mac and devbox daemons down. Shutdown gives every call and loop pass 1 s, then lets it go and logs it, as designed, but the let-go lines were written at error with the same words a running daemon uses. `diagnostics/log-groups.ts` groups every error line, so the log watcher filed six reports on 2026-10-28 (R-234, R-307, R-318, R-319, R-320, R-313–315) and the keeper closed each by hand.

## What

- The daemon runtime owns the shutting-down fact, so every `DaemonScope` gains `letGo({ what, boundMs }, running)`: while the daemon runs it calls `running`, the site's own error line, unchanged; while it shuts down it writes one warning, `[tend] shutdown let go of the <what> after 1 s.`, through the runtime's `note` (default `caution`).
- The four let-go reporters go through it: the RPC call let-go in `transport/daemon-server.ts`, the loop pass in `stations/loop-host.ts`, the heard run in `stations/station-health-watch.ts` and home-mail collection in `machines/home-mail.ts`.
- `log-groups.ts` is unchanged: warnings are not grouped.

Tests: `stations/loop-host.test.ts` (a pass let go during shutdown is a shutdown note; one let go by an ordinary stop is still the error), `transport/daemon-server.test.ts` (a call let go by shutdown is a shutdown note), `diagnostics/log-groups.test.ts` (a shutdown's let-gos make no group; a let-go mid-run still does).

## Comments

- Landed in the commit carrying `R-321 · UPK-215`. Size: install.
