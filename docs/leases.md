# Resource leases

Tend is a client of [Leasehold](https://leasehold.brianmeier.dev).
Leasehold manages browsers, databases, development servers and slots for heavy commands and automatic agent turns. Install
**Node.js 22.18 or newer** on Tend’s PATH. Tend ships a pinned copy of the
Node MCP server, so native Tendies need no extra configuration.

```text
Tendy → role and worktree checks ─────┐
External MCP client → session ticket ─┤
                                      ↓
                                 Tend daemon
                                      │ MCP over stdio
                                      ↓
                              One Leasehold worker
                              ├─ Chrome / Chromium
                              ├─ Supabase
                              ├─ Development servers
                              └─ Slots for heavy commands and automatic agent turns
```

## What the client does

The [Tend MCP client](../apps/daemon/src/leasehold/worker.ts) starts one
`mcp --supervised` child on demand. It uses the ordinary `lease`, `held`,
`using`, `keep` and `release` tools. The host supplies authorized holder
and workspace metadata on its private pipe. A client cannot set another
holder or supply a shell command through tool arguments. Clients use
`lease_wait` for a pending lease.

Tend’s [toolkit adapter](../packages/tend/src/leases/hosted.ts) checks
permissions and translates MCP results to existing tool outputs and
board rows. [Browsers](../toolkits/browsers/index.ts),
[databases](../toolkits/databases/index.ts) and
[servers](../toolkits/servers/index.ts) declare tool descriptions, connection
fields and the settings that are theirs alone, such as the command of a server.
The SDK has no pool for custom toolkits: `defineLeasePool` went with SDK 95.

Leasehold owns the queue, limits, port reservations, readiness checks, seed
commands, environment file edits, credential checks, idle stops, recovery
and cleanup. The same Node engine serves standalone MCP clients. The
supervised worker binds no second socket, never starts a background daemon
and exits when Tend closes its pipe.

Leasehold also owns the rules of a checkout's recipe, the
`databases.checkout` setting. The databases toolkit imports them from
`leasehold/checkout` and keeps no copy. A recipe can write several env files
and name other database roles:

```json
{
  "envFile": ".env",
  "env": { "DATABASE_URL": "{dbUrl}", "APP_DATABASE_URL": "{dbUrl:app_user}" },
  "otherEnvFiles": {
    "apps/web/.env.local": { "DATABASE_URL": "{dbUrl:app_user}" }
  },
  "seed": ["bun", "run", "db:seed"],
  "seedNeeds": "db",
  "seedRequires": "node_modules"
}
```

`{dbUrl:app_user}` logs in as `app_user`, a role the migrations or the seed
create. Its password belongs to that lease alone, so a URL left from an ended
lease cannot reach the next one on its port.

## Limits

[One table](../packages/tend/src/leases/kinds.ts) holds each kind Tend limits: the
most at once, how long one may sit unused, and the most cores and memory for each
one. The [Resources toolkit](../toolkits/resources/index.ts) declares them as
settings, `resources.<kind>.<limit>`. They belong to a machine: each has its own,
under Resources in Settings, and no garden holds one. A linked machine whose Tend is
older lists none, and Settings says to update it. A database has no limit on its
cores and memory while those are 0. The concurrency limit applies at the next request. Asking again for a lease
updates its CPU and memory limits for its next start. For a database these
apply to the Postgres container after Supabase starts, not to migrations during
startup or to the other containers. Reducing a limit does not interrupt a
running resource. The idle time stays with the lease.

They used to be settings of a garden, such as `databases.maxRunning`. A proposal or a
personal toolkit that still uses [such a name](../apps/daemon/src/settings/old-calls.ts)
gets a message naming its replacement. A machine
takes over what Home had chosen [at its first start](../apps/daemon/src/settings/carried-limits.ts)
with this build. Home keeps the old values and lists them to the other machines,
for a build from before and for a linked machine that updates later. A value changed
there on an earlier build is taken over at the next start. A machine linked later
starts with the defaults. Home is told once which gardens held limits of their own,
which no longer count.

## When a machine is full

With `resources.queue` on, a new automatic turn, heavy command, database,
browser or server waits when the load reaches 1.5 per core or, on Linux,
available memory falls below 1 GiB. [Tend sends the thresholds](../apps/daemon/src/leasehold/full.ts)
on every call, or `null` when the queue is off. Leasehold keeps them across
worker restarts. To avoid starting a whole batch before the load average
catches up, it counts a new start as two units of load and 512 MiB, reducing
that estimate to zero over the first minute. A turn's own estimate does not
block the work that turn requests.

Leasehold considers requests in order across kinds. A request that cannot
start because its own kind has no slots does not hold up other kinds. When
only machine pressure prevents a start, the request becomes eligible after
five minutes. Under continuing pressure, eligible requests start one at a
time, at least ten seconds apart. Waiting for a slot of the right kind can
take longer. The queue never interrupts running work to free a slot.

## Agents

`resources.agents.maxRunning` limits automatic turns, not the number of
open conversations. The default is eight when the queue is on. Person-sent
messages bypass that line, as does the notification to use an already
reserved command slot. Stop cancels a pending turn. Leasehold does not
start an extra program to represent a turn. A worker restart keeps turns of
the same daemon; a new daemon recovers waiting mail from its conversations.
If Leasehold is unavailable, turns proceed rather than waiting indefinitely.

`resources.agents.idleLimit` replaces `models.release`. It controls the normal
idle timer, which is off by default. With the queue on, Tend also checks for
low memory once programs have rested for five minutes, then once a minute.
It may close a rested program even without an idle timer. Work, including
background commands and compaction, is not interrupted. Its conversation
remains and the program can start again.

## On a board

Resources lists every lease on every machine in reach, grouped by machine
and then by kind, under that machine's load, memory and disk. The page asks
each machine for its own (`resources.read`) and sends Release and Keep back
to the machine that holds the lease (`resources.press`), so it works
wherever Home runs. The board of a garden below Home shows only what its
Tendies hold.

A toolkit's leases appear there when its published list says
`lists: "leases"`. `resourcePools.clientPool` says it for you.

On its first start with Resources, Tend turns each kept board's Databases,
Browsers and Servers lists into one Resources in the place of the first.
The boards it changed are kept as they were under `upgrades/lease-lists` in
Tend's state, each by its board's key.

A Tendy's export of its board lists the leases on the machine that hosts it,
and names the machines it leaves out.

## When a lease is in use

Every minute [Tend tells Leasehold](../apps/daemon/src/leasehold/at-work.ts)
which ready leases are in use: those whose Tendy is at work. It goes by
[the record of what a Tendy rests on](../apps/daemon/src/tendies/rests.ts). A Tendy
is at work in its own turn and while background work it started, such as a test
run, goes on. A garden's automations and Safety have no say in this, since of a ready lease
the word runs nothing.

A Tendy that waits is not at work, whether it waits on an answer, an approval,
its limit or another Tendy. Leasehold asks for its lease after the idle limit and
takes it back ten minutes later: a browser or server ends, a database stops with
its data kept and comes back when the Tendy asks again.

The address of a browser or server that ended can be given to another Tendy. Its
holder reads that it ended at the start of its next turn, unless it gave the lease back
itself. This is a note and wakes nobody. With automations off nothing is sent.

One wait counts as use of a browser or server: a question to the person that is still
open. They may be looking at that page, and once it ends nothing brings it back. It
runs until the question is closed, however long that takes.

That also holds for a Tendy that waits on one it started. Each Tendy leases its
own database, so the one that works holds the lease that counts. If it does use
the other's, Leasehold sees its statements and open transactions there when the
limit is reached, and leaves the database running.

A stopped database is kept until its Tendy ends or gives it back. Resources says
how long ago it stopped and what its data takes, and **Start again** brings it
back. Leasehold forgets a Tendy, and deletes its stopped databases, once Tend has not
named it for 30 days of running. Tend names each living Tendy that holds a lease
every minute.

A database that comes back is as it was. If its project or its recipe changed since,
the answers that hand it out (`lease`, `held` and `run`) say so. Asking for other needs is refused while one is held, since
it would delete that one's data.

## Heavy commands

Builds, test runs and type checks fill a machine when many Tendies run them at
once. With `resources.queue` turned on, so many of them run at a time on the
machine as `resources.commands.maxRunning` says, and the rest wait in line. It is
off until someone turns it on, and a command then costs one look at that setting.

Both are [settings of the machine](#limits), so the switch can be on for one machine
alone and not for one garden. It also holds back what would start
[while the machine is full](#when-a-machine-is-full). No role carries this and no Tendy asks for it:
[the queue](../apps/daemon/src/commands/turns.ts) looks at each command after
Safety allowed it, also where Safety is off.

A command on [the list](../toolkits/resources/heavy.ts) is held for up to 40
seconds. When it gets no slot in that time it does not run, and its Tendy reads why
and its place in line, waits, and is written to once it is its turn. It then has
three minutes to run the command. One Tendy runs one heavy command at a time,
also when slots are free.

What a Tendy's program starts right after its command was allowed is that
command. The slot is given back when all of it is gone, when the Tendy ends, when
it used less than half a core for two minutes, as a watcher does, and after half
an hour at the latest. Docker and Gradle do their work elsewhere, so they have
fifteen quiet minutes. A command that is on
no list takes the room of one while it keeps more than one and a half cores
busy, and no longer. Such a command never takes the last slot, and nothing that already
runs is stopped or slowed down.

The queue sees what a Tendy's program runs beneath it. It does not see a command
that detached from that program, the work of a container, or the commands Tend
runs for a toolkit. Without Node.js, without `ps`, or when Leasehold does not
answer, no command is held.

## State and upgrades

The worker keeps private state under `leasehold/` in the Tend data folder.
Its `state.json` includes connection details. Restrict it to the account
running Tend. A worker restart reopens the state and verifies resources.
Guest sessions expire on a Tend restart. Reconnect the client to get a
new ticket.

Before switching from an earlier build with live Tend-managed resources,
back up any data you need and release those resources on that build. A
nonempty `pools.sqlite` from the earlier preview is left untouched and
blocks startup to prevent two owners from managing the same stack.

## Connect another MCP client

With Tend running, configure the client to run `leasehold mcp --tend`. Use
the [client configurations](https://github.com/brianjmeier/leasehold/tree/3560c4fcf89da464db4bec98ae106241f0f78793/adapters/tend)
or point your client at `node_modules/.bin/leasehold` in this checkout.
The bridge requires Node 22.18 or later. It exits if it cannot reach Tend.

For local builds set `LEASEHOLD_TEND_SOCKET` to the absolute path of
`daemon.sock` under Tend's data directory. Run the bridge from the project
root or set `LEASEHOLD_WORKSPACE` to the directory containing
`supabase/config.toml`. A new Supabase stack needs Docker and the Supabase
CLI on the machine running Tend.

| MCP request                                           | Tend pool | Connection details             |
| ----------------------------------------------------- | --------- | ------------------------------ |
| `lease` with `{"pool":"chrome","variant":"headless"}` | Browsers  | CDP URL and WebSocket endpoint |
| `lease` with `{"pool":"supabase","variant":"db"}`     | Databases | Dedicated PostgreSQL URL       |
| `lease` with `{"pool":"supabase","variant":"auth"}`   | Databases | PostgreSQL, Auth and REST      |
| `lease` with `{"pool":"supabase","variant":"full"}`   | Databases | The auth stack plus Realtime   |
| `lease` with `{"pool":"server","variant":"dev"}`      | Servers   | Local HTTP URL                 |

A native server uses `servers.command` in its authorized worktree. Safety
reviews a value someone chose for it, for `browsers.cli`, for `databases.cli` and
for the seed in `databases.checkout` once, before the first lease that runs it. A
refusal starts nothing and leaves a lease already held as it is.

A lease runs again on the command it was started with, whatever its setting says
by then: a stopped one when it is used or asked for again, and the Supabase program at each look at
a ready database. Before either, Tend reads that command from Leasehold’s record
and runs it only if Safety allowed it. Otherwise it says which setting it came
from and to give the lease back. Giving a database back, and Leasehold’s own stop
at the idle limit, still run its Supabase program once.

An independent client needs a command in its Leasehold configuration. A
guest never inherits a garden’s shell command or checkout recipe.

### Ownership and cleanup

The same running limits, queue and port reservations apply to all clients.
Clients use MCP at `/v1/mcp` on [the daemon’s Unix socket](../apps/daemon/src/leasehold/index.ts).
No Leasehold daemon runs in this mode.

- An independent client uses the private `credentials/leasehold` file to open a
  session. Its ticket is scoped to its own resources. The session uses the
  machine's limits with its own workspace. Executables and
  server commands come from Leasehold's configuration. The session never runs
  a garden's checkout command or edits a Tendy's env file. Closing the connection requests cleanup.
  If the bridge crashes, its session expires after 45 seconds without a heartbeat.
  After a daemon restart, reconnect the client. Tend reclaims abandoned guest leases.
- A client launched with its Tendy's credential uses the existing toolkit calls,
  permissions, automation setting and worktree. It can reuse that Tendy's browser
  and database. Closing the client leaves the Tendy's leases in place. A release
  affects the owner too. Never put a Tendy credential in project configuration.

**Releasing a database removes its data.** Keep the generated credentials
private. Independent holders use different profiles and logins even if they
work in the same directory.

### Run the real integration check

Run `bun tooling/verify-leasehold.ts` from the checkout with Chrome or Chromium,
Docker, Supabase, Git, Node and `psql` available. It creates an isolated Tend home
and a disposable local project, caps Chrome and Supabase at one, and verifies connection
reuse, queue handoff, private login isolation, checkout environment cleanup,
a single seed run, SQL, Auth, REST, a real HTTP server and worker exit with Tend. Supabase may download images.

## Updating the dependency

Pin the full Leasehold commit in `package.json` and refresh `bun.lock` with
`bun install`. The runtime file list in
[the app packer](../apps/pack/src/index.ts) must name every file the worker
imports: [its check](../apps/pack/src/lease-worker.test.ts) follows the imports
and says which one is missing.
The toolkit SDK excludes the worker.
Check both the toolkit behavior and the copy installed outside the checkout.

```sh
bun run check types
bun test ./packages/tend ./toolkits/browsers ./toolkits/databases ./apps/pack
bun test ./apps/daemon/src/leasehold ./apps/daemon/src/serve/leasehold.test.ts
bun test ./tests/tracer/your-folder-sdk.test.ts
```
