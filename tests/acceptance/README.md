# Acceptance world

Run `TEND_ACCEPTANCE=1 bun test tests/acceptance` with permission to bind local
Unix sockets. The conversation suite (`conversation.gate.ts`) is the gate's:
`bun run test:gate` runs it on every pull request, and it needs no variable. The suite starts real daemons, compiles installed station source,
persists real state, launches real processes, and uses real local Git repositories.
It does not require the installed Tend configuration, a private setup repository,
provider credentials, Pi, GitHub, or Linear.

## Dependencies and evidence

`WorldDependencies` supplies the runtime executable, Git executable, scenario
runner and server starter. Each world owns its temporary state, socket, service
data and repository. The terminal executes its declared launch verbatim.
`fixtures/services.ts` supplies external service responses through the public
examples' command-runner dependency. Clone, checkout, remote and status operations
execute real Git; service reads, successful clone completion and actual process
spawn have separate event records.

Planner installs byte-identical shipped source. Its wrapper uses public
action/loop functions with explicit service and launch dependencies. Checkout
scenarios use the owned station in `fixtures/checkout-station.ts`. Worker scenarios use the owned lifecycle station and a separately
declared JSONL protocol program. Typed nested scenarios travel as an explicit
action input and per-launch environment; goals contain only the work description.
The conversation suite retains its dedicated protocol peer and its existing
conversation behaviors.

Pending-intent seeding invokes the authored `admitPending` action. It writes
through the same LifecycleStore owner as delegation and reconciliation, then
prepares the real checkout without spawning. This avoids a second competing
writer during the restart scenario.

There are no PATH shims, process-global environment changes, Bun spies, module
mocks, private source copies, or terminal command rewriting. Test selection still
reads `TEND_ACCEPTANCE`; child launches receive explicit environment values.

## Preserved case map

The migrated world-backed cases and the separately integrated board-helper proof are mapped below. Historical run counts remain attached to their exact candidate records:

| File | Cases and retained outcomes |
| --- | --- |
| `lifecycle.test.ts` | **6:** three-deep archive order, actual PID death and clone removal with unrelated peer preserved; stopTree spares frontline and refuses agents; actual chmod reclamation refusal retains intent and succeeds on retry; restart preserves graph/IDs/mail/pending clone with exactly two supervisor resumes; move preserves lifecycle owner/clone and detaches/re-adopts; revive retains launch, session file and model. |
| `delegation.test.ts` | **5:** explicit role required; user admission yields an isolated root/card/clone; nested lanes preserve supervisor/root and multi-segment model/transcript; invalid model refuses before admission/spawn; shared lanes reuse one checkout and refused startup preserves shared evidence. |
| `collaboration.test.ts` | **4:** agent/user inspect equality; mailbox authorization and bidirectional exchange with a real timed park; report/rest/supervisor dismissal retains mail and removes clone; coordinator synthesizes two visible shared lanes without a hidden child. |
| `rest-notification.test.ts` | **3:** unreported background rest notifies once; report suppresses notice and revive resets its watermark; frontline rest never notifies. |
| `discovery.test.ts` | **5:** two discovery turns draw without starting sessions/clones; point-read precedes real clone and spawn, repeat reuses; closed PR refuses without clone; archive removes the real checkout and restore recreates it; installed public sources remain byte-identical. Wrapper-source assertions now describe explicit dependency wiring. |
| `conversation.gate.ts` (in the gate) | **12:** prompt/transcript/dialog/configure/info/abort/kill; restart/revive; station glance; socket streaming; conversation/terminal spawn union; archive/restore/revive; pi session import by copying a v3 JSONL over an archived conversation's file (resting read, revive, follow-up chained off the imported leaf — `docs/import-pi-session.md`); agent credential restrictions; the Provider menu's read decoded as the client decodes it, and a switch over `sessions.configure` (C1, C8); the whole surface once per shipped program. |
| `board-authoring.test.ts` | **1:** the kit's board helpers, imported from `tend/kit` by a station's own code, act through authored actions and preserve editable geometry; the station's catalogue lists the spread `boardActions`. |
| `spawn-from-shape.test.ts` | **1 (WB-01):** the shell's Delegate… prefill, driven through the lifecycle fixture's delegate action, spawns a session whose card stands on the shape in the spawn's own accept; the link survives a daemon restart; a link to a missing shape, board or session — or a taken shape — is refused speakably with nothing admitted or spawned and the drawing untouched. |
| `project-refs.test.ts` | **1:** a session spawned wearing a ticket and a project keeps both refs, the project once, through two user moves across three installed stations; a peer carrying the project finds it, through `sessions.peers` over the socket, standing in the station it was moved to. **2:** two sessions on a project mail each other with `sessions.send`; either reads both messages back through `sessions.mailAmong`, and mail from a session off the project is left out. |
| `world.test.ts` | **2:** injected server-start failure preserves outer process state and removes temporary root; cleanup still drains/removes state when an acquired owner fails. |
| `requests.test.ts` | **1 (SDK-08):** two installed stations speak only through a request: the asker's action opens it, `requests.list` over the socket answers it whole with its sender stamped, the daemon restarts on the same state, the request still stands, the answerer's ordinary loop settles it from `ctx.requests`, the asker's loop reads the outcome from `ctx.asked`, and a request to a station the daemon does not hold is refused speakably. |
| `files-actions-remote.test.ts` | **1:** the shipped `files` station's sources, declaring `ssh({ host })`, activate on a second owned sidecar daemon the world reads through its Unix socket (`openWorld({ peer })`); that daemon lists, reads, saves and reports the exact external conflict for its own configured root, refuses the local machine literal, an unconfigured root, a path outside the root and a forged session; the reading daemon hosts nothing for the desk and its action router (the sidecar's `createRemoteProcedureRouter`, wired by the world with a peer) forwards the same read and refusal to the owning daemon so the local socket answers with the peer's bytes; and the agent's reveal cue lands in the merged region draw the local renderer reads with the session's machine id carried honestly. This proves remote-daemon file custody, **not** SSH transport: no SSH host, tunnel or login is involved. |

`profile.test.ts` replaces the private-filename existence assertion with one real
Tend capability proof: authenticated catalogue, user-only action refusal, and
catalogue/action scope after moving the session. This does **not** establish Pi's
native tool list, native profile coexistence, provider inference, or live model
quality. Those remain separate opt-in verification work.

The lifecycle fixture contributes focused ownership regressions. Two file-authoring cases preserve exact excerpts through authored actions and apply real TypeScript/TSX completions with revision-checked saves. The historical 39-test isolated migration run below excluded the board-helper proof; it is not a count or verification result for the current delivery assembly.

## Migration verification, 2026-09-05

- Full directory: **38 pass, 0 fail, 292 assertions**, Bun 1.3.2, 68.19 seconds.
- After the final pending-admission ownership adjustment: lifecycle **6 pass,
  0 fail, 64 assertions**.
- Acceptance-only TypeScript, repository core/example TypeScript, and **315**
  dependency boundaries pass. Scoped whitespace checks pass.
- A source search found no remaining private setup references, old scenario
  markers, global environment writes, Bun replacements, or service PATH shims.

The initial retained Worker run exposed two fixture corrections: publish the
user message event while the scenario process is still running, and keep the
internal alive-observation map outside stable roster entries. Original transcript
and durable roster assertions remain in place.

Original tracked assertions are available at repository commit
`8380ab7faf381f5cba7854f9fb7783312e948e47`. The earlier integration evidence is in
`backlog/research/2026-09-05-integration-baseline.md`; no separate snapshot of the
pre-migration uncommitted tree was created. The board/world proof files and
lifecycle fixture already existed as uncommitted reviewed work before migration.

## Single cleanup and coordinator verification

One authorized Claude cleanup pass consolidated session types, process records,
wait helpers, and station installation recipes. Independent delta review found
no weakened assertions or outcome changes. The coordinator reran the complete
suite with packaged Bun **1.3.5: 38 pass, 0 fail, 292 assertions**, 73.35 seconds.
Log: `/private/tmp/tend-acceptance-final-pin-root.log`.

An earlier post-cleanup run failed while the hosting/pin producer and consumer
were being changed concurrently. After that API boundary was made coherent,
the complete rerun above cleared all 33 failures. Subsequent hosting changes
remain subject to their own final integration checks.

## Isolated migration candidate

The earlier 38-test results above describe the pre-assembly tree, including its separate board-helper proof. The isolated migration candidate excludes that dependent board-helper slice and includes two file-authoring cases. With Bun 1.3.5 and `TEND_ACCEPTANCE=1`, all **39 tests pass, zero failures, 319 assertions**, across 11 files (81.30 seconds). Log: `/private/tmp/tend-acceptance-harness-candidate-enabled.log`. All three repository TypeScript projects pass.

The real conversation peer exposed a queued follow-up stranded between the host's streaming observation and prompt submission. The host now always submits the declared follow-up behavior atomically with the prompt; an idle peer starts it immediately and an active peer queues it. A held-turn regression reproduced the failure before the correction and passes afterward. The final Pi RPC suite passes 13 cases (34 assertions), including abort queue retention and idle follow-up submission. No unrelated configuration edits are included.

After rebasing onto merged recovery commit `2c5da4a8`, the enabled suite again passed **39 tests, 319 assertions, zero failures** in 78.96 seconds. Log: `/private/tmp/tend-acceptance-harness-rebased-enabled.log`. All three TypeScript projects, 310 dependency boundaries, and desktop/mobile/sidecar builds also passed on that base.

Final plain Bun 1.3.5 suite on the same candidate: **3,297 pass, 67 opt-in skips, zero failures**, 16,088 assertions across 265 files (576.31 seconds). Log: `/private/tmp/tend-acceptance-harness-final-full-tests.log`. The separate enabled acceptance run above covers all applicable acceptance cases in this slice; other opt-in/platform-specific checks remain outside this proof. Independent Astra Medium review cleared the exact 44-path assembly (32 files and 12 deletions).
