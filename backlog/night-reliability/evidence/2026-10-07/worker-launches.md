# Night background child launch and supervision retrospective

Evidence captured 2026-10-07 from the dev-brian daemon state document, durable
conversation records, provider transcript metadata and parent mailbox lineage.
This is retrospective evidence only. A `sessions` snapshot invoked through
global Bun 1.3.2 refused with `Gzip decoding is unavailable`; the state
document was read without changing it. No raw prompts, transcript prose, mailbox bodies, environment,
session credentials or provider error bodies are retained here. The six
sanitized per-child records in this folder preserve the bounded facts.

## Findings

The parent report that every child died before its first turn is too broad.
The durable evidence splits these launches into at least three cases:

- `sess-47d94ee5-25fb` under THE-4792 is a substantive Pi fallback: 70
  transcript events, 61 messages, run revision 387, and a final report sent to
  its parent with queue delivery acknowledged. It is not a first-turn death.
- `sess-73b6e67e-3a63`, `sess-f5481746-0c15`, and
  `sess-4c05fe84-d215` have Claude Code provider transcripts with one user
  event and one provider `api_error` system event (retry 1 of 10). Each error
  is a connection refusal (`ECONNREFUSED`), with the client suggesting a
  firewall or proxy could be blocking the connection. This is not an HTTP
  authentication rejection or a model-selection rejection. The provider URL,
  endpoint, and underlying network cause remain unknown.
- `sess-c53e3a12-52bc` has a provider transcript with one user event and no
  recorded provider API error event. Its summary is exited at revision 6, but
  available metadata does not establish whether it attempted additional turns.
- `sess-ced7693e-90a0` is configured as Claude Code/Fable 5.1 medium and
  exited at revision 6, but has no resume session ID and no concrete transcript
  file. Its initial prompt delivery and provider outcome remain unknown.

Five launches selected Claude Code with Fable 5.1 at medium effort. One
selected Pi fallback with `openai/us/gpt-6.1-sol` at xhigh; the live provider
transcript records work and a terminal report, so that model was accepted. This
does not prove the Claude failures were caused by unsupported model selection.
The three Claude API errors point to a connection-path problem. They do not
identify which host or endpoint refused the connection or why.

## Provider endpoint and proxy ownership

I parsed the three provider error objects and emitted only safe network fields.
All report `isNetworkDown: true`, `ECONNREFUSED`, `isSSLError: false`, no
response, and no rate-limit metadata. The nested `connection` object contains
only `code`, `message`, and `isSSLError`; it has no URL, hostname, or port.
There is no request URL in the provider event from which to recover a
destination, and no hostname/port is written to the per-child JSON records.

The archived `configured-agent` launch records contain program, cwd, skills,
and the transcript reference. The record intentionally does not retain the
effective child environment. In daemon source, `conversation-host.ts`
constructs the child's environment from inherited environment plus derived and
authored values, and adds the scoped Tend socket/token; the durable launch
record persists only explicitly authored environment values, which these
launches do not contain. This absence does not show that credentials, a proxy,
or a custom base URL were absent at launch. It means the historical names and
values cannot be recovered safely from the durable record. Consequently the
proxy environment variable names and their values are unknown for these exact
sessions.

`packages/tend/src/programs/claude-code.ts` owns constructing Claude Code's
process command and passes through the captured environment; it does not
implement a provider HTTP client or a Tend-managed provider relay. The failed
connection is reported by Claude Code's provider client, which owns the
provider-side request. The code path examined provides no evidence of a
per-session provider relay listener that could have gone stale or disappeared.
The authored Pi LiteLLM model-discovery endpoint is a separate catalog path;
it does not prove the endpoint used by Claude Code for these sessions. The
MCP configuration is a separate Tend tool channel and cannot be identified as
the failed provider connection from these events. No destination or proxy
owner beyond Claude Code's provider request path can be named from the evidence.

All six durable worker records are archived, `alive: false`, and have no
pending request. Their `lastActiveAt` values are minutes after creation, so the
records alone do not support a claim that all six died before a first turn.
Five parent inboxes contain station-authored `rest-notice`s within 9–47 seconds
of launch: the THE-4792 parent also later got an agent-authored report from the
Pi child. This confirms the supervisor was actively scanning and mailing; it
does not show what the rest notices said or establish that every notice was
correct. No `launchFailure` was recorded for these children: they acquired
session IDs, so provider exit is downstream of successful Tend session spawn.

## Per-child timeline

All times below are UTC from the durable state document and parent mailbox.

| Child | Parent / ticket | Created | Parent rest notice | Last active | Durable outcome |
| --- | --- | --- | --- | --- | --- |
| `sess-73b6e67e-3a63` | `sess-ccce61ce-f49b` / THE-4792 | 03:29:26.191 | 03:29:45.685 | 03:35:14.217 | Claude Code, Fable 5.1 medium; exited rev 6; provider API error event; transcript has one user event |
| `sess-c53e3a12-52bc` | `sess-ccce61ce-f49b` / THE-4792 | 03:32:22.271 | 03:32:38.772 | 03:35:17.554 | Claude Code, Fable 5.1 medium; exited rev 6; transcript has one user event, no API error event |
| `sess-47d94ee5-25fb` | `sess-ccce61ce-f49b` / THE-4792 | 03:33:50.910 | 03:33:59.495 | 03:37:43.020 | Pi fallback, gpt-6.1-sol xhigh; 70 events/rev 387; parent received report at 03:36:35.993 |
| `sess-f5481746-0c15` | `sess-50cb3b0e-6d86` / THE-4562 | 03:31:11.061 | 03:31:33.096 | 03:37:53.809 | Claude Code, Fable 5.1 medium; exited rev 6; provider API error event; transcript has one user event |
| `sess-4c05fe84-d215` | `sess-50cb3b0e-6d86` / THE-4562 | 03:33:10.799 | 03:33:57.519 | 03:38:01.449 | Claude Code, Fable 5.1 medium; exited rev 6; provider API error event; transcript has one user event |
| `sess-ced7693e-90a0` | `sess-50cb3b0e-6d86` / THE-4562 | 03:34:33.520 | not found | 03:38:08.641 | Claude Code, Fable 5.1 medium; exited rev 6; transcript pointer has no resume session ID |

### Provider retry and archive timing

The provider error event includes a retry delay, so its next retry was due
within a second in each case. The remote durable archived entries do not store
an archive/kill timestamp. Each child's `lastActiveAt` is later than the first
retry due time:

| Child | Provider error | Retry due | Last active | Gap from retry due |
| --- | --- | --- | --- | --- |
| `sess-73b6e67e-3a63` | 03:34:04.687 | 03:34:05.246 (+559 ms) | 03:35:14.217 | 1m 08.971s |
| `sess-f5481746-0c15` | 03:35:47.089 | 03:35:47.696 (+607 ms) | 03:37:53.809 | 2m 06.113s |
| `sess-4c05fe84-d215` | 03:37:49.980 | 03:37:50.597 (+617 ms) | 03:38:01.449 | 10.852s |

The available state does not show a parent archive interrupting a child before
its first scheduled retry; each record advanced after that retry was due.
Exact archive/termination time cannot be compared with later retries, so we
cannot rule out a parent archive ending a longer retry sequence. This is a
timing correlation only, not evidence that an actual retry succeeded or that
archive caused the final exit. Parent transcript events reference child IDs
later, but do not durably identify an archive action or its completion time.

The early rest notices are evidence of an observed rest transition, not proof of
successful completion. The later Pi report demonstrates why the distinction
matters: a child can appear rested to the station and continue working. The
current authored projection deliberately clears a rest cycle when it sees the
lane work again, but it can still issue another rest notice on an interim
resting snapshot.

## What source confirms, and what it does not

In `examples/stations/brian/lib/worker-launch.ts`, a launch persists its
session ID after `sessions.spawn`; the launch-failure path is only used when no
session ID was acquired. A child that starts and then exits at its provider
belongs to the returned/rest lifecycle, not the pre-start launch-failure mail
path.

In `examples/stations/brian/lib/supervisor-mail.ts`, the supervisor scans
background entries whenever their session is at rest and `restNotifiedAt` is
unset. It treats any message from that child in the supervisor mailbox as a
report. A later working snapshot clears the rest cycle and permits a later
notice. `worker-projection.ts` considers a session at rest when it is not alive,
exited/failed, or idle with a positive revision. This supports an interim-rest
notification as a plausible explanation for the Pi notice, but does not prove
the exact state transition captured for this launch.

`resultFromTranscript` can identify the Pi adapter's structured `stopReason:
error` and classify it as failed. The retained Claude provider JSONL showed
provider API error events, but this retrospective did not inspect or reproduce
the station's public transcript projection for those exact records. It remains
unknown whether the station's transcript reader surfaced those provider errors
as failures or as ordinary rest. That is the highest-value gap to close in a
fixture test.

No evidence here establishes a lost initial launch prompt for five children;
the provider transcripts contain the one user event for four failed/uncertain
Claude attempts and the Pi run contains sustained work. The sixth Claude
transcript pointer is incomplete, so its prompt delivery remains unknown. No
evidence establishes missing auth environment as the cause. The connection
refusal is distinct from an HTTP auth rejection, but it does not identify the
network component at fault. The supervisor did send notices; whether a parent's
agent acted on them correctly is outside the durable metadata reviewed here.

## Related work and recommendations

- **WC-02, cross-context delegation**, remains the closest open research item
  for nested worker ownership, lifecycle and coordination. Add a bounded
  acceptance scenario for a child that briefly rests, resumes, then reports;
  ensure parent UI/mail does not imply completion on the interim rest.
- **WC-09, workflows on sub-workers**, is relevant to doing a child-specific
  task as a proper station-backed worker. Check its current implementation
  evidence before extending it; do not invent a Night-only daemon workflow.
- **CS-08, process reaping**, concerns descendants that escape the child
  process group. It does not explain these provider failures and is not a
  substitute for transcript/error classification.
- **CS-14, remote spawn waits**, is done and addressed the five-second remote
  stand deadline. These sessions acquired IDs, so that old timeout is not
  evidence of this incident's cause.
- **WC-11, tool call lost across restart**, concerns pending tool calls after
  daemon restart, not this observed pre-start/provider exit pattern.
- **WC-13, delegated request replay**, is done and addresses duplicate starts
  after a restart; no duplicate session from one request is established here.

Suggested scoped improvements for ticket triage (not filed here):

1. Preserve the provider terminal category and safe diagnostic code in the
   public transcript result for every shipped program. Add one adapter-level
   acceptance test with a provider API error before the first assistant turn;
   the Workers result and parent notice should say `failed` and retain a safe,
   actionable cause rather than suggesting successful completion.
2. Add a station-side test for `idle → running → idle` around a background
   worker's first turn. Keep the lane observable as active until a terminal
   event or explicit report is durable, or label interim rest notices as
   provisional and re-open them when work resumes. Test the Pi-style child
   report and duplicate/interim notice sequence with fake Tend records.
3. Ensure every durable child record has a resolvable transcript reference or
   an explicit diagnostic-unavailable result. Cover `sess-ced7693e-90a0`'s
   concrete evidence shape without copying its prompt or credentials.
4. For automated oversight, require a morning read to page through all roots,
   inspect the transcript and pending questions, and distinguish session
   process liveness from task completion. The existing Night report described
   started sessions but did not provide a useful morning report or working
   worker hops; this is an authored station capability, not core workflow logic.

## Day Workers feed and false Running labels

The separate deployment evidence in
`.scratch/night-source-recovery/deployment-gaps.md` records that Day's Workers
feed reached 2.07 MiB from 406 archived Workers carrying repeated briefs,
exceeding a 1 MiB read limit. The read failure made Day present stale
Starting/Running labels although live session transcripts were idle. This is
an observed read failure with stale lifecycle presentation, not evidence that
the agents were still running. Bound or page the public feed and show a visible
read failure instead of mapping missing data to no workers. Keep this in
authored station code. No existing issue located in the scoped ticket search
directly covers this feed-size failure; avoid conflating it with CS-08 or the
subworker supervision work.

## Global Bun invocation and packaged CLI compatibility

The earlier read-only failure came from this command, which selected global
Bun instead of the packaged runtime:

```sh
ssh dev-brian 'bun ~/.local/share/dev.michiadas.tend/active/daemon.mjs --cli sessions --station workers'
```

It returned: `tend: The board stream refused its snapshot: Gzip decoding is
unavailable.` Global Bun reports version `1.3.2`, below the repository's
`>=1.4.2` build/runtime floor. `tooling/build/build-sidecar.ts` enforces this
floor and CI/release workflows pin 1.4.2. This global-runtime invocation is
unsupported and cannot establish a deployed/package defect. A global `bun -e`
query showed `DecompressionStream` and `CompressionStream` undefined; that
does not describe the packaged runtime.

`active/runtime --version` refuses without an absolute daemon bundle path, but
its diagnostic identifies embedded Bun 1.4.2. The packaged command
`active/runtime active/daemon.mjs --cli health` succeeded. The generated
`state/program-adapters-v1/bin/tend` launcher executes that same packaged
runtime and daemon bundle. These checks establish the supported wrapper and
health path, but not that its board decoder works.

The source branch is still worth recording: `packages/protocol/src/stream-objects.ts:178`
selects the platform decoder only when global `DecompressionStream` exists;
`stream-objects.ts:245` refuses a gzip block if no decoder was supplied. The
snapshot stream contained a compressed block, but the available evidence does
not identify which peer encoded it. The final supported-runtime commands,
`active/runtime active/daemon.mjs --cli sessions --station workers` and
`state/program-adapters-v1/bin/tend sessions --station workers`, could not be
run: the `dev-brian` SSH path now requires interactive gcloud reauthentication.
I did not reauthenticate or retry. The packaged runtime's decoder capability
and session-list outcomes therefore remain unverified.

Existing coverage: `packages/protocol/src/stream-objects.test.ts` exercises
default codec paths under the workspace runtime, injects fake `gunzip` for
specific paths, and tests invalid encoding separately. It does not simulate a
missing global or prove behavior under Bun 1.4.2 specifically. Do not file a
missing-codec implementation ticket unless the supported packaged runtime or
generated adapter command also fails; the confirmed failure here is an
unsupported global-runtime invocation.

## Verification and limits

Read-only review only. The session-list gzip refusal used global Bun 1.3.2.
The packaged runtime health read succeeded. I used a bounded Python selector
over the existing state document and specific transcript metadata. The final
packaged session-list comparison is blocked by the SSH reauthentication
requirement; no reauthentication was attempted. No tests, launch retries,
archive operations, state/config edits, restarts, or live interventions were
made. Prompts, environment, URL query
values, and mailbox prose are omitted. The provider errors are safely
summarized as `ECONNREFUSED`, but the destination, proxy variable names,
network root cause, exact archive times, exact reason for each early rest
transition, and the cause of the incomplete sixth transcript reference remain
open.
