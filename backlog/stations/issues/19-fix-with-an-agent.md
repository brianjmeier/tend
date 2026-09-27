# ST-19 — Fix with an agent: a station that cannot run still gets one

ID: ST-19
Status: done
Type: task
Created: 2026-09-21
Spec: [Stations](../spec.md)
Project: Stations
Was: Brian's ruling during #270, 2026-09-21

## Problem

Tend fails when a station's configuration is wrong — no defaults invented, no partial start
(Brian, 2026-09-21: "I would, in general, fail when user config is wrong. No need to try to fix
anything automatically. That could be more confusing"). A station refused by its settings, a
syntax error in `tend.station.ts`, a missing import: the directory never evaluates, its row is
`dir:<name>` wearing the daemon's sentence, and nothing can spawn into it — a conversation needs
the activation's agent program, and there is no activation. On a fresh install with Workers as
the one shipped station this is the whole app: needs setup, and no agent to ask.

Brian: "one thing I would like is that an agent can always help. Tend is agent first. So a
worker should be able to spawn to fix the config, always."

## Outcome

Every failing station row — in Settings › Stations and on the station's own page — carries
**Fix with an agent**. Pressing it spawns a conversation in the station's own directory whose
first message is the daemon's refusal, the file that refused, the settings schema when the
refusal was a setting, and the station's README; the agent edits, discovery sees the tree
change, the station evaluates. The ability to get an agent is Tend's, not a station's: it does
not depend on any station running.

## Design

- **The repair program.** The daemon holds one agent program for repair — `pi()` on the local
  machine, the same declaration every shipped example writes — until CFG-02 makes providers
  peers. `agentProgram(contextId)` answers the activation's when one runs, the repair program
  for a `dir:<name>` record.
- **A session on `dir:<name>`.** The gravestone row may hold repair sessions. When the
  directory evaluates for the first time, the daemon moves those sessions to the declared id
  (`sessions.move` exists) — the record they were born under leaves the board with them.
- **`stations.repair { name }`** (user only): composes the brief from what the daemon knows
  (the failure sentence, `state.directory`, the schema and `settings.json` path when the
  sentence is a settings refusal, the README when present), spawns the conversation with
  `cwd` = the station directory and returns `{ sessionId }`. A **shipped** station is never
  copied (Brian's ruling in `84419b70`: "my version should just use the native one,
  accordingly configured"): the session is spawned in the person's overlay for it
  (`<stations directory>/<name>/`, created when missing), and the brief names the read-only
  shipped code (the daemon's composed tree) beside it.
- **The press.** `Refusal` in Settings (beside "Open Machines") and the page's `Build failed`
  frame gain `Fix with an agent` (icon "sparkles"); the app opens the session it returns.

## Acceptance criteria

- [x] A directory with a syntax error, one with a missing setting, and a shipped station with
  no settings each spawn a repair session from the press; the brief names the sentence and the
  file; the session's cwd is the directory (the person's overlay for the shipped one).
- [x] The station's sessions under `dir:<name>` move to the declared id on first evaluation and
  the gravestone leaves; a test pins it.
- [x] A running station's refusal banner (a settings refusal after Reload) offers the same
  press and spawns into the station itself.
- [x] No station code runs to make any of this work; `stations.repair` refuses an agent caller.

## Comments

- 2026-09-21 — Filed and started inside #270 (slices F1 daemon, F2 renderer).
- 2026-09-25 — The current-main [#296](https://github.com/brianjmeier/tend/pull/296)
  replay passes repair spawn and brief cases for syntax, missing settings,
  shipped overlay and running station; the gravestone rehome test, user-only
  procedure test, and Settings/page Fix tests also pass. The review fix
  opens an interim station page until the repair session reaches the board,
  then opens its actual desk. ST-24's missing-program fallback remains a
  separate open follow-up on the backlog branch.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done** (launch-critical).
Assignment: XS · Haiku 4.5 · low effort — Closing pass only: confirm the existing tests (apps/daemon/src/transport/procedures.test.ts:770-804, apps/daemon/src/contexts/context-hosting.test.ts:2742, apps/daemon/src/sessions/session-host.test.ts:1184) and flip Status to done; also add ST-19's missing backlog/README.md row.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-stations`** (not merged yet):
  - #9: every brief carries the README, looked for in the person's files first and then in the
    hosted tree.
  - #7: a build failure names the file that refused. A discovery failure names no file it never
    read.
  - #4: `agentProgram` is tested.
  - #5 and #12–#14: `repairStation` is extracted (`apps/daemon/src/contexts/station-repair.ts`).
    Tests run through real hosting for a syntax error, a missing setting, and a shipped station
    with no settings (which gets the overlay as its cwd).
  - #16: a running station spawns its repair into itself.
  - #2: the Build failed press has the sparkles icon.
  - #11: the `repairBrief` doc and this ticket's Design and AC1 text follow the overlay ruling
    (84419b70). These edits were made on the branch.
- **Done in this pass:** #19, the missing `backlog/README.md` row.
- **New follow-ups:**
  - [ST-24](24-repair-reaches-a-station-without-an-agent.md): a running station that declares no
    agent program. Brian rules.
  - [ST-26](26-a-whole-custody-for-tests.md): a whole `ConversationCustody` for the tests.
- **Needs Brian:** ST-24's fallback ruling. It is not an AC of this ticket.
- **Still to do at merge:** tick the ACs and set Status to done. **Closes when `claude/close-gaps-stations` merges.**
