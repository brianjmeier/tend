# Worker monitors

A monitor is a small check a Worker writes to watch something outside its
conversation — a PR's checks, a review, a deploy, a job, a database row, a
URL — that Tend runs for it every loop tick while the Worker may be resting.
When what the monitor says changes, the Worker gets mail, and mail wakes a
resting Worker. The alternative was a Worker polling in its own conversation
or sleeping: a turn held open for an hour, burning a lane on `gh pr checks`.

## Dynamic, never a reload

A monitor is durable per-Worker state compiled at add time and executed by
the Workers loop; nothing is written into the station's source and nothing
is reloaded. Sessions survive a reload, but a reload re-activates the whole
Workers station — its loop, its pairing backends, its standing projection —
and the pending-version path is the user's, not an agent's: an agent cannot
trigger one and must not need to. A broken monitor must only pause itself,
never the station. So the loop is the executor, the store is the source of
truth, and the compile cache is a per-activation convenience that a reload
simply rebuilds.

The code runs with the daemon's authority, as the Worker's own shell already
does (Pi runs whatever the Worker types): a monitor adds no reach the Worker
lacked, only a clock. It runs through `new Function` on transpiled source on
purpose; the boundaries are the timeout, the output bounds, and the managed
command runner.

## The contract

The `source` is the body of `async function check(api)`, in TypeScript. It
returns `{ status: "ok" | "alert", summary: string, data?: unknown }`. `api`:

- `run(argv, { cwd?, timeoutMs? })` → `{ exitCode, stdout, stderr }` through
  `createManagedCommandRunner` (so `gh` takes the serialized GitHub boundary);
  the default cwd is the Worker's isolated clone or shared checkout, none for
  a foreign one; a command's timeout is capped to the monitor's.
- `fetch` — global fetch bound to the monitor's signal.
- `previous` — `{ status, summary, data, at }` of the last run, for change
  detection.
- `signal` — an AbortSignal that fires at the timeout.
- `log(line)` — ≤ 20 lines of ≤ 200 characters, kept on the last run.

No `import`, `require` or `import(` (refused textually at add time); a
static `import` in a function body is a parse error anyway.

## Limits

`name` 1–40 of `[a-z0-9-]`, unique per Worker; `source` ≤ 8 KiB; at most 5
monitors per Worker (enabled or not); required `timeoutSeconds` 1–60;
`summary` truncated to 240 characters, one line; `data` refused over 4 KiB.

## Lifecycle

`addMonitor` (stations/workers/monitors/monitor-actions.ts): the caller must be an agent with a
live roster entry; bounds are checked; the source is transpiled
(`Bun.Transpiler`, loader ts) and built (lib/monitor-runtime.ts); then it is
dry-run once with the real api under the timeout. A parse error, a throw, a
timeout or a malformed report refuses the add with the message and stores
nothing. On success the record lands in `monitors.json` in the roster root
(lib/worker-monitors.ts, the roster's private-list discipline) with that run
as `last`, and the action answers `{ monitorId, name, first }`.

Each tick (stations/workers/monitors/monitor-runner.ts, called under `quietly` from the loop after
reconcile): read the roster and the store; delete monitors whose slot is
archived, departed or gone; refresh `sessionId` from the slot's entry; run
every enabled, unpaused monitor concurrently (`Promise.allSettled`), each
with its own timeout, checkers cached by `id:updatedAt`; record `last`,
`runs`, `consecutiveFailures`. An error records `last.status: "error"`; the
third in a row sets `paused` and mails the owner once. `setMonitor
{ enabled: true }` clears `paused` and the failure count. `removeMonitor`
deletes; `sessionLifecycle.remove` (archive, kill, delete) deletes the
session's slot's monitors before the clone is reclaimed. An unreadable store
reads as no monitors for that tick (the tick throws, the loop's `quietly`
answers `{}`).

## Notification

Each add chooses a `notify` policy. `"change"` mails when a run's status differs from the last
run's — the first run was the dry run the agent already saw, so only a later
transition mails; an error is not a transition (the pause mail covers a
persistent one), a recovery from error to ok is. `"alert"` mails every
alert. `"never"` never mails. The body is `[monitor <name>] <status>:
<summary>` plus one hint line naming `listMonitors` and `removeMonitor`.
Mail goes through `tend.sessions.send`, which revives a resting recipient;
a failed send is swallowed — a Worker that has gone away must not fail the
tick.

## UI

The draw carries `monitors[sessionId]: MonitorFact[]` (stations/workers/monitors/monitor-facts.ts,
node-free) beside `files` and `reveal`; `topRowsOf` folds them into one chip
on the row after the cue (`monitorsChip`): `3 monitors` while none needs a
look, `1 of 3 alert` once one does, every monitor `name · status` in the
title. The session card gets the same chip after its repo · branch, redrawn
only when it changed since the last tick.

## Slack conversations (watchSlack)

`watchSlack { name, channel, thread?, everyMinutes?, label? }` writes the
monitor for the commonest human wait — a person's reply in Slack — so a Worker
on any program gets it without authoring a check
(`stations/workers/monitors/slack-watch.ts`). It goes through `addMonitor`
with `notify: "alert"` and a 30-second timeout, so every limit and lifecycle
rule above applies.

Each run reads the thread (`conversations.replies`) and every channel message
after its root (`conversations.history`), because people answer in either
place. Slack is read at most every `everyMinutes` (default 15). Between reads
the check repeats the last result as `ok`, marked "already reported", so one
change mails once. News is a new message from someone else, an edit, a
deletion, or a reaction change, including one on the person's own message.
Their own new messages are not news.

The login is the person's own Slack MCP user token, read on each run from
`~/.pi/agent/mcp-auth.json` (`mcp__slack|https://mcp.slack.com/mcp`) through
`api.run` and sent only to slack.com in the `Authorization` header. It is
never part of the source, summary, data or log, and the managed runner keeps
no command output.
