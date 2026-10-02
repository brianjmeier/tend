# Real Pi configuration verification

Run with Bun 1.3.5 or newer and an already installed Pi executable:

```sh
bun run tooling/verification/live-pi.ts --pi /usr/local/bin/pi
```

The companion command verifies the real tool registry before/after loading
Tend's extension, then moves the same Pi-backed fixture session between two
stations. Pass an already built Tend CLI matching the checkout and host:

```sh
bun run tooling/verification/live-pi-scope.ts --pi /usr/local/bin/pi --cli /absolute/path/to/tend
```

An unbuilt checkout can pass a two-line shell script that `exec`s
`bun apps/cli/src/cli-entry.ts "$@"` as the CLI. Each fixture station grants its
own action through `sessionCapabilities`; an agent sees only granted actions.

A third command proves skill registration (default, custom and disabled
guidance) survives a daemon restart and revive:

```sh
bun run tooling/verification/live-pi-guidance.ts --pi /usr/local/bin/pi
```

It compares plain Pi with unbound Tend, observes Alpha → Beta in Pi's actual
registry, and verifies the moved credential accepts Beta's action and refuses
Alpha's. A fixture terminal supplies session custody; real Pi is launched
separately with that fixture's temporary credential. It sends no provider prompt.
The optional observer extension reports only the tool registry and reads Pi's
session identity through RPC. Both child output streams are drained, bounded to
1 MiB, and omitted from the evidence summary. All configuration is disposable.

This opt-in command runs real Pi under Tend's conversation owner, changes its
thinking level, restarts the disposable daemon, and revives the same session.
It asserts the model and thinking level survive and the execution epoch advances.
The probe's `pi(...)` program is declared on its station, because a revive
derives the launch again from the station's program, and the model and
thinking level are read from the transcript's `program.settings`.
It prints a small JSON summary only after the daemon and child have drained.
The executable path is explicit; nothing is downloaded or installed.

The acceptance world supplies a private socket, state and stations. Pi receives
a fresh private configuration directory and working directory. Station files,
extensions, skills, themes, tools and prompt templates are disabled. No prompt is
sent, no credential files are copied, and no provider transcript is printed.
Child processes inherit provider environment variables if present, but neither
probe uses them for inference. Model selection is explicit in both commands.
The command needs permission to bind a local Unix socket and launch the installed
program. It is separate from `bun test` because Pi is an optional host dependency.

This proves program configuration and process recovery, not provider inference,
native profile coexistence, or the authored collaboration scenarios. The catalogue
and moved-credential baseline remains documented in
[the live Pi evidence record](../../backlog/research/2026-09-05-live-pi-baseline.md).
The probe explicitly selects `openai/gpt-5.5` metadata and medium → low thinking,
so Pi must include that model and support those levels. It does not infer which
provider happens to have credentials. No model request is made. Missing model
metadata or unsupported thinking is an incompatible setup, not proof of a Tend
regression. Pi 0.84.2 is the initial tested version; all three commands passed
against Pi 1.0.0 on 2026-10-02. An incompatible RPC contract
should fail the assertions rather than silently count as verified.
