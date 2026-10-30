# UPK-300 — A station declaration that grants none of its actions is asked again, so a session's actions come back within a minute, not twenty

ID: UPK-300
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-417 (report 167). The Backlog spec session crisp-beaver (`sess-fd338b1a-dc64`, THE-6534) lost every station action: `actions.backlog.*`, `actions.prs.*`, board and requests tools. So it could not file the completion report its brief asks for. The actions came back by themselves about 20 minutes later.

The program move was not the cause. `conversation-host-limit-actions.test.ts` moves a station session on its usage limit from pi·kimi to pi·tend-base and from claude-code to pi. The new program's first listing, and every listing after it, shows the same station actions as before.

On the devbox, the Mac synced a new Backlog version at 11:41:13Z. At 11:49:10Z the daemon logged `the session "sess-fd338b1a-dc64" in "backlog" lists none of its station's actions (153 declared); it was granted none of them`. So Backlog's `sessionCapabilities.forSession` answered no grants for a live, rostered session, and the declaration revoked the grants it had.

That empty answer then stayed. `procedures.ts` kept the "granted none" catalogue under its input key. Nothing asked the station again until an unrelated input changed, so the session went without actions until then. A declaration that throws was never kept: the tool feed already retries a failed read.

## What

- `apps/daemon/src/transport/procedures.ts`: a catalogue whose station declares actions but grants none of them is not kept. The next listing declares again.
- `apps/daemon/src/sessions/session-host.ts`:
  - A listing that grants none of its station's declared actions, or a declaration that fails (pending), asks the session to list again on a bounded backoff on the injected timers: 2 s, 4 s, 8 s, 16 s, 32 s, then 60 s, eight tries in all. After that, the session waits for its next change.
  - A listing that reaches the station's actions stops the retries.
  - A station whose capability generation changes (a reload) has every live session it holds asked to list again, with a fresh retry budget. The tool feed relists, so each declaration runs afresh.
- The warning line stays and now names itself:
  - `… lists none of its station's actions (N declared, station version V): its declaration answered none; Tend asks it again.`
  - `… lists none of its station's actions yet (station version V): its declaration is pending; Tend asks it again.` This replaces the old `could not be declared:` line; the error still follows it.
- Builds on R-415 (UPK-298). Its remembered declarations keep only `forSession` answers given at once. Backlog's declaration awaits the roster, so it runs on each retry.

Station side: no Backlog or worker-delegation change. The spec asked `capabilitiesFor` to answer "not ready" while the roster is still loading. But `createRosterFile` (`examples/stations/brian/lib/worker-roster.ts`, through `private-list.ts`) has no loading state. It reads the roster file on every call, and `writePrivateJson` replaces the file with one atomic rename. A read either sees the live entry or throws, and a throw is already "pending" to Tend. So there is no "still loading" case to answer differently. What made Backlog answer none at 11:49 is still unknown. It needs the devbox grant journal for that session around 11:41–12:11. Whatever the cause, this change brings the actions back within one retry once the station answers again.

Tests:
- `apps/daemon/src/sessions/station-action-declarations.test.ts`: a "none" declaration is not kept, is asked again, and the actions appear once the station grants them; a throwing declaration is warned of as pending, asked again, and recovers; a station that keeps granting none is asked on the bounded backoff and then left alone; a reload asks every held session to relist and runs each declaration again; a session listed before its station answered gets its actions within one retry. Each fails before the fix.
- `apps/daemon/src/conversations/conversation-host-limit-actions.test.ts`: both moves keep the station actions.
- Shared world: `apps/daemon/src/conversations/test-support/declared-actions-world.ts`.

Size: install.

## Comments

- Landed in the commit carrying `Upkeep: R-417 · UPK-300`. Size: install (daemon code only; no station code changes).
