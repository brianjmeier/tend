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

A monitor adds no reach the Worker lacked, only a clock. Every `api.run`
command is judged by `tend.permissions.judgeCommand` as the Worker's own
shell call, at its program's door, before it runs (SC-Q5, 25 Oct): a refused
command never runs and fails the run with the refusal, and three such runs
pause the monitor like any error. The station asks before every run and keeps
no verdict. The gate keeps the checker's own allow (`standing`) by session,
argv and cwd, and answers the same command again at once until that session's
gate policy changes, the checker station reloads, a refusal is recorded for
the session, or the session leaves. An allow that arrives after one of those
is not kept. A one-time pass (an Allow once in Safety, a late pass) or a program no
checker gates is never kept, so the next run is judged again and an Allow once
reaches exactly one call. A refused or unjudged command is asked again on the
next run; the pause bounds those asks. A verdict that arrives after the run
timed out or the station stopped never starts the command. The checks show in
Safety as run by Workers; they never count toward the Worker's own turn and
the Worker gets no mail about them.

A check reaches only its `api`. It runs in Tend's isolate
(`tend.isolate.run`, SC-10): a child of the daemon's executable with an empty
environment at `/`, in a realm that holds only the language's own
intrinsics, so `process`, `Bun`, `require`, `fetch`, `console`, timers, `URL`
and `URLSearchParams` do not exist there, and a constructor reached by any
name, written out or built at run time, builds functions in that same empty
realm. `api` is a bridge: `run`, `fetch` and `log` are calls back to the
Workers station, which validates their arguments, judges `api.run` through
the gate and only then runs it, and answers as JSON. `now` and `previous` are
values given at the start of the run. There is no name list to get past: a
source that names `process` fails its run with the realm's own
`ReferenceError`. `api.fetch` is the only web call a check makes, and it is
not judged yet: no checker sees it, unlike the Worker's own web calls. The
follow-up is to judge it on the station's side like `api.run`, once the gate
has a web verb (SC-10's `What`; gap 5 in
`backlog/saved-code/UPKEEP-HANDOFF.md`). The other boundaries are the
timeout, at most 128 api calls a run, the 64 KiB cut on what the check sends,
the output bounds and the managed command runner. The child has no OS
boundary; `docs/architecture.md` says what a realm escape reaches.

## The contract

The `source` is the body of `async function check(api)`, in TypeScript. It
returns `{ status: "ok" | "alert", summary: string, data?: unknown }`. `api`:

- `run(argv, { cwd?, timeoutMs? })` → `{ exitCode, stdout, stderr }`, judged
  as the Worker's own call first, then run through
  `createManagedCommandRunner` (so `gh` takes the serialized GitHub boundary);
  the default cwd is the Worker's isolated clone or shared checkout, none for
  a foreign one; a command's timeout is capped to the monitor's.
- `fetch(url, { method?, headers?, body? })` — the station's fetch, stopped
  with the run; not judged yet (follow-up above). It answers `{ ok, status,
  statusText, url, headers.get(name), text(), json() }`, the whole body read
  on the station's side.
- `previous` — `{ status, summary, data, at }` of the last run, for change
  detection.
- `input` — what the station hands this run: `{ token }` for a watchSlack
  watch, `null` for any other check.
- `now()` — epoch milliseconds when the run began, from the station's clock.
- `log(line)` — ≤ 20 lines of ≤ 200 characters, kept on the last run.

A static `import` in a function body is a parse error, refused at add with
the parser's words; a dynamic `import(` and `require` fail inside the isolate.
A run that passes its timeout is stopped and its in-flight `api` calls are
aborted. `api.signal` stays for checks written before the isolate and never
fires: the run ends with the timeout instead.

## Limits

`name` 1–40 of `[a-z0-9-]`, unique per Worker; `source` ≤ 8 KiB; at most 5
monitors per Worker (enabled or not); required `timeoutSeconds` 1–60;
`summary` truncated to 240 characters, one line; `data` refused over 4 KiB.

## Lifecycle

`addMonitor` (stations/workers/monitors/monitor-actions.ts): the caller must be an agent with a
live roster entry; bounds are checked; the source is transpiled
(`Bun.Transpiler`, loader ts, lib/monitor-runtime.ts); then it is
dry-run once with the real api under the timeout. A parse error, a throw, a
timeout or a malformed report refuses the add with the message and stores
nothing. On success the record lands in `monitors.json` in the roster root
(lib/worker-monitors.ts, the roster's private-list discipline) with that run
as `last`, and the action answers `{ monitorId, name, first, wouldAct }`.

Each tick (stations/workers/monitors/monitor-runner.ts, called under `quietly` from the loop after
reconcile): read the roster and the store; delete monitors whose slot is
archived, departed or gone; refresh `sessionId` from the slot's entry; run
every enabled, unpaused monitor concurrently (`Promise.allSettled`), each
with its own timeout, transpiled sources cached by `id:updatedAt`; record `last`,
`runs`, `consecutiveFailures`. An error records `last.status: "error"`; the
third in a row sets `paused` and mails the owner once. `setMonitor
{ enabled: true }` clears `paused` and the failure count. `removeMonitor`
deletes; `sessionLifecycle.remove` (archive, kill, delete) deletes the
session's slot's monitors before the clone is reclaimed. An unreadable store
reads as no monitors for that tick (the tick throws, the loop's `quietly`
answers `{}`).

## When it fires and what it does: `when`, `once`, `then`

Each add chooses all three; none has a default.

`when` is the one trigger rule, read on every successful run (an error never
fires; the pause mail covers a persistent one):

- `"change"`: the run's status differs from the last run's. The first run was
  the dry run the agent already saw, so only a later transition fires; a
  recovery from error to ok is a transition.
- `"turns-alert"`: the run alerts and the run before did not — or this is the
  first loop run, so a check already alerting at add fires once the loop sees
  it.
- `"every-alert"`: every run that alerts.
- `"never"`: the monitor never fires; it only keeps its status for the chip.
  A Worker whose only monitors never fire is not parked waiting on them.

`once: true` turns the monitor off (`enabled: false`) in the same patch that
records the run that fired.

`then`:

- `{ kind: "mail" }` mails the Worker (below).
- `{ kind: "act", action, input }` runs an action as the Worker. `action` is
  an operation (`actions.<station>.<action>`) and `input` that action's input
  as JSON object text. At add, `tend.actions.check` dry-runs the same
  admission the call will meet (held session, grant, the person's actions,
  confirmation, remote stations) and its refusal refuses the add: a
  confirmation given while adding must not fire later with nobody watching.

The runner calls through an injected `invoke(owner, operation, input)` port
that `station.ts` binds to `tend.actions.invoke` (ADR
`docs/adr/2026-10-09-act-for-a-held-session.md`): the daemon admits the call
under the Worker's own grants, issued by the station it stands in now, and
journals it as the Worker's call marked on Workers' behalf. A Worker parked
elsewhere (in PRs, say) is not held by Workers, so the call refuses.

Before invoking, one patch writes `act: { state: "acting" }` (and
`enabled: false` when `once`); after, `act: { state: "acted", outcome }`. A
start that finds `acting` the runner is not running mails the owner that the
action may not have run and never retries it, so a `once` action runs at most
once.

The add-time dry run never fires. If the first loop run would act on the same
status, the add answers `wouldAct: true`. A refused action records the
refusal, pauses the monitor and mails the owner the reason; `setMonitor
{ enabled: true }` arms it again. A successful action mails no one: the chip
says it ran.

Records saved before `when` existed read as what they meant: `notify:
"change"` as `when: "change"`, `"alert"` as `"every-alert"`, `"never"` as
`"never"`, all with `once: false` and `then: { kind: "mail" }`; an act with
`fires: "once"` as `when: "turns-alert", once: true`, and `"on-each-alert"`
as `when: "turns-alert", once: false`.

## Kinds: checks, timers and PR watches

A monitor record has a `kind` (lib/worker-monitors.ts). Absent or `"check"`
is the check above; files written before kinds decode unchanged. Every record
names its owner by `sessionId`; a Worker's also carries its `slot`, so it
follows the Worker across sessions and goes when the Worker is archived. A
lead's has no slot and goes when the lead leaves its station's board. Every
owner holds at most five monitors of any kind.

- `"timer"` — `timer: { at?, everyMinutes?, dueAt }`. `wakeAt` (or
  `addMonitor` with `kind: "timer"`) arms it. When `dueAt` passes, the owner
  is mailed `[monitor <name>] it is <time>: <description>`; a one-time timer
  is then gone, a repeating one is next due on its own beat, once however
  many beats were missed (lib/monitor-kinds.ts `dueTimers`).
- `"pr"` — `pr: { prs: number[] | "open", require, firedHeads }` and `then`.
  The Fixers or Reviewers lead arms it with `watchPrs`. Each Fixers or Reviewers pass evaluates it against
  the pull requests as the station last read them (`ci-green-at-head`: the
  head's rollup is SUCCESS; `bot-approved-at-head`: the review bot's latest
  review is APPROVED on the head, `reviewBotVerdictAtHead` in
  lib/pr-station/facts.ts) and mails once a pass listing every PR newly met at
  its current head; `"open"` takes PRs opened after it was armed.

The shared pass (lib/session-monitors.ts) runs in the Workers, Fixers, Reviewers
and Backlog loops, so the granularity is the 30-second station loop; the mail
revives a resting owner. Each lead holds `wakeAt`, `listMonitors` and
`removeMonitor` on its own station (lib/lead-monitors.ts); the Lead Worker
also holds `addMonitor`, and the Fixers and Reviewers leads `watchPrs`.

## Mail

The body is `[monitor <name>] <status>: <summary>` plus one hint line naming
`listMonitors` and `removeMonitor`. Mail goes through `tend.sessions.send`,
which revives a resting recipient; a failed send is swallowed — a Worker that
has gone away must not fail the tick.

## UI

The draw carries `monitors[sessionId]: MonitorFact[]` and
`saved[sessionId]: SavedCodeFact[]` (`MonitorFact` in
stations/workers/monitors/monitor-facts.ts, `SavedCodeFact` and the folded chip
in stations/workers/code-facts.ts, both node-free; the saved code is read each
tick with `tend.code.heldList`, without sources). A check
keeps its last eight results (`recent`) and when it last alerted
(`alertedAt`); its fact adds those, its errors in a row, its next run, and its
`when` and `then` in words, and when it last fired (`firedAt`).

Each worker with a monitor gets a Monitors box on its board
(`stations/workers/monitors/monitor-box.ts`, shape `workers-monitors`, drawn
by Workers): one row per monitor — alerting first, then active, then paused —
with its state (waiting, alerting in amber, paused, off, failing N×), when it
fires and what it does then, its last summary and check time, its next check
and, once it fired, `fired 14:02 UTC, woke the worker`. Times are UTC clock
times, so a box never goes stale between draws. Each tick redraws a box only
when its worker's facts changed since the last draw; a moved box keeps its
place, a box the agent deleted comes back on the next change, and the box
goes when the last monitor does. Nothing else on the board is touched.

A mail a monitor sends when it fires, pauses on errors, has its action
refused or interrupted opens with one line —
`Monitor “ci” fired: all checks passed → woke the worker` — above the mail it
always sent, tagged `monitor`; the conversation folds it to that line.

`topRowsOf` folds both into one chip on the row (`codeChip`): `2 saved` for
saved code, and `1 of 3 alert` only while a monitor alerts (`2 saved · 1 of 3
alert` when a session has both); quiet monitors are said on the board, not
the chip. The title holds every saved name with its kind and revision and
every monitor `name · status` (or `name · ran <action>`). The session card gets the same chip
after its repo · branch as plain words, redrawn only when it changed since the
last tick. Pressing the row's chip opens the session's page (`code-page.tsx`): its saved code
with sources (`readSavedCode`, the person's read alone: no agent and no
Lead is lent it, SC-Q7), each program with its last run (when, how long,
`ok` or the error's first line) and how many times its revision ran, and
every monitor with its rule, its numbers and its last results as a strip of
dots. A `SavedCodeFact` carries `lastRun` and `runs` from the run ledger the
daemon keeps on each record (`runs: {count, recent}`, the revision's last 20
runs, started fresh by each save).

## Slack conversations (watchSlack)

`watchSlack { name, link, everyMinutes?, label? }` writes the
monitor for the commonest human wait — a person's reply in Slack — so a Worker
on any program gets it without authoring a check
(`stations/workers/monitors/slack-watch.ts`). It goes through `addMonitor`
with `when: "every-alert"`, `once: false`, `then: { kind: "mail" }` and a 30-second timeout, so every limit and lifecycle
rule above applies.

Each run reads the thread (`conversations.replies`) and every channel message
after its root (`conversations.history`), because people answer in either
place. Slack is read at most every `everyMinutes` (default 15). Between reads
the check repeats the last result as `ok`, marked "already reported", so one
change mails once. News is a new message from someone else, an edit, a
deletion, or a reaction change, including one on the person's own message.
Their own new messages are not news.

The login is the person's own Slack MCP user token. The station reads it on
each run from `~/.pi/agent/mcp-auth.json` (`mcp__slack|https://mcp.slack.com/mcp`)
and hands it to the check as `api.input.token`; the check runs no command and
sends it only to slack.com in the `Authorization` header. It is never part of
the source, a command, summary, data, log or mail. A missing login fails the
run with "Slack login not found where Pi keeps it (<path>)". Every stored
watch runs today's check, derived from the watch it was written for.
