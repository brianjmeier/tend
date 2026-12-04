ID: SC-08
Status: wontfix
Status was: built, on branch
Type: bug
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# A monitor's commands meet the same permission gate as its Worker's own

**Why**: `api.run` in a monitor goes through the managed command runner, which has no permission judge. The herald found that `gh` as direct argv is refused ("Workers can ask PRs only for GitHub reads") while `sh -c "timeout 25 gh pr list …"` runs. So a monitor can run a command its Worker's own call would be refused. That breaks "saved code must not become a way around a denial", and every daemon-run option (A, B) inherits it.

**What**: Each `api.run` from a monitor is judged as the owning session's call, at the door the session's program uses, before it runs. A refusal fails the run with the reason, and the third refusal pauses the monitor, as errors do today. Judging a command on every 30-second tick costs checker calls, so cache a verdict by exact argv and cwd for the monitor's life.

**How**: The daemon already judges mapped calls per session and door (`judgeMappedCall`). Bind it into the runner's `run` next to `invokerFor`.

**Ruling**: SC-Q5 ruled 25 Oct: yes, judge every monitor command as the Worker's own call, verdicts cached by argv and cwd.

**Ref**: `examples/stations/brian/lib/managed-command.ts` (no judge); `examples/stations/brian/stations/workers/monitors/monitor-runner.ts:157-174`; `apps/daemon/src/sessions/session-host.ts:1263-1270`; dev-brian `herald-notes.md` "Runner gotcha"; `docs/worker-monitors.md` "Dynamic, never a reload" (today's ruling: daemon authority)

**Now**: Needs Brian's word (SC-Q5), because it changes a documented ruling.

**Toward Tendy**: Scarf monitors (SC-07) run unattended. They need this before anyone locks one.

## Comments

- 4 Dec: station app retired; in Gardens every call a listener makes is judged as its Tendy's own (`apps/daemon/src/isolate`).
