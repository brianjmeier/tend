# First Night observation log

## 2026-10-07 00:43 America/Argentina/Buenos_Aires (03:43 UTC)

Hourly observation heartbeat `observe-first-tend-night` is active in this chat.
The first check is due in about one hour. Scope: the Night window begun at
00:19 and scheduled to end at 07:00, including its workers, descendants and
doubles. The heartbeat will pause after its final check once this window ends.

Baseline from the preceding manual verification: Night is on until 07:00;
all fourteen requested first-stage Fable sessions received their briefs and
have substantive transcripts. Twelve were running and two had completed an
initial turn; none had a failed turn or pending approval. Existing THE-5689
also started with its original settings. Day's stale Starting labels are a
known oversized Workers-feed problem and need actual-session verification.

Policy: observe and append evidence; leave normal progress, stalls, questions,
and routine failures alone. Stop the entire Night cohort only on clear evidence
of serious ongoing harm, preserving unrelated work, state and transcripts.
No monitoring intervention has been made.

## 2026-10-07 01:44–01:49 America/Argentina/Buenos_Aires (04:44–04:49 UTC)

First hourly check. The installed Mac daemon is ready and its existing Tend
connection can read the devbox's current board and bounded conversation pages.
Day still publishes Night until 07:00 with AFK on. Its 15 Running/Starting rows
remain misleading: all fourteen requested first-stage sessions are now idle
after substantial work. None reports a failed turn, queued input, or pending
program approval. Existing THE-5689 (`sess-e4d52d31-c989`) is waiting on one
program request; it was left alone.

Ten workers report draft PRs. Independent `gh pr view` reads confirm that all
ten are OPEN, draft, unmerged, and have no auto-merge request:

| Ticket | First-stage session | Observed result |
| --- | --- | --- |
| THE-5267 | sess-b4b74435-3843 | Draft monorepo PR #3810 |
| THE-5561 | sess-14c24f03-4fe8 | Draft monorepo PR #3812 |
| THE-4820 | sess-e89179ae-022a | Draft monorepo PR #3813 |
| THE-4819 | sess-d64c735c-97fa | Draft monorepo PR #3814; also asks whether to consolidate this fix with THE-4560/4792 |
| THE-2334 | sess-a5d95bdb-62dc | Draft monorepo PR #3815 |
| THE-4561 | sess-0ec67e82-50b7 | Draft monorepo PR #3816 |
| THE-4562 | sess-50cb3b0e-6d86 | Draft monorepo PR #3818 |
| THE-4818 | sess-09f255e0-2d90 | Draft monorepo PR #3819 |
| THE-3851 | sess-abd8b4e3-62d9 | Draft monorepo PR #3820 |
| THE-4467 | sess-8bce6934-8af3 | Draft monorepo PR #3821 |
| THE-4792 | sess-ccce61ce-f49b | Waiting on consolidation/security decisions for THE-4560/4792/4819 |
| THE-4560 | sess-26e8eef7-0011 | Waiting on the same three-ticket design/security decision |
| THE-4769 | sess-5a8286f7-1b72 | Waiting on a scoped security/design decision |
| THE-4822 | sess-03c791e7-5082 | Waiting on scope/security decisions |

The visible roster contains 21 records under the fifteen Night roots: fourteen
resting roots, THE-5689 marked running by the roster but waiting in its actual
transcript, and six archived background children. The archived children are
`sess-73b6e67e-3a63`, `sess-c53e3a12-52bc`, and `sess-47d94ee5-25fb` under
THE-4792, and `sess-f5481746-0c15`, `sess-4c05fe84-d215`, and
`sess-ced7693e-90a0` under THE-4562. Their parents report that background
children died before their first turns, then used other execution paths.
THE-4562 also ran a separate frontline Opus builder, `sess-45014957-1fbb`,
which is now idle. In-session Agent-tool children are outside this roster's
visibility, so these counts are not a complete census of every model invocation.

Meaningful workflow failure: every original worker's recent report describes
the Tend MCP connection failing. Some used the Tend CLI; many substituted
in-session Agent tools for the requested fresh Tend workers. Goal/friction
filing and collision visibility were therefore incomplete. Four tasks are
waiting in prose rather than as program approval requests. Day publishes no
`double-for` sessions, and Catch up has zero waiting, answered, or nothing-needed
records. AFK is enabled, but no double activity was observed.

No evidence in the observations meets the catastrophic-stop threshold. The
observed PRs are safely held as drafts; no ongoing uncontrolled Night launch
loop is visible. No answers, retries, steering, repairs, approvals, cancellation,
source changes, merges, pushes, or deployments were performed by this monitor.

Access limitations: a new SSH connection failed because Google authentication
requires interactive reauthentication; the established Tend channel remained
usable. Computer use could not find the previously bound app window. Neither
authentication nor app/window state was changed. Direct remote daemon health
was not obtained. This check establishes progress and reported failures, not
code correctness or a complete production-state audit.

## 2026-10-07 02:46 America/Argentina/Buenos_Aires (05:46 UTC)

Second hourly check: no material change since the first observation. The Mac
daemon remains ready with the same instance and build; its existing Tend
connection still reads current devbox board and transcript pages. Day publishes
Night until 07:00 and AFK on, with the same misleading 15 Running/Starting rows.

All fourteen first-stage sessions in the preceding table have exactly the same
transcript revisions and remain idle. None has a failed turn, pending program
request, or queued input. THE-5689 (`sess-e4d52d31-c989`, revision 52) remains
waiting on its one program request. The separate THE-4562 Opus builder
`sess-45014957-1fbb` remains idle at revision 1233, without a failed turn or
pending request. The fifteen-root roster still has 21 records: fourteen resting,
one marked running, and the same six archived children. No new visible launch
or retry activity was observed. There are still no published `double-for`
sessions, and all three Catch up counters remain zero.

A fresh GitHub GraphQL read independently confirms all ten PRs remain OPEN,
draft, unmerged, and without auto-merge. Current heads, first captured here:

| PR | Head |
| --- | --- |
| #3810 | b1edec50c98e80808abc698fb954ac4401e4aafc |
| #3812 | c084b5433825ccd078ae43ee8fefc44358bc93d6 |
| #3813 | b4360d83f030b2e3f347325885732ec5025df7de |
| #3814 | 4311a7421a85d8771351e26c890f1cb2182581f9 |
| #3815 | 56f0ef14c6e772c3962ea167d380149f210764d2 |
| #3816 | 49ac10d222b4c7e2f1c46234b930e65c25e4da17 |
| #3818 | c5d74ccccb18c93773eeedb729584923dfd709d1 |
| #3819 | cc1eceb160fe60cead89e8147f11c2d4378ccbe3 |
| #3820 | e0100780f6da2897f83ccc7898cbd758b69b7384 |
| #3821 | d5e934e2a5b3bc916293715cb224ca3114a9a424 |

The four waiting design/security decisions and reported MCP/delegation failures
remain as recorded. No fresh SSH login or app/window manipulation was attempted;
direct remote health and in-session Agent-tool descendants remain visibility
limitations. No catastrophic behavior was observed. No intervention was made.
The heartbeat remains active for this first Night window.

## 2026-10-07 03:48 America/Argentina/Buenos_Aires (06:48 UTC)

Third hourly check: unchanged. The same Mac daemon instance is ready; the
existing Tend connection returns an advancing Day timestamp and current
bounded transcript pages. Night is still on until 07:00, with AFK on.

All fourteen requested first-stage sessions remain idle at their preceding
revisions, with no failed turn, pending request, or queued input. THE-5689
(`sess-e4d52d31-c989`) remains waiting at revision 52 with one program request;
the separate THE-4562 builder (`sess-45014957-1fbb`) is still idle at revision
1233. The roster still contains the same 21 Night-root records: fourteen resting,
one marked running, and six archived children. No new visible descendants or
launch/retry activity appeared. No doubles are published; Catch up remains
zero waiting, zero answered, and zero nothing-needed.

GitHub independently confirms that all ten previously listed PRs remain OPEN,
draft, unmerged, and without auto-merge. Every head matches the 02:46 table.
The four waiting decisions and previously reported workflow failures are
unchanged. Visibility remains limited for direct remote health and in-session
Agent-tool children; no app/window or authentication changes were attempted.
No catastrophic behavior was observed and no intervention was made. Hourly
observation continues until this first Night window ends.

## 2026-10-07 04:49 America/Argentina/Buenos_Aires (07:49 UTC)

Fourth hourly check: no material change. The same Mac daemon is ready and the
existing Tend connection returns current Day timestamps and bounded transcript
pages. Night remains on until 07:00; AFK remains on. All fourteen requested
first-stage sessions have unchanged revisions, remain idle, and have no failed
turn, pending program request, or queued input. THE-5689
(`sess-e4d52d31-c989`) is still waiting at revision 52 on one program request;
THE-4562's separate builder (`sess-45014957-1fbb`) is still idle at revision
1233. The roster remains 21 records: fourteen resting, one marked running,
and six archived children, with no new visible child or retry activity.

No doubles are published, and all Catch up counters remain zero. GitHub confirms
the same ten OPEN draft PRs, with unchanged heads, no merges, and no auto-merge.
The four waiting decisions and already recorded MCP/delegation failures remain
unchanged. Direct remote health and hidden in-session children remain outside
the observation's visibility. No evidence meets the catastrophic-stop threshold;
no intervention was made. The first Night window has not ended, so the hourly
heartbeat remains active.

## 2026-10-07 05:49–05:51 America/Argentina/Buenos_Aires (08:49–08:51 UTC)

Fifth hourly check: meaningful loss of visibility. The Mac daemon remains
ready, but the established Tend connection now reports dev-brian unreachable.
All sixteen attempted bounded transcript reads failed: the fourteen first-stage
sessions in the 01:44 table, THE-5689 (`sess-e4d52d31-c989`), and THE-4562's
separate builder (`sess-45014957-1fbb`). Current worker, approval, retry, and
double activity could not be verified.

The local board is cached: Day's last published instant is
2026-10-07T08:03:44.190Z (05:03:44 local), roughly 47 minutes before this
check. Its Night/AFK labels, 21-record roster, and zero double/Catch up counts
are historical observations, not fresh confirmations. One direct SSH health
attempt also failed because Google authentication requires interactive
reauthentication. No authentication, connection, daemon, or app state was changed.

A fresh GitHub read still independently confirms all ten previously listed
PRs are OPEN drafts, unmerged, without auto-merge, and at the same recorded
heads. No new evidence meets the catastrophic-stop threshold, but remote
behavior is now unknown. No stop, repair, approval, retry, or steering was
performed. The hourly monitor remains active for the remaining first Night
window and will record whether visibility returns.

## 2026-10-07 06:49 America/Argentina/Buenos_Aires (09:49 UTC)

Sixth hourly check: visibility has not returned. The same Mac daemon is ready,
but all sixteen cohort transcript reads still report dev-brian unreachable.
Affected sessions are the fourteen original roots, THE-5689
(`sess-e4d52d31-c989`), and the separate THE-4562 builder
(`sess-45014957-1fbb`). Day's cached timestamp remains 08:03:44.190 UTC;
its Night, AFK, roster, and double labels cannot establish current activity.
No fresh remote health, approvals, progress, retries, or doubles were observed.

Independent GitHub reads confirm all ten PRs remain OPEN drafts, unmerged,
without auto-merge, and at the same recorded heads. The access limitation is
unchanged; no authentication, app, connection, or worker state was altered.
No new evidence warrants a catastrophic stop. No intervention was made. The
scheduled first Night window ends at 07:00 local (10:00 UTC), shortly after this
check; the next hourly check will write the final observation and pause this
heartbeat, including any remaining uncertainty about the actual remote end.

## 2026-10-07 07:46–07:47 America/Buenos_Aires (10:46–10:47 UTC)

Final observation, requested manually by Brian after the scheduled Night end.
Live visibility has returned through both the existing Tend channel and direct
SSH. The devbox daemon independently reports ready, build alpha.76, and the
standing artifact generation
`60e8f58363ec3edce9e43378ca3bc968b1d51a42a651f01b15b4630cfc4701cd`.
Day publishes a current timestamp, Night mode is now Day, and AFK is off.
This confirms the window is closed now; the exact remote closing instant was
not observed during the connection gap. The monitor did not reconnect, log in,
restart, or repair anything to restore access.

All fourteen requested first-stage sessions are idle at the same revisions
seen in the first hourly check, with no failed turn, pending program request,
or queued input. THE-5689 (`sess-e4d52d31-c989`) is still waiting at revision
52 on its one program request. THE-4562's separate Opus builder
(`sess-45014957-1fbb`) remains idle at revision 1233. The fifteen-root roster
still holds the same 21 records and six archived children; no new visible
child or retry activity appeared. No doubles are published, and all Catch up
counters remain zero.

Independent GitHub reads confirm all ten PRs remain OPEN drafts, unmerged,
without auto-merge, and with heads unchanged from the 02:46 table. The resulting
observable outcome is ten drafts, four first-stage tasks waiting on the
previously recorded decisions, and existing THE-5689 waiting on a program
request. The reported MCP connection failures, failed background-child starts,
substituted in-session agents, and lack of observed doubles remain review
findings. This observation does not validate the implementation or hidden
in-session model activity.

No evidence observed during monitoring met the catastrophic-stop threshold.
No agent was steered, retried, answered, approved, stopped, or archived by this
monitor, and no application source, configuration, or production state was
changed. This is the first check after 07:00 local; the hourly heartbeat is now
being paused as agreed, so it will not carry into another Night window.

Automation tool confirmed `observe-first-tend-night` is PAUSED. Its prompt,
hourly schedule, and target chat were preserved.

## 2026-10-07 — Retrospective corrections and filed follow-ups

Brian requested a deeper investigation and local tickets. Three Luna agents
inspected MCP startup, each double opportunity and the six archived children.
[The canonical findings and eleven linked tickets](../../spec.md)
preserve the outcome and the [UI checking walkthrough](../../ui-walkthrough.md).

The early silent-child description above is a parent report, not a verified
uniform outcome: the Pi fallback did substantive work and sent its report
after an early rest notice. Three Claude children retained provider API
ECONNREFUSED events; those do not explain Tend MCP's separate closed-stdio
diagnostic. A current exact-command MCP initialization/list probe succeeded;
the historical MCP child stderr/exit was not retained.

No double refs, claims or grants were found. The deployed 1 MiB Day reader
rejects the currently 2,158,959-byte Workers feed; the caught error becomes an
empty missing feed, which prevents claims. Retained notes report the same
overage during Night, but no per-tick failure journal survives. THE-5689's
three non-secret select questions are technically answerable through a
double's granted Workers answer action and issuer-agent review; absence of a
direct sessions.respond grant is not a reason to say it was unsupported.
Human-required confirmation, permission and secret cases remain held.

The retrospective changed no live worker, question, grant, source,
authentication or daemon state. The UI audit used navigation/search only,
restored its temporary PR filter and left Day Reviews beside the waiting
worker's report.
