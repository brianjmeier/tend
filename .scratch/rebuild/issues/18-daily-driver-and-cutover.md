# 18 — The daily driver and the cutover

Status: arc-g-complete-no-cutover
Blocked by: 16, 17
Plan: §13 (the daily driver), §12 (build id bump, upgrade handshake)

Version 0.1.0, the install ritual, and the one destructive act.

## What must be true

- Brian's copies of pr-babysitters / pr-reviewers / workers drive real
  work (archive holds their previous lives).
- Build id 0.1.0 in all three places (§12), bumped before install.
- Install ritual: quit → swap → open → health check; the handshake
  retires the installed 0.1.7 daemon through its salvaged paths.
- The cutover is a fresh start: delete `~/.config/tend/` whole;
  contexts written new from templates; state document begins empty;
  0.1.7's zellij universe wound down by hand, once.
- **Brian drives the cutover** — this ticket does not run without him.

## Arc G checkpoint — implementation complete, real smoke blocked (2026-08-06)

The newer Arc G brief supersedes this ticket's stale version, installation,
cutover, deletion, and legacy-retirement language for the current tranche. The
application remains **0.1.7**; this work did not access `~/.config/tend/`,
install or cut over Tend, terminate or delete legacy state, or change the
already-reviewed daily-driver product copy.

The non-destructive Pi launch path is implemented test-first and uncommitted.
At daemon startup, Tend atomically materializes its byte-exact tested Pi
extension and a private executable shim under the Tend state directory before
session process admission. Session launches keep their authored executable,
argv, and durable environment unchanged; only the runtime environment prepends
the private shim directory. The shim restores the author's PATH, removes its
one internal handoff variable, adds exactly one explicit Tend extension, and
execs Pi. Refusals cover symlink/file substitution, unsafe PATH forms, and
recursive PATH aliases. The absolute `/bin/sh` reviewer launch therefore stays
whole while a nested `pi` resolves through the Tend-owned shim.

The vertical REDs were observed for the missing materializer, inode churn on
unchanged restart, symlink write-through, absent session PATH overlay, leaked
cleanup capacity after PATH refusal, late daemon placement, wrapper PATH
canonicalization, and linked PATH recursion. All are GREEN. Fresh focused proof
is **107 / 0** tests with **358** expectations across `program-adapters`,
`session-host`, and `daemon-sidecar`; core TypeScript passes.

The bounded real-smoke attempts used unique temporary Tend/Pi roots, a real
Tend-owned zellij session, cwd `/Users/brianmeier/dev/michiadas`, injected Tend
authority, `--no-session`, an isolated `--session-dir`, no built-in tools or
ambient extensions/skills/prompts/themes, and a prompt requiring a real
`sessions.draw` Tend call. No attempt reached that tool call:

1. The sandbox run was refused at Unix-socket listen with `EPERM`, before a
   session existed, and self-cleaned.
2. The first approved unsandboxed run reached the temporary daemon, then the
   command/socket connection closed before it returned identifiers. Its unique
   roots were absent afterward; the Tend zellij audit found no newly created
   session and no matching process.
3. The instrumented run created Tend session `sess-06d71e57-6f80` and exact
   zellij terminal `tend-34131512-728f`; during agent-draw, the Bun HTTP canvas
   observer closed unexpectedly while the daemon remained alive. Targeted
   cleanup removed the exact session, terminal, wrapper, and unique root.
4. Replacing the observer with `curl --unix-socket` created Tend session
   `sess-a0d812e2-82c8` and terminal `tend-26eb50ad-2c39`; the proposed combined
   Ollama selector produced no draw or pane output before the hard 90-second
   bound. Targeted cleanup again removed the exact session, terminal, wrapper,
   and unique root.

CLI-only diagnosis then established the provider boundary without reading Pi
settings or auth files. Global Pi's model list advertised local/free
`ollama/gemma4:latest`, but the exact isolated command environment required by
the smoke listed only OpenAI models: Ollama was unavailable there both as a
combined model name and as an explicit provider. From that isolated list, the
cheapest current OpenAI model was `openai/gpt-5-nano`; its bounded probe stopped
immediately with an invalid-key **401**. No key material is recorded here.

Brian's decision is required:

- **A (recommended):** stop at the required auth/provider diagnosis and keep
  the approved only-explicit-Tend, no-ambient-extension authority boundary.
- **B:** allow global Pi's ambient extension/config environment so the local
  Ollama provider is visible, weakening that authority boundary for the smoke.

All Arc G temporary Tend/Pi roots are absent. Exact post-checks found neither
`tend-34131512-728f` nor `tend-26eb50ad-2c39`. No model call will be made while
this decision is pending. No stage, commit, push, install, cutover, version,
interface, product-copy, or unrelated `HANDOFF.md` read/write action occurred.

## Arc G Brian decision and single-attempt smoke stop (2026-08-06)

Brian superseded the A/B blocker: the real devbox smoke is intended to use the
normal ambient Pi setup, Tend's one exact explicit extension, model
`gpt-5.6-luna`, and thinking off. `PI_CODING_AGENT_DIR` must not be isolated;
ambient devbox extensions/configuration remain available, while Tend and Pi
session state stay inside the smoke's unique temporary root.

The existing private-placement implementation was independently audited without
a source/test repair. Its fresh focused gate remains **107 / 0** with **358**
expectations; core TypeScript and base-relative diff hygiene pass. The carried
sidecar/Linux daemon was rebuilt from these exact bytes, and the generated
artifact gate passes **6 / 0** with 13 expectations.

The one authorized remote-agent attempt used unique root
`/tmp/tend-arc-g-smoke-32d2849a2423`. Preflight proved canonical
`brian_theoai_ai@dev-brian`, executable Pi at the approved absolute path, tmux
3.4, and cloned `git@github.com:brianjmeier/michiadas.git` on `main` at exact
HEAD `00d531c4438b2362048105300831ce47ee39b31b`. It then stopped locally before
gateway provisioning: the harness supplied a synthetic sync fingerprint while
the production snapshot collector requires the exact collected whole
fingerprint, so the coordinator refused the transfer before creating a Tend
daemon, Tend session, tmux session, or model call. There is therefore no marker
draw to claim.

The initial cleanup call was itself locally refused because its optional tmux
identity was represented by an empty SSH argv word. Cleanup-only corrected that
to an explicit sentinel and removed the exact unique root; its final absence was
verified. No Tend remote root, daemon lock, session id, or tmux id ever existed
for this attempt. The fresh harness now derives the real collected fingerprint,
uses the nonempty cleanup sentinel, retains the exact 120-second model bound,
and parses without execution at
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`df3aa5df7be8e98ffd84eaa8458152674e5d08d783bd20a9ea6ab0ee006a9b56`.

The explicit one-attempt bound forbids a rerun in this tranche. Arc G's code
implementation remains green, but completion now requires a separately
authorized fresh real smoke using the corrected harness. No configuration file
was inspected or changed; no dependency was installed; no existing checkout,
legacy Tend identity, version/interface/copy/UI, install/cutover, stage, commit,
push, or unrelated `HANDOFF.md` action occurred.

## Arc G harness safety repair awaiting independent review (2026-08-06)

The first independent review of the corrected real-agent smoke harness returned
**NO-GO — 3 MUST / 2 SHOULD**. It found that cleanup authority preceded an
atomic ownership claim, a lost spawn response could strand an unidentified
tmux/Pi session, the advertised 120-second limit began too late, card evidence
used a substring rather than exact fields, and cleanup did not explicitly prove
the provision lock and its matching holder absent. The signed review remains at
`/private/tmp/tend-arc-g-smoke-harness-review.md`, SHA-256
`7ded54a0662418d9488047165fc9fbd8a0a532bf086186c97ea1334b480cc671`.

All five findings are now repaired in the local harness. Each run atomically
creates an owner-only receipt containing the random token plus exact root and
receipt device/inode identities; partial preparation self-cleans only after
exact reproof. A pre-spawn tmux inventory and nonce-bearing Pi argv/session
directory support fail-closed response-loss recovery through exact new-session,
pane cwd, full argv, process-tree, and post-kill absence checks. Ambiguous
recovery preserves the remote root. One deadline now starts immediately before
spawn and governs spawn, fact observation, attach, marker verification, and the
transition into teardown. The merged agent slot must contain the exact marker
title and active tone. After coordinator stop, deletion requires exact ownership
plus absence of `provision.lock`, its matching tokenized holder, the claimed
tmux session, all nonce-bearing processes, and the exact daemon identity.

The simplification pass removed obsolete cleanup state and retained the two
standalone recovery/cleanup proof programs deliberately: their explicit,
fail-closed command boundaries are easier to audit than generated shared shell.
All eight remote calls reject empty or NUL-bearing argv before execution.

The repaired harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`498c68f02ff8c8315ba614fba05d13d5ac97eb56f7aee5af54621c5dd58a1dd1`.
Its helper and all seven embedded-shell syntax self-tests pass; strict harness
and core TypeScript pass; all six repair-matrix checks pass. A write-free Bun
bundle succeeds with zero diagnostics at 210,640 bytes, SHA-256
`2d7d5b774a85f899483b73fd71a2927624b0a9d87233596c23bee69835cc9b46`.

Status: **repair complete, awaiting a fresh independent 0 MUST / 0 SHOULD
review**. This repair performed no SSH, remote execution, model call, remote
mutation, production/test edit, dependency install, stage, commit, push,
installation, cutover, or unrelated `HANDOFF.md` read/write action.

## Arc G final two-MUST harness repair awaiting rereview (2026-08-06)

The fresh review of harness
`498c68f02ff8c8315ba614fba05d13d5ac97eb56f7aee5af54621c5dd58a1dd1`
returned **NO-GO — exactly 2 MUST / 0 SHOULD**. Its signed report is
`/private/tmp/tend-arc-g-smoke-harness-final-review.md`, SHA-256
`ffe8b9a8d0f3769da3986463abfaacf33ae027a6f1f633b4526ffe8b10834b2a`.
The remaining findings were two cleanup-authority windows during partial root
preparation and a non-adjacent final ownership proof before recursive removal.

Preparation now builds the owner-only receipt in a private staging directory
before publishing the root. The receipt transaction retains its exact open-file
identity through validation; an ordinary failure while it is incomplete removes
only that exact file, and the outer trap then removes only an empty staging
directory. A validated receipt binds the random token to the exact root and
receipt device/inode identities before an atomic no-clobber publication. Partial
cleanup removes an empty directory or an exactly validated receipt-only claim
non-recursively; recursive cleanup remains unavailable until the complete claim
has been published and revalidated. Foreign content or directory substitution
is preserved fail-closed.

The final cleanup now performs child-ownership, provision-lock/holder, and
nonce-process scans first, then repeats the complete owner/token/type/mode/
device/inode proof directly before `rm -r` in the same remote program. No scan
or other remote operation intervenes between that proof and removal.

Local fault injection covers before-root, empty-root, open-receipt,
validated-receipt-only, and published-complete-claim failures, plus fail-closed
foreign content and root substitution. Helper and all seven embedded `sh -n`
checks pass; strict harness TypeScript and core TypeScript pass; the expanded
repair matrix passes **8 / 8**. Write-free Bun bundling succeeds with zero
diagnostics at 218,576 bytes, SHA-256
`5cf4dd301c44a8c6fc6d965fee48efd8098426b30ac8d223a3e77b1edb27810e`.

The frozen repaired harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`2f053b35f075c86e3d9a45ee1c1dc5a8978421be680ccbca17b985d7c8c2b2fe`.
Status: **awaiting another fresh independent 0 MUST / 0 SHOULD review**. No
SSH, remote command, model call, remote mutation, production/test edit,
dependency install, stage, commit, push, installation, cutover, or unrelated
`HANDOFF.md` read/write action occurred.

## Arc G unpublished-stage recovery evidence repair (2026-08-06)

The second final rereview of harness
`2f053b35f075c86e3d9a45ee1c1dc5a8978421be680ccbca17b985d7c8c2b2fe`
returned **NO-GO — exactly 1 MUST / 0 SHOULD**. Its signed report is
`/private/tmp/tend-arc-g-smoke-harness-second-final-review.md`, SHA-256
`f914ee6377f8354edba035ac53ef8112077c73b7f94359b295f505a1f2ccb2fe`.
All code-level cleanup repairs passed; the remaining finding was that an
accepted crash-only unpublished stage residual was not logged by its exact
token-bearing path for manual recovery.

The harness now derives `remoteClaimStage` locally as
`${remoteRoot}.claim-${ownershipToken}`, proves it
is nonempty and NUL-free, and self-tests that it exactly matches the remote
prepare program's `stage="$root.claim-$token"` derivation. The preflight record
emits that exact path before the prepare call. It is informational recovery
evidence only: the value has no reference after prepare begins, is not passed in
remote argv, and does not participate in evidence or deletion authority.

The full local gate remains green: helper/fault-injection tests, all seven
embedded `sh -n` programs, strict harness and core TypeScript, and the expanded
**9 / 9** static matrix pass. Write-free Bun bundling succeeds with zero
diagnostics at 218,928 bytes, SHA-256
`f2b1d0d626576c863caa47e045b5b16befdc2bb5ee494f1f5a3c01726c3836a2`.

The frozen harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`066af8d9e78c983fadb821ff0129dca1dc3c07b24e36468be29cd08db6cb2571`.
Status: **awaiting one more fresh independent 0 MUST / 0 SHOULD review**. No
SSH, remote command, model call, remote mutation, cleanup-authority change,
production/test edit, dependency install, stage, commit, push, installation,
cutover, or unrelated `HANDOFF.md` read/write action occurred.

## Arc G nested daemon-root diagnosis and repair (2026-08-06)

After the third independent harness review returned **GO — 0 MUST / 0 SHOULD**
for harness
`066af8d9e78c983fadb821ff0129dca1dc3c07b24e36468be29cd08db6cb2571`
(signed report SHA-256
`0610d927244cb8d4672c8ca832647aac14594317adfd76d9e668ba3809a6989d`),
the one authorized smoke attempt used exact root
`/tmp/tend-arc-g-smoke-b833bc3f9734`, unpublished claim stage
`/tmp/tend-arc-g-smoke-b833bc3f9734.claim-fed3b35a733e42c2add49f248a6cd338`,
and marker `ARC_G_SMOKE_B833BC3F9734`.

The coordinator emitted `reconnecting` and then `ready`, but all three awaited
sync attempts resolved without producing a client; the harness stopped at its
line-1251 assertion, `the remote context did not become routable`. No Tend
session, tmux session, Pi process, model call, or marker draw occurred. It then
ran `coordinator-stop` and exact remote cleanup with no cleanup failure, and
exact root nonexistence was proved. The attempt was not retried.

Diagnosis goal `019fd919-4ee7-73e3-adc7-d4fe74773989` proved this was a harness
contract defect, not a Tend product failure. The harness supplied nested daemon
root `${remoteRoot}/tend`, but the production provisioner accepts only one flat
`/tmp/tend-*` path component. A local production-seam reproduction therefore
rejected the nested value after only Linux, architecture, UID, and read-only
preflight checks—before prepared-directory inspection, transaction locking,
artifact reads/uploads, daemon start, forwarding, sync, or activation. The
flat value advanced through grammar validation to prepared-directory
inspection. The unchanged reproduction is
`/private/tmp/tend-arc-g-nested-root-repro.ts`, SHA-256
`10d1569abac5b8cc1d42e0805119bf565df3d643f6a3509b9af7f9624d37393f`.

The test-first repair changes only the harness contract:
`remoteTendRoot = remoteRoot`, with cleanup requiring exact
`tend_root == root`. Harness self-tests pin that equality, the production flat
root grammar, and absence of the old nested relationship. This same-root design
is also safer: the existing token and exact root/receipt identities authorize
every daemon byte without introducing a second root or cleanup claim.

The reuse, quality, and efficiency simplification passes retained the explicit
`remoteTendRoot` alias because it makes the production seam auditable; inlining
it would save no work and obscure the corrected contract. Fresh gates pass:
helper/fault tests and all seven embedded shell syntax checks, strict harness
and core TypeScript, the expanded **10 / 10** static matrix, and **92 / 0**
focused provisioner/adversarial/coordinator tests with 495 expectations. The
focused suite's first sandboxed run was **91 / 1** only because the sandbox
refused its local Unix-socket listen with `EPERM`; its approved local rerun
passed completely and used mocks, not SSH. Two write-free bundles are
byte-identical at 219,172 bytes, SHA-256
`442587ce4d97c87ced338a6cf17c0d98137713e5a7ad9bc19d7f086b926b2924`.

The frozen repaired harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`f7a8e8c163d7573cb9422aeda883f6b2e91c4196b23853ec5416a37022d76d8c`.
Status: **repair complete, no retry, awaiting fresh independent safety review**.
This repair performed no SSH, remote command, model call, remote mutation,
production/test edit, dependency install, stage, commit, push, installation,
cutover, or unrelated `HANDOFF.md` read/write action.

## Arc G Pi callable/schema contract diagnosis and repair (2026-08-06)

The next single authorized smoke attempt used exact root
`/tmp/tend-arc-g-smoke-dcab29c37787`, unpublished claim stage
`/tmp/tend-arc-g-smoke-dcab29c37787.claim-ba0a4ad030674598ae68918ea94766fe`,
and Tend session `sess-30a9d39b-a63b`. The ambient devbox Pi and Luna turn ran,
and Pi's exact `agent_end` notification proved the turn completed, but the
bounded output contained only that `agent_end` event and no matching agent
card appeared. At the absolute 120-second bound the harness used the public
session kill, then exact cleanup removed the claimed root and unpublished stage.
There was no retry.

Diagnosis separated the already-correct launch path from the prompt contract.
The argv, tmux, private shim, Pi CLI, ambient configuration, and completion
signal were correct. The prompt instead named the UI procedure label
`sessions.draw` and supplied an unwrapped card. Pi registers the callable as
`tend_sessions_draw_607b0e64d10a83b71b3260246e41b688`; its agent-facing
schema requires exact input `{"card": ...}` and disallows additional top-level
properties.

Strict test-first repair began from frozen harness SHA-256
`f7a8e8c163d7573cb9422aeda883f6b2e91c4196b23853ec5416a37022d76d8c`.
RED imported the real `piToolNameFor` and `tendToolInputSchema` helpers and
pinned five failures: neither production helper was used, the draw input lacked
the `card` wrapper, the prompt did not name the exact callable or input, the Pi
argv lacked JSON output mode, and both remote full-argv proofs lacked that mode.

GREEN now derives the callable with `piToolNameFor("sessions.draw")`, checks
the exact agent schema with `tendToolInputSchema("sessions.draw", ["id"])`,
constructs one `drawInput = { card: { title: marker, tone: "active" } }`, and
constructs one exact prompt from those values. The launch includes
`--print --mode json`; recovery and cleanup receive the same derived tool name
and prompt and prove the complete argv byte-for-byte. Local `pi --help`
confirmed that `--mode` accepts `json` and that `--print` is non-interactive;
that parser check started no model.

The required reuse, quality, and efficiency simplification lenses made no
further edit. The production helpers are the reusable source of truth; the one
input and prompt remove drift among launch and teardown custody; the explicit
recovery and cleanup programs retain their independently auditable fail-closed
boundaries; and the repair adds no remote call, process, scan, or retry.

Fresh non-remote verification passes: helper/fault/interference tests and
`sh -n` for all seven embedded programs; strict standalone harness TypeScript;
repository `check-types:core`; the expanded **11 / 11** static contract/safety
matrix; and **166 / 0** focused Pi adapter, schema, source-placement, terminal,
and session-host tests with **492** expectations. The focused suite's first
restricted run was **165 / 1** solely because the sandbox refused the real
tmux test's private local Unix socket; the identical local-permission rerun
passed and used neither SSH nor a remote target. Two write-free bundles are
byte-identical at **236,358 bytes**, SHA-256
`f2c2881562896707b50202c0fa67b437bd551677e309537fa5488d5b5ec9aa6b`.

The repaired harness is frozen at
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`d3840620018e2f11af2182057ec526823a8e1ed70b739a9b473ec979f4742f20`,
**1,577 lines / 50,902 bytes**. Status: **repair complete, no retry, awaiting
fresh independent safety review**. This repair performed no SSH, remote
command, model call, remote mutation, production/test edit, configuration
inspection or mutation, dependency install, stage, commit, push, installation,
cutover, or unrelated `HANDOFF.md` read/write action.

## Arc G frozen-smoke permission review stop (2026-08-06)

The independent Pi-contract safety review passed all local pins for frozen
harness SHA-256
`d3840620018e2f11af2182057ec526823a8e1ed70b739a9b473ec979f4742f20`.
Its signed report is
`/private/tmp/tend-arc-g-smoke-harness-pi-contract-final-review.md`, SHA-256
`642589d101075fc979783e2260c7614eccd57b98b05beeb982f59d9432524f8c`.
The deterministic write-free bundle remains **236,358 bytes**, SHA-256
`f2c2881562896707b50202c0fa67b437bd551677e309537fa5488d5b5ec9aa6b`.
The then-current exact eight-path diff was
`75cbc816ad15ad19783a2c0b098289c590c3eb0226febad3e606d9886140c77c`;
HEAD remained `2b6275ff2cad987e4bda3084aa3557fd7236335f`, the index was empty, and the
same eight tracked paths were modified.

The requested execution stopped at permission review before `CreateProcess`.
A fresh explicit user message must approve the exact `dev-brian` SSH smoke and
its receipt-bound cleanup. Therefore no SSH command ran and no remote root,
session, Pi process, model turn, marker, or cleanup identity existed. The
authorized attempt was not consumed. There was no workaround or retry. Status:
**awaiting explicit approval for that exact smoke and cleanup**.

## Arc G credential-publication race — repaired and independently clean (2026-08-06)

Brian approved one fresh ambient-Pi attempt. It used exact root
`/tmp/tend-arc-g-smoke-1b45a505776a`, marker
`ARC_G_SMOKE_1B45A505776A`, Tend session `sess-d1248b03-6618`, model
`gpt-5.6-luna`, and thinking off. The prompt requested the exact callable
`tend_sessions_draw_607b0e64d10a83b71b3260246e41b688` with exact input
`{"card":{"title":"ARC_G_SMOKE_1B45A505776A","tone":"active"}}`.
The ambient Pi turn instead attempted `mcp`, which returned `tool_not_found`;
no matching card or marker appeared. The public session kill succeeded, the
receipt-bound cleanup succeeded, and exact post-check proved the unique root
absent. There was no retry.

Five controlled spawn/revive reproductions then proved a production race.
SessionHost placed the freshly minted credential in the child launch before
the session existed in the durable state document. Pi's `session_start` hook
immediately calls plain `tools {}` once; the daemon therefore rejected a valid
starting credential, and Pi did not retry discovery. This explains why the
requested Tend callable was absent even though the later session record was
healthy.

The repair adds one internal, non-serialized starting-identity registry and an
always-resolving publication barrier. SessionHost registers the exact session
and context before terminal handoff for both spawn and revive. Only an exact
plain `tools {}` discovery may use that provisional identity. Nonempty or
malformed discovery, every mutation, and every invocation/retain/acknowledge
envelope wait for publication and then re-resolve the durable document;
publication failure is the existing invalid-credential refusal and creates no
invocation residue. Durable replay order and the public wire/SDK remain
unchanged.

Startup and shutdown share a checked two-phase state machine. Adapter/start
failure settles the result-phase entry; successful persistence publishes the
durable document before settling a committing entry; refused writes and CAS
loss settle before orphan retirement. Stop invalidates and retires only
result-phase starts. A start already in commit remains behind the writer
barrier, while a result attempting to cross into commit after stop removed its
entry is strictly refused and retired. This prevents both false invalidation of
a token that later commits and publication of a token whose barrier already
reported failure.

RED/GREEN coverage pins spawn and revive discovery, adapter and writer failure,
plain discovery, malformed discovery, mutations, invocation/retain/acknowledge,
no-residue publication failure, result-phase parallel stop, committing-phase
parallel stop, and the exact stop/poll/retirement interleaving. Timing guesses
were removed: tests observe the pending resolver and explicit lifecycle gates.
The simplification pass retained one shared terminal-start helper and two
narrow daemon authorization helpers because provisional discovery and durable
invocation have different authority. The final independent review returned
**Phase 1: 0 MUST / 0 SHOULD; Phase 2: 0 MUST / 0 SHOULD**.

Fresh proof from the final bytes is **236 / 0** tests with **1,405** expectations
across the eight affected and adjacent suites; focused SessionHost publication
is **4 / 0** with 21 expectations, focused authorization is **10 / 0** with 36
expectations, and full core/UI/examples TypeScript passes. Two sidecar builds
were byte-identical: native daemon **60,100,080 bytes**
(`71aa6a4529071567a323b224b7650ed93d16e0548cc1baf1dee18b15411cbdba`),
compressed Linux runtime **40,044,453 bytes**
(`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`),
and Linux daemon bundle **217,876 bytes**
(`bc45a8be0442eb689e651a8a987cc72e3e42d2066d250463ae6bc3a0dfb7f8fa`).
The generated-artifact gate passes **6 / 0** with 13 expectations.

Status: **credential-publication repair complete and independently clean;
awaiting fresh explicit approval before any post-repair real smoke**. After the
authorized attempt's exact cleanup, this diagnosis/repair phase performed no
SSH, remote command, model call, remote mutation, configuration access,
dependency install, stage, commit, push, installation, cutover, or unrelated
`HANDOFF.md` read/write action.

## Open question — Pi tool discovery shape (deferred, non-blocking)

After Arc G, compare three internal adapter shapes before a later architecture
change:

1. **Keep eager native Tend tool registration.** Every scoped tool retains a
   first-class typed schema and direct model-visible name, which should make
   correct tool selection most reliable once discovery succeeds. The tradeoff
   is a startup dependency on scoped discovery, plus refresh and re-registration
   whenever a session's context changes.
2. **Register one stable Tend meta-tool, then discover and invoke on demand.**
   Startup no longer depends on fetching the dynamic tool set, and context
   scope can be resolved afresh for each use. The tradeoff is that individual
   Tend schemas are no longer first-class model tools: selection and validation
   move behind an extra discovery/invocation step, which may reduce tool-choice
   reliability.
3. **Register agent-safe tools statically and discover context commands
   dynamically.** Self-scoped operations such as card draw and self-kill stay
   typed and available without dynamic startup discovery, while context command
   schemas remain first-class after discovery. The tradeoff is a split tool
   lifecycle: context moves still require command refresh, and the adapter must
   keep static and dynamic registration rules coherent.

This question is explicitly deferred and does not block Arc G. The current
eager native registration interface, authorization rules, and smoke behavior
remain unchanged.

## Arc G post-repair smoke and native-registration diagnosis (2026-08-06)

Brian authorized one post-repair attempt. It used exact root
`/tmp/tend-arc-g-smoke-c698c7d60498`, unpublished claim stage
`/tmp/tend-arc-g-smoke-c698c7d60498.claim-fe7ef0fd7d854efea8a2813757acf1b0`,
marker `ARC_G_SMOKE_C698C7D60498`, Tend session `sess-9329b4d6-c821`, ambient
devbox Pi, model `gpt-5.6-luna`, and thinking off. Provisioning reached ready
and Luna was admitted. The model attempted ambient `mcp` with the exact Tend
callable name and draw input; `mcp` returned `tool_not_found`, no exact card
appeared, and the 120-second deadline expired. The harness then killed the
public Tend session and completed its receipt-bound cleanup without a cleanup
failure. There was no retry.

That result proves the credential-publication repair is clean under the real
launch, but it does not by itself prove whether the native tool failed to
register or the model ignored an available native tool: ambient `mcp` searches
MCP tools, not Pi's complete native registry. A model-free local reproduction
with real Pi 0.65.2, the exact Tend extension, a fake Unix-socket daemon, and a
later registry probe completed the authenticated canvas/discovery requests and
found the hashed draw tool in both `getAllTools()` and `getActiveTools()`.
Together with byte-exact artifact/materializer tests, this falsifies stale
artifacts, shim omission, generic TypeScript loading, argv order, schema
conversion, registration, and activation as local causes.

Pi catches extension `session_start` errors and continues the model. The failed
smoke retained only the final 16 KiB of merged output, while Pi prints those
startup errors near the beginning, so the decisive evidence may have been
discarded. The diagnostic harness now records the resolved Pi shim, the
underlying devbox Pi version, and a private post-Tend probe's filtered
`getAllTools()` / `getActiveTools()` Tend names immediately after Tend's
`session_start` handler and again before agent start. Failure
evidence retains either the complete 48 KiB output or bounded 24 KiB head and
tail. The probe lives only inside the unique receipt-owned smoke root, contains
no authority, and is covered by the existing exact cleanup.

The diagnostic harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`45635c1f8110f3aec1481adff050886241742c69af422d39c6842a21015d999d`,
**1,732 lines / 56,283 bytes**. Its helper, fault-injection, probe-install, and
eight embedded
shell syntax self-tests pass; standalone strict TypeScript and write-free Bun
bundling pass. The exact-SHA simplification rereview is clean, including a live
49,152-byte growth-bound check. The independent adversarial review returned
**0 MUST / 0 SHOULD** and confirmed exactly one model spawn with no retry.
Status: **diagnostic harness independently clean; no further remote/model
attempt has been made or authorized**. No production interface/source/test,
configuration/auth, install/cutover, stage, commit, push, or unrelated
`HANDOFF.md` action occurred during diagnosis.

## Arc G decisive smoke — tmux replaced the shim PATH (2026-08-06)

Brian authorized one diagnostic attempt with `gpt-5.6-terra` and Pi thinking
`medium`. Exact root `/tmp/tend-arc-g-smoke-41f7bf484be2`, claim stage
`/tmp/tend-arc-g-smoke-41f7bf484be2.claim-cb294c879ad445d4bd201c73b1c42e4d`,
marker `ARC_G_SMOKE_41F7BF484BE2`, and Tend session `sess-d8d8e259-7290`
reached ready on the devbox. The actual ambient Pi was **0.80.3**.

The diagnostic was decisive. `command -v pi` inside the authored `/bin/sh`
resolved `/home/brian_theoai_ai/.npm-global/bin/pi`, not Tend's materialized
private shim. The explicit probe loaded, but both its immediate post-Tend and
pre-agent registry snapshots reported `all: []` and `active: []` for Tend
names. Terra consequently attempted ambient `mcp`; no card appeared. The model
was not the cause and the attempt was not retried.

Source and the exact deployed daemon bundle prove every upstream seam is
correct: adapters materialize before admission, `programAdapterBinDirectory`
reaches SessionHost, the runtime launch prepends the shim and pins
`TEND_PI_PARENT_PATH`, and tmux receives both as repeated `-e NAME=value`
arguments. The shipped tmux command omits `new-session -E`. Without `-E`, tmux
applies its `update-environment` list and may replace the explicit session PATH
from the client environment. That exactly predicts the smoke while leaving
`TEND_PI_PARENT_PATH` intact.

A behavior-first real-tmux RED now configures a unique private server with
`update-environment=PATH`, passes both explicit values through the production
adapter, and inspects the spawned shell. All setup and argv assertions pass;
the child receives `/opt/homebrew/bin` instead of
`/tend/program-adapters:/agent/bin`, while `/agent/bin` survives as the parent
path. This is the missing cross-tmux regression; no production fix has been
written pending Brian's TDD choice.

The initial receipt cleanup stopped before daemon teardown while the killed Pi
process was still exiting. A read-only audit then proved the exact receipt,
root/receipt inode identities, absent tmux session, and the sole remaining
daemon's lock PID, UID, executable, complete argv, socket, contexts directory,
and machine ID. Receipt-bound cleanup terminated only that daemon, removed only
the exact root, and a final check proved the root absent. The temporary cleanup
programs were removed. No retry, configuration/auth access, installation,
cutover, stage, commit, push, or `HANDOFF.md` action occurred.

## tmux initial-pane environment ordering (2026-08-06)

The approved minimal `new-session -E` repair was tested and falsified on tmux
3.6a. With `-E` plus explicit `-e PATH=/launch` and
`-e TEND_PI_PARENT_PATH=/parent`, the resulting session environment stores
`PATH=/launch`, but the initial pane has already inherited the tmux client PATH.
The production edit was reverted and the behavior-level RED retained.

Next repair choice:

1. **Reuse the owner-private environment wrapper (recommended).** Generalize
   the already-audited zellij wrapper seam and launch it as tmux's initial pane.
   This keeps one create command, gives both multiplexers the same environment
   custody/lifecycle, and keeps credentials out of tmux argv/session metadata.
2. **Create, configure, and respawn.** Start a private placeholder pane, write
   the session environment, then replace the pane with the authored command.
   This avoids an environment file, but adds several failure/retirement seams,
   exposes values in tmux command argv, and creates transient process state.

Brian approved option 1. Status: **shared-wrapper repair in progress from the
verified real-tmux RED; no artifact build or smoke may run before that test and
the adjacent terminal suite are green**. After a green tmux smoke, run the same
proof once more with zellij, Brian's daily driver.

The shared-wrapper implementation is now green. tmux's initial pane receives
the authored PATH through the private wrapper even when `update-environment`
contains PATH, while the launch environment is absent from tmux argv and
session metadata. The full terminal suite is **48 / 0**, its dependent
SessionHost/adapter/Pi matrix is **109 / 0**, and core TypeScript plus diff
checks pass. Status: **awaiting independent post-implementation review before
artifact rebuild and the authorized tmux-then-zellij smoke sequence**.

Final independent review and the test-only simplification delta are both clean
at **0 MUST / 0 SHOULD**. The repository suite is **1,168 / 0**. Two artifact
builds produced identical native, runtime, and Linux-bundle bytes; the Linux
bundle is **218,533 bytes** with SHA-256
`780fead2d01d910896e5524c4d38a3ccef211787edb41c1166352d10bd99a1b1`.
Status: **artifact gate complete; next action is the single reviewed tmux smoke,
followed only on green by the equivalent zellij smoke**.

The tmux product proof succeeded on marker `ARC_G_SMOKE_75F2125C507B`: Terra
medium used the ambient devbox Pi, Tend's native tool was registered, and the
exact card appeared. The harness still exited red because a nonce process
outlived its 10-second final cleanup drain; it stopped before daemon teardown.
Receipt-bound recovery later proved the session/wrapper/process state, removed
only the exact daemon/root, and proved the root absent. Status: **repair the
bounded cleanup drain and obtain one wholly clean tmux harness exit before any
zellij smoke**.

## Arc G complete — tmux and zellij daily-driver proof (2026-08-07)

The cleanup-drain investigation exposed two product boundaries beyond the
harness. Remote login commands now use one positional `/bin/sh -lc 'exec "$@"'`
wrapper, so attach and daemon startup receive the devbox's login PATH/config
without interpolating hostile argv. A failed daemon start captures one PID and
may retire it only while `/proc` proves the exact pre-`exec` login launcher or
the exact post-`exec` Tend runtime, with UID, executable, and complete NUL argv
revalidated before TERM and again before KILL. Bare, malformed, changed, and
near-match identities are refused. Health failure remains the primary error;
cleanup failure is secondary through the shared failure seam.

The final SSH/provisioner boundary passes **114 / 0** with **534** expectations.
The complete repository suite passes **1,179 / 0** with **5,086** expectations
across 70 files; core, UI, and examples TypeScript pass; the production UI
build passes with only its existing large-chunk advisory; Rust passes **63 / 0**
and `cargo check --locked` is clean. Two consecutive artifact builds were
byte-identical:

- native macOS daemon: **60,100,080 bytes**, SHA-256
  `f7a6391d12a1fc95d906240ffd7eae733c0440c71f1ee40741b2098647573ad4`;
- cached Linux/x64 Bun runtime gzip: **40,044,453 bytes**, SHA-256
  `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
- Linux daemon bundle: **221,591 bytes**, SHA-256
  `87c359bf7adca2431a3c9b53534f39a665db9f82a92fa55561331402f9455d45`.

The final reviewed harness is
`/private/tmp/tend-arc-g-remote-agent-smoke.ts`, SHA-256
`26b3af2bbb1ae1a7930c4640658cae680c6cc9cee2aab09d596c25a64772662b`.
Its terminal modes share every artifact, repository, provisioning, retained
spawn, card-evidence, public-kill, daemon, and cleanup path; only the shipped
terminal adapter and exact attach/absence contract differ. Both local terminal
self-tests and strict standalone TypeScript pass, and both independent final
reviews returned **0 MUST / 0 SHOULD / 0 NICE**.

The tmux smoke is wholly green on exact michiadas snapshot
`9b5af486a58355e909fee0046b2022408b32fd63`. It discovered tmux 3.4 from the
devbox login environment, made exactly one ambient Pi call with
`gpt-5.6-terra` / medium, verified exact card marker
`ARC_G_SMOKE_6803033DFD9A`, exercised public session kill and coordinator stop,
and ended with exact remote state `clean`.

The equivalent zellij smoke is also wholly green on that same snapshot. Because
the monorepo advanced between runs, preparation freshly observed current main
`edd4c41b6aa98a9ad0a409e5eff71b81541e959d`, bound that value to fetched
`FETCH_HEAD`, proved the tmux snapshot remained its ancestor, and still checked
out the exact tmux snapshot. It discovered zellij 0.44.1 from the same login
environment, made exactly one Terra-medium call, verified exact marker
`ARC_G_SMOKE_D30335BC3622` in Tend session `sess-5ee0a850-3b24` and terminal
session `tend-c4792f79-b4ec`, exercised public kill and coordinator stop, and
ended with exact remote root `/tmp/tend-arc-g-smoke-d30335bc3622` absent and
state `clean`.

Neither run installed a terminal, read or changed terminal configuration, or
changed Pi configuration/auth. No `~/.config/tend/` access, legacy retirement,
install, cutover, version bump, stage, commit, or push occurred. The stale
destructive-cutover language at the top of this historical ticket remains
superseded: Arc G's daily-driver product and proof are complete at version
**0.1.7**, while any future cutover still requires Brian to drive it explicitly.
