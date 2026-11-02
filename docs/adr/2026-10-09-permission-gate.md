# Permission gate: one core seam judges every agent call through a checker station

Date: 2026-10-09

Status: accepted — Brian's rulings of 2026-10-09 (core owns only the gate;
judging is station code in his setup; the reviewer's model is configured like
a Worker's, with the same fallback; refuse at once with Allow once; one rules
file shared with Pi, editable from inside Tend).

Amends [reviewed grants](2026-09-30-reviewed-grants.md): a reviewed grant still
runs its issuer's review; the gate runs before it, on every granted call.

## Context

Brian's Pi setup checks every bash command: glob allow/deny lists, then an
isolated reviewer model that reads the conversation and answers allow or deny
with a reason. Nothing in Tend did that for its other programs: Claude Code ran
in Brian's own `auto` mode, Codex and OpenCode put their own approval asks on
the card, and agent calls into Tend were checked only by grants. The PRs lead's
fence read only Brian's newest message, so it refused a review he had asked for
two messages earlier. Brian wants Claude Code to run with
`--dangerously-skip-permissions` and Tend to check every call — shell, edits,
MCP, Tend actions — by rules he can tweak.

## Decision

1. **One gate, in core.** `apps/daemon/src/permissions/call-gate.ts` decides
   nothing about policy. It counts refusals per turn (a repeat of a refused call
   is refused without asking; `warnAfter` adds a warning; `stopAfter` stops the
   turn, reset when a turn begins), keeps unavailable apart from refused (never
   counted), bounds the agent's wait at 45 seconds — its wait in the session's queue included, so the agent hears an answer inside the 60 seconds its tool call waits (amended 2026-10-14) — holds Allow once, and keeps a
   500-entry journal (`permissions.checks`). The session host owns it.

2. **Configuration is the agent policy's**, durable and fanned out like the
   rest of it: `agents.configure { permissions: { checker, gated, warnAfter,
   stopAfter } }`. `checker` names a station; `gated` names the doors — `tend`
   and program ids. A daemon gates only while it hosts the checker station; a
   daemon that hosts it but cannot reach it refuses (fail closed).

3. **Judging is station code.** `defineStation({ checker: { check(tend,
   { call, transcript }, ctx) } })` answers `{ allow, reason }`. A `GatedCall`
   is `{ sessionId, caller { stationId, displayName, refs }, door, kind, tool,
   subject, input, cwd, policy, via }`; `kind` is shell, edit, read, mcp, tend,
   web or other; `via` is null for the agent's own call (see 7). `transcript` reads the judged session's conversation. The checker's
   own sessions are gated too; it judges them without asking itself. Core
   ships no rules, prompt or model.

4. **Doors** — how each program's calls reach the gate:
   - Tend calls: `admitGrantedCall`, before the grant, for every granted tool
     and action. An action's `policy` is `{ callerRef, words }`: its words ride
     only a call from a session wearing a `callerRef` ref, and every other
     caller's call carries `policy: null` (amended 2026-10-14: a Workers action
     the Lead Worker holds sent every Worker's call to the reviewer under the
     Lead's words). The admitted action learns the checker's reason as
     `ctx.checked`.
   - Claude Code: gated, it runs with `--dangerously-skip-permissions` and a
     PreToolUse hook (`--settings`) that runs `tend hook claude-code || exit 2`.
     The hook asks the agent-only `permissions.judge` procedure; anything that
     keeps the gate from answering blocks, because Claude Code treats a hook
     that times out or fails without exit 2 as non-blocking. `--bare` is refused
     (it turns hooks off).
   - Codex: gated, `approval_policy="untrusted"`, `sandbox_mode="read-only"`;
     its command and file-change approval asks carry the calls they would allow
     and are answered by the gate, never shown.
   - OpenCode: gated, edit, bash, webfetch and external_directory ask, and an
     inherited agent or mode permission gives way; its `request_permission`
     asks are answered by the gate.
   - Pi: gated, `TEND_PERMISSION_GATE=pi` tells Tend's own Pi extension to
     answer Pi's `tool_call` event through `permissions.judge`.
   Each program's tool names are read in one place, `program-calls.ts`.

5. **Words to the agent** follow Pi's: `PERMISSION_DENIED` with the call and
   the reason; `PERMISSION_BLOCK` when the turn stops; and
   `PERMISSION_CHECKER_UNAVAILABLE`, which is not a decision about the call;
   `PERMISSION_PENDING` while a verdict is still coming (amendment below).
   A program that drops a refusal's reason (Codex, OpenCode) is told the words
   in its turn.

6. **The person overrides**: `permissions.allowOnce` lets one refused call run
   once more, once per check, and tells the agent; both verbs are never an
   agent's. From station code, `allowOnce` works only on the checker station's
   handle for an action the person invoked — never an agent's action or a
   loop — and `permissions.checks` returns a station only its own sessions'
   checks unless it is the checker.

7. **Commands run for a session**: `permissions.judgeCommand` lets station
   code judge an argv it runs on behalf of one of its own sessions as that
   session's own shell call at its program's door (`bash` for Pi, `Bash` for
   Claude Code), before running it. A program the gate does not cover answers
   allowed, as the session's own call would run. The call carries the
   station's hand (`via`), is judged in the cwd it runs in, and is journalled
   like the session's own, but it is not the agent's call: it never counts
   toward the agent's turn or stops it, never waits behind the agent's own
   checks, and the agent is told nothing about it (no backed-up, late-verdict
   or allow-once mail). A pass from Allow once or a late allow is kept apart
   from the agent's calls and covers only the station's next run of it.
   An allowed answer says whether it is `standing`: true only for the
   checker's own verdict. The gate keeps a standing allow itself, by session,
   call and cwd, and answers the same call again without the checker until
   that session's gate policy (`agents.permissions`) changes, the checker
   station reloads, a refusal is recorded for that session, or the session
   leaves. An allow that arrives after one of those is not kept. A pass or an
   ungated answer is never kept. A station keeps no verdict: it asks before every
   run, and only the gate can forget. Workers monitors ask for every
   `api.run`. A monitor's check runs in Tend's isolate (`tend.isolate.run`),
   which reaches only its `api`; `api.run` is a bridge call back to the
   Workers station, which judges it here before running it, so a check
   reaches no command the gate did not judge.

## Brian's checker

The Safety station (`examples/stations/brian/stations/safety`) reads Pi's
`permissions.json`: its bash lists judge shell commands, and a `tend` key Pi
ignores holds the other kinds. In order:

1. Claude Code's `AskUserQuestion` and Pi's `ask_user` are refused before any
   rule with "Ask with mcp__tend__sessions_ask", so a question reaches the
   person's board. The tools are named in the station, not the rules file,
   because a rule's reason is only ever `Matched <pattern>`. Native permission
   prompts are untouched.
2. The rules decide. For a shell call the project's `{cwd}/.pi/permissions.json`
   can only narrow them. Its `deny`, `denyAbsolute` and `check` lists are
   judged on their own, and their verdict counts only when it is stricter than
   the shared file's, so a project `check` never softens a shared `deny`. Its
   `pushAllowBranches` keeps only the branches the shared file also names (or
   stands alone when the shared file names none), and refuses a push to any
   other branch, or to one whose shape cannot be read (any segment with the
   word `push` that is not a plain, unquoted
   `git [options] push <remote> <refspec>`). Because the agent being judged
   can rewrite that file, the binding limit lives outside it: Pull Requests'
   lease book names one holder per open PR, and Safety refuses anyone else's
   push to a leased branch. While others hold leases, a push Safety cannot
   read (`send-pack`, `-c alias.*`, git subcommands that are not built in,
   git started through another command, a quoted or variable refspec) is
   refused. (Amended 2026-10-26: leases replaced the `push-limit` requests,
   which no station ever sent.) Its `allow` lists and
   `mode: "replace"` are ignored without a word, because the agent being judged
   can write that file. The shared file's `denyAbsolute` keeps the agent from
   editing either rules file.
3. A lead's call on a number Brian typed anywhere in its conversation is
   allowed.
4. A pattern never vouches for a call that carries a policy; only a lead's call
   on its own presses does. Every other caller follows the rules file.
5. Everything else goes to "Safety reviewer", an unlisted conversation whose
   agent resolves through the agent policy like any Worker's, Pi included. It
   answers through `actions.safety.verdict`. Its own calls are refused except
   that verdict and the door into Tend: `mcp__tend__*`, and Pi's `codemode`
   tool, through which each call is judged again on its own.

Pi is gated like the others. Tend's Pi extension marks the process when it
loads with the gate on, and Pi's own bash checker stands down only on that
mark, never on the inherited `TEND_PERMISSION_GATE` word, so a Pi that did not
load the gate (a subagent child) keeps its own checker. Pi's other tools are
`other` calls; the rules file allows the ones that ran unjudged before.

Safety differs from Pi's own checker beyond the narrowing-only project
rules above. It splits a command more
strictly (`&`, `|` and new lines also divide links, and a substitution or file
redirection is never vouched for by a pattern), and a command no rule matches
goes to the reviewer for that call alone. It does not read a run profile
(`PI_PERMISSION_PROFILE_PATH`): Tend never sets one on a Pi it launches, and a
subagent child that does carry one keeps Pi's checker.

## Consequences

- The PRs lead's newest-message fence is replaced by the checker when the
  `tend` door is gated; ungated, the fence reads all of Brian's messages.
- Verified only against the documentation, not a live program: `--settings`
  carrying hooks, OpenCode's permission keys, and Codex's read-only sandbox
  asking for every file change.
- Symlinks are not resolved when a path is judged; `..` is. `{cwd}` is the
  session's launch directory, never the one the program reports.
- Not gated yet: an agent's base Tend reach (its own card, its archive, mail
  under the base policy); the commands Codex's `untrusted` policy treats as
  safe (read-only ones); MCP tools in Codex and OpenCode. A terminal session's
  Tend calls have no turns, so its refusal count never resets.
- A session launched gated stays gated: once its door is dropped or the
  checker leaves the daemon, its calls are refused as unavailable until it is
  revived under its program's own permissions.

## Amendment 2026-10-15: a late verdict still counts

On 2026-10-15 the PRs lead's `actions.prs.overview` reached the reviewer, a
cold reviewer took 43 seconds, and its allow arrived 200 ms after Safety's
40-second deadline: the lead heard `PERMISSION_CHECKER_UNAVAILABLE` and stopped.
Forty seconds earlier the same deadline had fired while the reviewer was still
starting, a rejection nobody awaited, and the daemon exited on it.

- **No call skips the checker for being a read.** A read reaches the gate like
  any other call: what an agent reads is what it can carry elsewhere, and a
  station's word that an action only reads is not checked by anything.
- **A check outlives the agent's wait.** The gate still answers within 45
  seconds. A checker still deciding then yields `PERMISSION_PENDING` — not a
  refusal, not counted, not "the checker is down" — while the check runs on.
  Past `CHECK_PATIENCE_MS` (five minutes) the agent is told the checker's
  review is backed up and that it will hear the verdict; the gate keeps
  listening, so a slow checker is never reported as down. The same call made
  again meanwhile waits for that same verdict instead of asking twice.
- **The late verdict reaches the agent as mail from the checker station.** An
  allow becomes a pass for one run of that exact call within `LATE_PASS_MS`
  (three minutes on the gate's clock), journalled when used and gone after
  one use or once the window passes. The pass matches the call as judged: its
  door, tool, subject, input, folder and policy words. A deny is a refusal
  like one heard in time: journalled, counted toward the turn's `warnAfter`
  and `stopAfter` (the one that reaches the limit stops the turn and is told
  as `PERMISSION_BLOCK`), and the same call made again that turn is refused as
  a repeat; it is told as `PERMISSION_DENIED`;
  a checker that fails, at any time, is journalled and told as unavailable.
  Nothing else is kept: the in-flight entry ends with its verdict.


## Amendment 2026-10-23: one reviewer per gated session

Every gated session's checks went into one Safety reviewer conversation, so
checks from different sessions waited on each other. Past `CHECK_PATIENCE_MS`
agents heard that the review was backed up, and their calls stayed
`PERMISSION_PENDING` for long stretches (R-96, R-97).

- **A checker hears the sessions it judges.** A checker section may declare
  `gated(tend, sessions, ctx)` next to `check`. The daemon calls it with the
  whole list of board sessions whose calls go to that checker: every session
  when the `tend` door is gated, otherwise conversations whose program is a
  gated door, leaving out the checker's own sessions. It is called once when
  the checker starts or is rebuilt, then again whenever that list changes: a
  session starting or being archived. Runs never overlap. A failure is logged
  and never fails a session. `CHECKER_HOOKS` names the closures this Tend
  calls, so a station can tell whether `gated` will be heard.
- **One reviewer per gated session, started with the session.** Safety starts
  a reviewer for each session `gated` lists, before that session's first
  call. Each reviewer carries `safety-reviewer` and a `safety-reviews` ref
  naming its session, so a rebuilt Safety finds it again on its own board.
  A session's checks go only to its own reviewer, and starting one session's
  reviewer never holds up another session. A resting reviewer is revived for
  its next check. A reviewer is archived once its session is no longer listed
  and it holds no check. A session's first check starts its reviewer only
  when none stands yet: a race before `gated`, a reviewer that was lost, or a
  Tend without `gated`.
- **A verdict counts only from the reviewer that owns the check.** The held
  check records its session and its reviewer.
- After 50 checks a reviewer is replaced, but only when its session holds no
  other check. The replacement starts before the old reviewer is archived.
- The gate's patience and its "backed up" words stay as they are, for a
  reviewer that is itself slow.

## Amendment 2026-11-02: a call the checker never judged is not a denial

During devbox reboots on 2 Nov, Safety was stopped mid-judgement and answered
`{ allow: false, reason: "Safety was stopped before it judged this call." }`:
the agent heard `PERMISSION_DENIED … Do not retry` for a call nobody judged.

- **A checker may answer `{ unjudged: true, reason }`** when it could not judge
  the call (stopped, restarting, timed out). The gate journals it as
  unavailable, never counts it as a refusal, and tells the agent
  `PERMISSION_CHECKER_UNAVAILABLE` with "Make the same call again", never "do
  not retry". `{ allow: false }` stays a real deny.
- **A checker that comes back while the call still waits is asked once more.**
  When an unjudged answer arrives and the checker station's activation is gone,
  the gate watches for a new activation until the call's wait ends; a new one
  is asked once and its verdict is used. A second unjudged answer stands.

## Amendment 2026-11-02: a late-allowed read runs and its answer is mailed

On 2 Nov the Workers lead ran `actions.workers.inspect` one Worker at a time.
Safety answered each after the call stopped waiting, and about 30 mails asked
the lead to make each call again by hand (R-452).

- **An action may say it only reads.** `readOnly: true` on an action section
  is the station's word that the action changes nothing. It never lets a call
  skip the checker: every read is still judged as before.
- **A read allowed late runs at once.** When the checker allows an agent's
  call of a read-only action after the call stopped waiting, Tend runs it for
  that agent through the usual admission, under a pass for that one run, and
  mails its answer: "The checker allowed `<call>` after your call stopped
  waiting; here is its answer: …". An answer longer than
  `LATE_ANSWER_MAX_CHARS` is cut and says how much was left out. A run that
  fails mails why, and one silent past `LATE_READ_MAX_MS` mails that. No pass
  is left behind. While such a call waits, its pending text says the answer
  comes by mail, so the agent does not call again. This covers calls through
  Tend's own door: a program-door call (`mcp__tend__…`) would be judged again
  at the Tend door on its run, so it keeps the re-call.
- **Writes keep the re-call.** Every other late allow still mails "make the
  same call again" with its `LATE_PASS_MS` pass.
- **Late outcomes collapse.** A late outcome waits while the same session has
  any other check still deciding, for at most `LATE_MAIL_WINDOW_MS` (one
  minute on the gate's clock), and all of them go as one mail. A late outcome
  with nothing else deciding is mailed at once.
