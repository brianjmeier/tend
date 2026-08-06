# 17 — Machines: ssh() end to end

Status: complete — clean real-machine smoke, full root gates, and final independent acceptance pass
Blocked by: 08, 09
Plan: §10 (machines, connection model, provisioning), §7 (hosting
procedures), §2 (Machine, Daemon)

The second daemon binary, the one tunnel, the merged stream — against
the devbox (`dev-brian`, linux x64).

## What must be true

- `Machine` interface as §10; identity from `ssh -G` resolution; one
  master connection per machine (ControlMaster/ControlPath), Tend
  supervising reconnects with backoff, narrated on the frame.
- Provision: probe → upload/cache the compressed carried runtime plus the
  versioned daemon bundle → start their exact pair → retire-and-replace
  on build mismatch → tunnel to a local path.
- `host.sync` + `host.activate`: fingerprinted context dir into the
  remote state directory, activated over the wire, machine identity
  told; discovery walks only the user's computer.
- Stream merge: reading daemon renumbers revisions; contexts order
  stable across merged streams; unreachable machine → last merged state
  + `reconnecting` frame; calls answer the speakable error.
- Verbs/commands on remote contexts ride the tunnel; accept resolves at
  the hosting daemon. Take-over wraps the remote attach argv in the
  master connection's ssh argv.
- `provisioning` frame narrates while it works; laptop closed → remote
  keeps looping; reconnect reads current snapshot.
- v1: machine-per-context; sessions cannot leave their machine.

## Notes

Needs the devbox up; sequence late but before the daily driver.

Approved exact failure copy (2026-08-04):

- `The SSH host could not be resolved.`
- `The machine "<canonical user@hostname>" is unreachable.`

Approved exact product copy (2026-08-06):

- `The machine "<canonical user@hostname>" does not support Tend's Linux/x64 runtime.`
- `The context "<id>" has duplicate declarations.`
- `More than one machine claims the session "<id>".`

Builder checkpoint (2026-08-04, uncommitted): strict canonical identity,
hostile-input/output refusal, alias collapse, one supervised ControlMaster,
one shared Unix-socket forward, bounded automatic reconnect, safe remote argv,
and takeover attach wrapping are green at **18 / 0**. Public `Machine` and
`DaemonChannel` authoring types and canonical hosting/session machine identity
are also present. Provisioning, merged streaming, routed calls, and the bounded
devbox smoke remain open.

Remote hosting/merge checkpoint (2026-08-04, uncommitted): sync now reports
the active fingerprint, so first activation, restart replay, and staged edits
remain distinguishable using only `host.sync` + `host.activate`. Transfer
containment, atomic swap/rollback, exact activation, and replay pass **5 / 0**
across controller/procedure coverage. The reading daemon now owns merged
revisions, stable machine ordering, stale/retired stream rejection, last-good
reconnect state, and pending overlays at **4 / 0** across merger/server tests.
Tunneled client and route integration remain open.

Tunnel/delegate/routing checkpoint (2026-08-04, uncommitted): strict UDS RPC,
view, and stream decoding passes **4 / 0**; local SSH discovery delegation and
remote sync/activate/view orchestration passes **4 / 0**; ownership routing,
remote invocation-id propagation, archive restore, and ControlMaster attach
wrapping passes **4 / 0**. Remote view, attach, unreachable-error, and replay
semantics are green. Remaining work is adversarial move/lifecycle hardening,
the full local gate, and the bounded real `dev-brian` smoke.

Hardening checkpoint (2026-08-04, uncommitted): stale-master retirement now
precedes exit-255 reconnect, cached provisioned channels re-probe and restore a
dead daemon, stream retries re-enter provisioning, and restore locates remote
archives before the drawer has been read. Cross-machine moves remain refused by
the existing labeled law. The consolidated Arc F matrix passes **335 / 0** with
**1,628** expectations across 15 files, including the real tmux lifecycle.
Full type/build/Rust/diff gates and the bounded real `dev-brian` smoke are next.

Full-gate checkpoint (2026-08-04, uncommitted): `bun test` passes **887 / 0**
with **3,746** expectations across 64 files; core/UI/example type checks, both
sidecar builds, the production UI build, **63 / 0** Rust tests, and diff hygiene
are green. A bounded read-only `dev-brian` preflight resolved
`brian_theoai_ai@dev-brian`, Linux x86-64, uid 2077308452, with the normal Tend
root absent. The approved write smoke is prepared for a unique
`/tmp/tend-arc-f-smoke-<nonce>` root, but the execution approval was rejected
before launch because it uploads/executes a sidecar and removes that test root.
No remote mutation occurred; direct approval for that exact payload is pending.

Completion-audit checkpoint (2026-08-05, uncommitted): four adversarial gaps
were reproduced RED and fixed. Complete transfers now preserve empty files;
malformed remote 400 envelopes expose only the approved unreachable sentence;
an initially unreachable provisioned machine keeps its declaration on the
merged canvas under `reconnecting`; and a lost first activation response is
re-synced rather than cached as complete. The focused client/hosting/coordinator
matrix passes **14 / 0**. The fresh full gate passes **891 / 0** with **3,757**
expectations across 64 files; all TypeScript surfaces, both daemon artifacts,
the production UI build, **63 / 0** Rust tests, and diff hygiene are green.
The real write smoke remains the sole unverified acceptance step and still
awaits explicit approval; no remote mutation occurred during this checkpoint.

Blocked checkpoint (2026-08-05): the identical authorization boundary has now
recurred across the original builder turn and two automatic goal
continuations. All safe local implementation, audit, documentation, artifact,
and verification work is complete and green. Arc F cannot truthfully close
without the required real-machine evidence, and the rejected operation may not
be retried or routed around without Brian's explicit approval of the disclosed
upload/execute/exercise/TERM/targeted-cleanup payload. No remote mutation
occurred. Resume by approving that exact smoke; keep every other scope and
custody constraint unchanged.

Cached-runtime replan (2026-08-05, uncommitted): Brian rejected the 100 MiB
monolithic Linux daemon artifact and approved a split package instead. Tend
will carry one compressed, content-addressed Bun Linux/x64 launcher/runtime and
a separate minified daemon bundle. The remote cache keys the runtime by its Bun
version and exact artifact digest, so an ordinary Tend upgrade uploads only
the small versioned bundle; the native macOS daemon may remain compiled. The
first artifact-plan behavior is RED: it requires the two Linux resources and
forbids the old monolithic resource. No remote write has been attempted; a
revised smoke payload will return for explicit approval only after local gates
and fresh review are green.

Cached-runtime builder checkpoint (2026-08-05, uncommitted): the build now
emits a deterministic gzip Linux/x64 Bun launcher/runtime and a separately
minified daemon bundle. The real outputs are **40,227,794 bytes** and
**133,382 bytes**, versus the rejected **104,401,795-byte** monolith; Tauri
carries only the split resources, and the stale generated monolith has been
removed. The launcher loads the external bundle while preserving `Bun.build`,
and Rust passes stable absolute paths for both resources to the local daemon.

Provisioning caches only the expanded runtime executable, keyed by exact raw
digest and Bun version; gzip exists only in the app, transport, and private
incoming stage. Remote install verifies the compressed digest, expands,
verifies the expected raw digest, deletes the staged gzip, and atomically
activates the cache directory. The active runtime and build-specific bundle
are hard-linked as one pair. Replacement validates exact lock uid, `/proc`
uid, runtime executable, owned bundle, and complete argv before signalling.
First install transfers both artifacts, a healthy repeat transfers neither,
and a same-runtime Tend upgrade transfers only the bundle. Cache symlink,
owner, corruption, and digest ambiguity fail closed before upload or signal.
Artifact/launcher/daemon-path coverage passes **8 / 0**, provisioning passes
**11 / 0** with 49 expectations, the focused Rust path contract passes
**1 / 0**, and core TypeScript is clean. No remote mutation occurred.

Provisioning checkpoint (2026-08-04, uncommitted): the macOS build now carries
a real `bun-linux-x64` daemon resource and passes its packaged absolute path to
the local daemon. Strict Linux/x64/uid discovery, exact build health probing,
stdin-only exclusive upload, atomic activation, detached start, bounded ready
wait, and tunnel-after-health are green at **6 / 0**. Matching daemons skip the
artifact; ambiguous sockets are untouched. Mismatch retirement requires exact
lock JSON plus matching lock uid, `/proc` uid, and `/proc/<pid>/exe` before any
signal. Artifact/package coverage is **3 / 0** and the focused native Rust
argument contract is **1 / 0**. Local declaration orchestration and real
devbox smoke remain open.

Inherited from the arc-B review (must land with this ticket): the
shipped adapters pass the launch env — session credential included —
as `/usr/bin/env` words on a command line, visible via ps and
serialized into zellij's resurrection state. Acceptable single-user;
not on a shared machine. tmux ≥ 3.2 takes `new-session -e`; zellij
needs an env-file or wrapper vehicle.

Cached-runtime builder closure (2026-08-05, uncommitted): the focused Arc F
matrix passes **345 / 0** with **1,672** expectations across 16 files,
including the real tmux lifecycle. The repository-wide Bun gate passes
**897 / 0** with **3,790** expectations across 65 files. Core, UI, and example
TypeScript checks, the split sidecar build, the production UI build, **63 / 0**
Rust tests, and diff hygiene are green. The deterministic runtime archive is
**40,227,794 bytes**, expands exactly to the **104,272,771-byte** Linux x86-64
ELF, and has SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`.
The **133,382-byte** bundle has SHA-256
`6a894ef71b1180ac24034190bd4ab139b9ec73d09a38a502132ddff67aa889d6`.
The obsolete monolith is absent. No remote mutation, configuration access,
stage, commit, push, install, cutover, or smoke occurred. Fresh simplification
and review must precede a revised, separately approved real-machine smoke.

Fresh simplification checkpoint (2026-08-05, uncommitted): goal
`019fd1f5-649f-7d23-b56e-b957a03dac65` completed the reuse, quality, and
efficiency passes over the full Arc F diff. Five behavior gaps were first
reproduced RED and then fixed: a failed forward install now retires the SSH
master it opened; a failed zellij private-wrapper write removes the incomplete
credential file; the provision root is owner/mode validated before a matching
socket can be trusted; remote deletion and relocation retire the old hosted
activation through internal `host.sync`/`host.activate` tombstones; and a
declared but unreachable remote context can no longer fall through to local
execution. Remote staging now has one stable slot per machine/context and
removes obsolete pending trees when the active fingerprint wins.

The consolidated focused matrix passes **355 / 0** with **1,698** expectations
across 16 files, including the real tmux lifecycle, and the repository-wide Bun
gate passes **907 / 0** with **3,817** expectations across 65 files. The first
sandboxed focused run's 42 failures were solely Unix-socket/tmux `EPERM`; the
approved identical rerun outside that boundary passed. Core, UI, and example
TypeScript checks, `build:sidecar`, the production UI build, **63 / 0** Rust
tests, and diff hygiene are green.

The rebuilt deterministic runtime gzip remains **40,227,794 bytes** with
SHA-256 `e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`
and expands to the same **104,272,771-byte** Linux x86-64 ELF. The simplified
daemon bundle is **135,766 bytes** with SHA-256
`b1bc49dfbd11cf0d33c3a5d172e74e4c2b775b3815d362b77e66b06f5872e5fe`;
the obsolete monolith remains absent. No remote mutation, configuration access,
stage, commit, push, install, cutover, or smoke occurred during simplification.

Independent-review repair checkpoint (2026-08-05, uncommitted): provisioning
now proves the complete target contract before its first state mutation:
Linux x86-64, numeric uid, readable `/proc` identity, POSIX `sh`, and every
GNU/Linux command/option later used (`stat -c`, `sha256sum`, `gzip`, `mv -T`,
`find -printf`, `nohup`, `sed`, `awk`, `cmp`, `readlink`, curl Unix sockets,
and the bounded transaction's filesystem/process utilities). Unsupported
targets take one centralized refusal path.

Two independent app processes now serialize provisioning through an atomic
hard-link lock whose owner remains foreground on its supervised SSH channel;
there is no lease or clock-based theft. Locked startup validates manifests and
exact files, repairs a valid temporary manifest, restores a complete previous
or incoming generation after every crash-visible activation boundary, clears
validated interrupted upload stages and dead owner candidates, and bounds
unreferenced runtime/bundle cache generations to two without unlinking the
active inode. Daemon health is checked separately from active-pair durability:
both a missing and an invalid active pair force exact process retirement and a
validated rebuild even when the old daemon still answers healthy. The focused
activation/provisioning/SSH invariant matrix passes **38 / 0** with **191**
expectations; the remaining production-forward composition test requires the
final unsandboxed gate because this workspace rejects its fake Unix socket
with `EPERM`. No remote mutation, configuration access, stage, commit, push,
install, cutover, or smoke occurred.

Independent-review repair closure (2026-08-05, uncommitted): all **7 MUST**
and **4 SHOULD** findings are repaired locally. The ready master now installs
every registered forward before publication, including registration in the
startup race. A broken local edit keeps the last-good remote activation and
overlays `reload-failing`. Canonical remote ownership is restored from a
bounded, mode-0600, atomically replaced and directory-synced ledger; alias
changes, offline deletion/retirement, live and offline directory renames, and a
pending edit across restart are pinned. Transfers bind exact ordered bytes to
a recomputed transfer digest. Local/remote and remote/remote duplicate ids are
arbitrated before side effects, preserve the exact running claimant when one
exists, fail every ambiguous route closed, and recover when the duplicate
leaves. Cross-process provisioning uses the foreground no-lease lock, and
crash recovery/GC validates and converges every activation boundary.

Unary remote RPC/view work is caller-cancellable and bounded through body
consumption; shutdown aborts it before stream drainage. Retained remote
sessions keep the machine reconnect frame. The exact GNU/Linux prerequisite
surface is proved before mutation, without unused `head`/`date` requirements,
and generated runtime gzips are ignored. Focused ownership/arbitration passes
**128 / 0** with **559** expectations; activation/provisioning/SSH invariants
pass **38 / 0** with **191** expectations; transfer/hosting recovery passes
**58 / 0**; split-artifact checks pass **7 / 0**.

The integrated unsandboxed Bun gate passes **960 / 0** with **4,082**
expectations across 70 files. Core, UI, and example TypeScript checks,
`build:sidecar`, the production UI build, **63 / 0** Rust tests, and
`git diff --check` are green. The runtime gzip is **40,227,794 bytes** with
SHA-256 `e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`,
expands to the **104,272,771-byte** Linux x86-64 ELF with SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`,
and the daemon bundle is **166,915 bytes** with SHA-256
`81c4f801d529f4c8384a47d13f7770e5e222a00e22d99fdfbf88bcf7decb9f49`.
Only the native macOS daemon and the two split Linux resources exist; the
rejected monolith is absent.

Product copy is not final: the proposed unsupported-target sentence and the
recommended duplicate context/session refusal sentences still require Brian's
explicit approval and remain centralized for a surgical swap. Fresh
simplification and a fresh independent review still must return **0 MUST / 0
SHOULD** before any separately approved real-machine smoke. No remote access or
mutation, Tend configuration access, stage, commit, push, install, cutover, or
smoke occurred during repair custody.

Second-final review repair checkpoint (2026-08-05, uncommitted): all **7 MUST**
and **1 SHOULD** findings in the signed second review are repaired test-first.
SSH shutdown now shares and joins one admitted startup/forward drain with
lifecycle revalidation at every awaited boundary. Durable ownership makes both
context id and source name unique, rejects a distinct-directory duplicate
before gateway or hosting work, and preserves safe same-directory declared-id
migration. Hosted activation re-inspects the exact staged tree and transfer
digest immediately before promotion. Transfer and fingerprinting now share
one Bun-resolved graph; external descendants reconstruct beside their own
logical anchor, while independent roots remain isolated and collisions or
escapes fail closed.

An already-active but unconfirmed generation remains pending across restart
until an exact idempotent activation receipt confirms it. Retained remote
contexts remain machine claims through their last session and never donate
sessions across claimants. Archived ids are deduped deterministically across
local and every known remote, retain complete owner sets, and restore only when
one owner can be proved. Remote immutable view source retains only current,
active, pending, frozen last-good, and retained-session references, with
retirement/relocation and shutdown cleanup.

The final focused Arc F matrix passes **364 / 0** with **1,683** expectations;
the full Bun gate passes **981 / 0** with **4,176** expectations across 70
files. Core, UI, and example TypeScript, `build:sidecar`, the production UI
build, **63 / 0** Rust tests, split-artifact checks, and diff hygiene are green.
The runtime gzip remains **40,227,794 bytes** with SHA-256
`e9f5e49966963a3d14be59b6f215f06ecbbb90f69e0fd43151e4c388ce02fb4a`
and expands to **104,272,771 bytes** with SHA-256
`964b819f1cc6d7a9514741b8b66090b9d21ce328f963224cdd2f2ecdaf113133`.
The repaired daemon bundle is **171,377 bytes** with SHA-256
`f01abc2e554d35cfd091f8ed1dc7c541b0f52e3dc1bfeed3c08927ec3812e97b`;
the native daemon is **60,050,544 bytes** with SHA-256
`e1432aeef7e8f715a4e4cc0655d63d864cd42e1139da24c38268d9fd2e586952`.
Exactly those three ignored artifacts exist; the rejected monolith is absent.

The three centralized product-copy drafts remain unchanged and still require
Brian's decision. Fresh simplification and independent review remain owed
before any separately approved real-machine smoke. No remote/configuration
access, dependency install, stage, commit, push, cutover, smoke, or
`HANDOFF.md` read/write occurred.

Third-final review repair checkpoint (2026-08-05, uncommitted): all **9 MUST**
findings in signed review SHA-256
`1b9f23ff1579a84b1a66c1305646ec1c884b329fcd64732c31406e01b3b85e13`
are repaired test-first. The Linux launcher now targets measured Bun 1.3.5
baseline glibc and proves kernel >= 3.10, SSE4.2, the exact `/lib64` loader,
and glibc >= 2.25 read-only before preparation. Transaction release accepts a
validated successor only after this token is gone, and proved orphan sockets
recover only under the exact transaction lock.

Delegation refuses direct relative graph escapes before gateway/ownership
side effects. Accepted package graphs carry only Bun-loaded modules plus the
bounded resolver manifests required for exports, entry fields, hoisted
packages, and nested boundaries. Promotion binds staged and active generation,
digest, and device/inode identity before hosting. Live and archived session
claims are unioned for restore and every user session route; unavailable or
ambiguous owners execute nowhere. Durable claims are exposed by context id
independently of source name and joined with complete discovery before local or
remote activation, freezing an unreachable prior owner and deferring its
retirement. Every admitted SSH command/channel is abortable or bounded,
registered, and joined; daemon shutdown synchronously closes server and remote
admission before dependent drains.

The integrated adversarial matrix passes **435 / 0** with **2,105**
expectations across 21 files; the full unsandboxed Bun gate passes **1,007 /
0** with **4,279** expectations across 70 files. Core, UI, and examples
TypeScript are clean; the production UI build passes with 1,803 modules and
only the existing size advisory; Rust passes **63 / 0**. Two sidecar builds are
byte-identical: native daemon **60,050,544 bytes** SHA-256
`8db2159933530d560af20531d4e4674e5c4fee7b9171e68f082e663d5c2ad2fd`;
baseline runtime gzip **40,044,453 bytes** SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
expanding to **103,699,331 bytes** SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`;
daemon bundle **179,506 bytes** SHA-256
`a8eccb781b4e7cfbd0f65df248011a47f04d4f4404307013f6260776f2e80884`.
Exactly those three ignored artifacts exist and the monolith is absent.

`cargo fmt --check` remains non-green only from documented baseline formatting
debt in unchanged Rust files. The three centralized copy drafts and the 0.1.7
UI face are byte-unchanged. No remote/configuration access, dependency install,
stage, commit, push, cutover, or smoke occurred. A brand-new simplifier and a
brand-new independent **0 MUST / 0 SHOULD** review remain owed before the
separately approved real-machine smoke.

Fourth-final review repair checkpoint (2026-08-05, uncommitted): all **5 MUST**
findings in signed review SHA-256
`c892e69f7832c1f0d25d1b84a44082a4599a4f9c712bf58eebf45f9ce4a43532`
are repaired test-first. Failed master startup, every master retirement, and
spawned SSH channels now share one TERM, bounded KILL, actual-exit custody
law. A process that survives KILL makes shutdown reject boundedly instead of
claiming completion, after registered command drains have joined.

Transfer collection now rejects a directly imported absolute file outside the
context root before gateway, daemon, RPC, or ownership work. Archive ownership
uses machine plus context/source identity: duplicate rows of the same claim
dedupe to one stable drawer representative, while distinct same-machine claims
make restore and every session-addressed route fail closed. The glibc loader
producer itself runs under `LC_ALL=C` while the exact streamed 4,096-byte parser
remains intact. A zellij spawn whose runner rejects removes its credential
wrapper and propagates the original rejection under the existing cleanup-error
precedence.

The integrated 21-file Arc F adversarial matrix passes **479 / 0** with
**2,212** expectations. The complete Bun gate passes **1,031 / 0** with
**4,331** expectations across 70 files. Core, UI, and example TypeScript are
clean; the production Vite build passes with 1,803 modules and only the existing
size advisory; Rust passes **63 / 0**. Two complete sidecar builds are
byte-identical: native daemon **60,067,056 bytes**, SHA-256
`a4c815c84cbd5354e4e2a22f282b543016f21e0c0faa594a235876c44ea9912e`;
unchanged baseline runtime gzip **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
expanding to **103,699,331 bytes**, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`;
daemon bundle **180,979 bytes**, SHA-256
`b3b07d4b91f340c21608888d179821fe5ce74bd717a21466d695f3b7679950de`.
Exactly those three ignored regular artifacts exist and the obsolete monolith
is absent. `cargo fmt --check` remains non-green only for documented baseline
formatting debt outside this repair surface.

The 0.1.7 face and all three centralized product-copy drafts remain unchanged.
No remote/configuration access, dependency install, stage, commit, push,
cutover, or smoke occurred. A brand-new full-diff simplifier and brand-new
independent review returning exactly **0 MUST / 0 SHOULD** remain required
before the separately approved real-machine smoke; Brian's copy decision is
still pending.

Fifth-final review repair checkpoint (2026-08-05, uncommitted): all **13 MUST**
findings in signed review SHA-256
`ef6dfbfc049a3a20509f41196c782d702fff951903f0ab2a20e2e084350ae533`
are repaired test-first. Short SSH commands and both daemon-retirement scripts
now prove bounded post-KILL exit; snapshot-body cancellation and every archive,
source-retirement, loop-retirement, rollback, fsync, component-stop, and unlink
owner settle before their stable failure is reported. SIGTERM/SIGINT share one
memoized shutdown owner.

Retained remote reloads carry their exact invocation identity through the
activation RPC, so a response lost after commit replays without a second
activation. Hosting rollback preserves a complete durable generation and
reconciles to its survivor. Recovery inventories exact Tend-pattern names
independent of type and rejects wrong shapes before mutation; every private
record, manifest, and cache candidate is tightly bounded before reading or
hashing.

Transfer now produces one immutable snapshot whose resolved graph, exact bytes,
authored fingerprints, and transfer digest share one source of truth, with at
most one retry and no later live-tree pass. The inclusive 4,096-file/64-MiB
budget is applied before retained reads across ordinary, linked, and package
files.

The integrated 21-file Arc F matrix passes **501 / 0** with **2,297**
expectations; the complete Bun gate passes **1,053 / 0** with **4,415**
expectations across 70 files. Core, UI, and example TypeScript pass; explicit UI
tests pass **227 / 0**; the production Vite build transforms 1,803 modules with
only the established size advisory; Rust passes **63 / 0**. Two sidecar builds
are byte-identical: native daemon **60,067,056 bytes** SHA-256
`de046015ae96f102f5f5c34426ca79287b726aec8b6d07edfa64c1fb519c8a3f`,
baseline runtime gzip **40,044,453 bytes** SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **189,528 bytes** SHA-256
`c334f56c03bc60913ec8fd96df1410951c6f6c31fd71089eb9e925a578027038`.
The runtime expands to the same **103,699,331-byte** Linux x86-64 ELF SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.

Exactly those three ignored regular artifacts exist; the rejected monolith is
absent. Product copy remains Brian-owned and unchanged. A brand-new full-diff
simplifier and brand-new independent review returning exactly **0 MUST / 0
SHOULD** remain owed before any separately approved real-machine smoke. No
remote/configuration access, dependency install, stage, commit, push, cutover,
or smoke occurred.

Sixth-final review repair checkpoint (2026-08-05, uncommitted): all **9 MUST / 0
SHOULD** findings in signed review SHA-256
`326be101c8b8cfc91f07f071f85d469644d37bba27afd92c78fd3ca1d14be7e6`
are repaired test-first. Rejected SSH exit observation is now a custody failure;
packaged runtime/bundle reads are descriptor-bound and size-capped, gzip output
is incrementally bounded, and exact-name-first recovery refuses malformed Tend
transaction/cache occupants. Provisioning preserves transaction failure ahead
of release failure.

Signal ownership now precedes asynchronous boot and rollback/shutdown removes
only captured endpoint inodes. Source and emitted context snapshots must have
the same canonical resolver transcript. Remote-coordinator shutdown closes
admission and joins every operation plus ledger write. Exact activation
confirmation is durably persisted before retained-answer acknowledgement or
confirmed in-memory publication.

The exact integrated 21-file Arc F matrix passes **528 / 0** with **2,427**
expectations; the complete Bun gate passes **1,080 / 0** with **4,546**
expectations across 70 files. Core, UI, and example TypeScript pass; explicit UI
tests pass **227 / 0**; the production Vite build transforms 1,803 modules with
only the established size advisory. Rust passes **63 / 0** and `cargo check
--locked`; `cargo fmt --check` remains the documented base debt in the same five
files, with current having one fewer hunk.

Two sidecar builds are byte-identical: native daemon **60,083,568 bytes**
SHA-256 `170daabde1b335d827e7bea0b5bf27198e4e6c7b0fd6444a2dfa682cabea2a0c`,
baseline runtime gzip **40,044,453 bytes** SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **205,198 bytes** SHA-256
`84af1176f27ca33476c8ea96b47ec57d30edc233de90a096cc088f5975701fda`.
The gzip expands to the unchanged **103,699,331-byte** runtime SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; no symlink, tracked
generated artifact, extra, or obsolete monolith exists.

Custody remains branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, empty index, version 0.1.7, and
unchanged UI/example source plus centralized copy drafts. Brian's copy decision,
a brand-new full-diff simplifier, and a brand-new independent **0 MUST / 0
SHOULD** review remain pending before any separately approved real-machine
smoke. No remote/configuration access, dependency install, stage, commit, push,
install, cutover, smoke, or `HANDOFF.md` read/write occurred.

Seventh-repair fresh simplification checkpoint (2026-08-05, uncommitted): a
new Sol/xhigh full-diff pass removed only dead fields from the daemon boot owner
returned to the sidecar lifecycle. A same-load full-suite failure also exposed
an iteration-bound test-harness readiness budget under runner contention; the
adversarial real-shell fixture now waits against a bounded 10-second startup
deadline and still stops immediately when its holder exits. Production lock
ownership, the no-lease/no-clock-theft law, and all public behavior are
unchanged.

The final Arc F matrix passes **545 / 0** with **2,495** expectations across 21
files; the complete Bun gate passes **1,097 / 0** with **4,613** expectations
across 70 files. Core, UI, and example TypeScript checks pass; explicit UI tests
pass **227 / 0** with **856** expectations; Vite, **63 / 0** Rust tests, locked
Cargo check, artifact custody, and diff hygiene are green. The documented Rust
formatting debt improves from 41 base hunks to 40 current hunks.

Two complete sidecar builds are byte-identical: native daemon **60,083,568
bytes**, SHA-256
`7e88f721ee243c3bef8ed9f0d8e884a96f1605e668cac03fdca2704bdcc41ab4`;
baseline runtime gzip **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
daemon bundle **207,344 bytes**, SHA-256
`832a26dbfe214d6d377a5555b70acb58179be036d1b600d3cbb48e43f1cbdbd2`.
The unchanged runtime expands to **103,699,331 bytes**, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Copy decisions, a fresh independent 0-MUST/0-SHOULD review, and any separately
approved real-machine smoke remain pending.

Eighth-final review repair checkpoint (2026-08-05, uncommitted): all **5 MUST /
0 SHOULD** findings in signed review SHA-256
`72f23d2ee9639ad17aeef557f2e35155a766f0f5474d18fdf7e8b7f1aba1c9d2`
are repaired test-first. Before any mutation-capable recovery, the provisioner
now validates both carried artifacts; the healthy exact-daemon fast path
remains artifact-read-free. Replacement rollback after a post-receipt directory
sync failure restores the last-good active generation and makes the attempted
generation receipt-free and retryable, including restart recovery.

Remote retirement keeps its declaration, snapshot, and ownership claim until
the ledger removal is durable, while retaining the successful tombstone receipt
for persistence-only retry. Confirmed unchanged ownership now uses a small exact
`host.activate` liveness proof and performs a full transfer only for the exact
unsynced refusal. A local-to-SSH edit durably retires its local record, adapter,
and activation before remote publication can begin; an ambiguous remote failure
then retries remotely without resurrecting split-brain local ownership.

The final 21-file Arc F matrix passes **552 / 0** with **2,549** expectations;
its JUnit record is **125,456 bytes**, SHA-256
`79bebf08dd8badd580b55ceec5a07afccdaa5940cc6542108421e05cccc6dd17`.
The complete Bun gate passes **1,104 / 0** with **4,667** expectations across 70
files; its JUnit record is **264,608 bytes**, SHA-256
`309678cc6eb4b64e5746b88ad35e02f46175df2596d67da3ce332ca20cc3eccd`.
Core, UI, and example TypeScript checks pass; explicit UI passes **227 / 0**
with **856** expectations; Vite transforms 1,803 modules with only its
established size advisory. Rust passes **63 / 0** plus locked Cargo check. The
documented formatting debt improves from 41 base hunks to 40 current hunks.

Two complete sidecar builds are byte-identical. The native daemon is
**60,083,568 bytes**, SHA-256
`88006b51f622072aa0b74024d8de8122007ded805d48e5098b7509bd0452f712`;
the baseline runtime gzip is **40,044,453 bytes**, SHA-256
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`;
and the independently replaceable daemon bundle is **210,991 bytes**, SHA-256
`bf5a7972ee33af8546c4d60c7f9fa7a0e2568a0f9f9bcaaacc8ce21af6909730`.
The gzip expands to the unchanged **103,699,331-byte** runtime, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored, untracked regular artifacts exist.

Lead goal `019fd4f6-214a-7152-9c78-4e399baf4c52` integrated builder goals
`019fd4f6-7b56-7b40-a164-ba4e250ed545` and
`019fd4f6-a01d-7071-bc33-b9990f6b5e76`. Custody remains branch
`claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, with 23 modified tracked paths,
28 Arc-F-scoped untracked paths, an empty index, version 0.1.7, and no UI or
example source changes. A fresh full-diff simplifier, Brian's copy approval, a
fresh independent **0 MUST / 0 SHOULD** review, and separately approved
real-machine smoke remain pending. No remote/configuration access, dependency
install, stage, commit, push, install, cutover, smoke, or unrelated
`HANDOFF.md` read/write occurred.

Eighth-repair fresh simplification closure (2026-08-06, uncommitted): Sol/xhigh
goal `019fd515-d01a-7a32-a7db-a89e089f9db6` reviewed the exact 51-path Arc F
surface and completed in **404,863 tokens / 18 minutes 20 seconds**. It kept
distinct trust, rollback, decoding, shell, and lifecycle boundaries explicit;
bound narrowed snapshot machine state once instead of asserting it 23 times;
and replaced the daemon RPC tracker's definite-assignment escape with one safe
deferred `const` continuation.

The audit also reproduced a ready-master custody gap at **43 / 1** plus one
unhandled error: rejected SSH exit observation left `ready` true. The repair
fails later use closed, publishes unreachable, retains the unproven child, and
starts no replacement because observer failure is not proof of exit. Shutdown
still TERM/KILLs and reports the custody failure. The machine suite is **44 /
0**; the focused machine/server/merger matrix is **95 / 0** with 836
expectations.

The exact Arc F JUnit gate is **553 / 0** with 2,554 expectations; the complete
70-file gate is **1,105 / 0** with 4,671 expectations. Core/UI/example types,
UI **227 / 0**, Vite, Rust **63 / 0**, locked Cargo check, artifact custody
**7 / 0**, and diff hygiene pass. Baseline rustfmt debt improves 41 → 40 hunks.
The retained JUnit SHA-256 values are
`6712440ce7b37f966794a2b669065301c2af59c9fb7bfe615c4f45bab020fd51`
and `91d2a76167f6f1f279e0abd0d1de962572a1e79d5051aa653f5f7ccd397a351a`.

Two sidecar builds are byte-identical: native **60,083,568 bytes** /
`1a04369bc8f4aa03698631228bab8e5bdd0cb0872fe041c3adcc4303c5d64ca6`,
runtime gzip **40,044,453 bytes** /
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and bundle **211,090 bytes** /
`db31b5a079db098ce1bce6d67a709803ab0fec0e391914fc46bbc5f936af507e`.
The gzip expands to the unchanged 103,699,331-byte ELF with `/lib64` loader,
maximum `GLIBC_2.25`, and SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.

Custody remains branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, 23 modified tracked plus 28
Arc-F-scoped untracked paths, and empty index. Version 0.1.7 and untouched
UI/example source remain exact. Approved SSH copy and pending centralized copy
drafts are unchanged. Copy approval, a fresh independent **0 MUST / 0 SHOULD**
review, and separately approved smoke remain. No remote/configuration access,
dependency install, stage, commit, push, install, cutover, smoke, or unrelated
`HANDOFF.md` read/write occurred.

Ninth-final review repair checkpoint (2026-08-06, uncommitted): the signed
review `/private/tmp/tend-arc-f-ninth-final-review.md`, SHA-256
`56bca2ac1c135fe3cfe69da3b436a6d8ddb0110b97748554bcd7c462ad9597c1`,
reported **2 MUST / 0 SHOULD** findings. Lead goal
`019fd540-1fb9-7331-92dc-fdb6d7fcced2` integrated exactly two disjoint
Sol/xhigh builders: SSH goal `019fd540-667e-7440-b465-e672d1eb34de`
(110,573 tokens / 252 seconds) and session-handoff goal
`019fd540-9374-7be1-8db2-19288a92c090` (146,183 tokens / 678 seconds).

Rejected observation of a long-lived remote channel's exit now poisons later
connection admission without pretending the child exited or spawning a
replacement. The child remains in pool custody; shutdown sends TERM, then
KILL, and reports the original observation failure. A session-bearing
local-to-SSH handoff now treats its durable local `context-unavailable` record
as session-only history after the remote declaration publishes. The merged
canvas has one remote context and no duplicate frame; context and command
routes target the remote machine, while pre-handoff sessions remain bound to
local. A genuinely active local claimant still collides and routes nowhere.

The exact 21-file Arc F JUnit gate passes **556 / 0** with **2,578**
expectations; its 126,262-byte record has SHA-256
`cfede8a984ea3844d193632901028c774bb74cea543ab089147a4bdec8c37ca5`.
The complete 70-file Bun JUnit gate passes **1,108 / 0** with **4,696**
expectations; its 265,456-byte record has SHA-256
`773f7450dd0d29a65d3152c86b531c940575ec388f09941d5220878ffcac7bb4`.
Core/UI/example types, UI **227 / 0**, Vite, artifact custody **7 / 0**,
Rust **63 / 0**, locked Cargo check, and diff hygiene pass. Baseline rustfmt
debt improves 41 → 40 reported hunks.

Two sidecar builds are byte-identical: native **60,083,568 bytes** /
`f2737a3206df051d921c6024056f5408c82c06021a3134babc298b99bed5e5c4`,
runtime gzip **40,044,453 bytes** /
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **211,289 bytes** /
`ca4282e90ce2d499de4fa70951affb40d9d2410a45b308d90b4c7a663762576b`.
The gzip expands to the unchanged 103,699,331-byte ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist and none is tracked.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, 23 modified tracked plus 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7, UI/example
source, approved SSH copy, and all three pending copy decisions remain
unchanged. A fresh full-diff simplifier and fresh independent **0 MUST / 0
SHOULD** review remain required before any separately approved smoke. No
remote/configuration access, dependency install, stage, commit, push, install,
cutover, smoke, or unrelated `HANDOFF.md` read/write occurred.

Ninth-repair fresh simplification closure (2026-08-06, uncommitted): Sol/xhigh
goal `019fd556-01a3-78b3-b347-db4ba44369e8` re-read all 51 Arc F paths through
separate reuse, quality, and efficiency lenses and found no semantic defect.
It retained one mechanical improvement: transaction-lock inspection and stale
recovery now share exact raw-connection helpers instead of duplicating remote
argv and strict decoding in acquisition and release. Focused provisioner/SSH
proof is **88 / 0** with 366 expectations.

The exact Arc F JUnit gate is **556 / 0** with 2,578 expectations; its
126,271-byte record has SHA-256
`0b7720835fe34497b9d79835f1993bc133912d308d028e45e60c2344d76626d5`.
The complete 70-file Bun gate is **1,108 / 0** with 4,697 expectations; its
265,428-byte record has SHA-256
`2379f155c601792be397549ddaebd46232129e4fbce41e57aa654092962a983d`.
Core/UI/example types, UI **227 / 0**, Vite, artifact custody **7 / 0**, Rust
**63 / 0**, locked Cargo check, and diff hygiene pass. Baseline rustfmt debt
improves 41 → 40 reported hunks.

Two sidecar builds are byte-identical: native **60,083,568 bytes** /
`e8776d563960c58e9ae6a345f6cb789be6f2073937c8c2dbdfc5d638e6475a1e`,
runtime gzip **40,044,453 bytes** /
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **211,243 bytes** /
`20bd3673aad8f1247c6ec608c5b0bcd45eeba7874fa94fc674fc77f2944fa3e9`.
The gzip expands to the unchanged 103,699,331-byte runtime, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`.
Exactly those three ignored regular artifacts exist; none is tracked, and no
monolithic Linux sidecar exists.

Custody remains branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, 23 modified tracked plus 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7 and untouched
UI/example source remain exact. Approved SSH copy and pending centralized copy
drafts are unchanged. A fresh independent **0 MUST / 0 SHOULD** review and any
separately approved real-machine smoke remain. No remote/configuration access,
dependency installation, stage, commit, push, install, cutover, smoke, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F stored-AbortError shutdown final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd80a-a8d2-71b0-8530-39658e562339` reconstructed the stored-error repair
before execution, then stopped at the mandatory Phase 1 boundary. The lead
explicitly confirmed the narrow temporal classification: if a body
independently produces the same `AbortError` object while the caller aborts in
the tiny interval, that stream is already errored and released, while without
the aborted caller signal the same stored error remains a failure. The lead
also confirmed Bun 1.3.5 as the relevant runtime and the intentional
fail-closed boundary for a cross-realm or non-Bun `DOMException` that is not an
`Error`.

Phase 2 verified that the client awaits cancellation of every accepted body
and normalizes only the complete proof: caller signal aborted, primary failure
exists, primary and cancellation errors are the identical object, that object
is an `Error`, and its name is `AbortError`. The shared error travels through
the existing intentional-abort branch. Distinct cancellation objects,
including another `AbortError`, remain `DaemonStreamCleanupError`; the same
object with any other name also remains a cleanup failure. Primary selection,
`onClosed`, retry behavior, coordinator stop ordering, public interfaces,
product copy, UI, and version are unchanged.

Fresh adjacent proof passes **53 / 0** with **229** expectations. The explicit
eleven-file Arc F union passes **384 / 0** with **1,634** expectations. Core,
UI, and example TypeScript pass. `git diff --check`, task-owned untracked
whitespace, empty-index custody, product-copy centralization, and the three-way
0.1.7 version agreement pass. Artifact-name custody finds exactly the three
ignored split sidecar outputs and no stale monolithic Linux artifact; no
generated artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation,
generated-artifact content read/write, stage, commit, push, install, cutover,
production/test/interface/copy/UI/version edit, or unrelated `HANDOFF.md`
read/write occurred during review.


Tenth-final review repair closure (2026-08-06, uncommitted): signed review
`/private/tmp/tend-arc-f-tenth-final-review.md`, SHA-256
`a4cf0f8a58e7c9ab7b55642836847f9faf00bfe6c6b639c91b63642e2a2944f0`,
reported **2 required / 0 recommended**. Goal
`019fd56e-1147-76e2-81ca-e3713cde57aa` repaired both findings test-first.
Initial-claim mutation proof was **0 / 1** because rejected persistence left a
live ownership claim. Replacement-claim mutation proof was **0 / 1** because
the rejected candidate changed the public source generation. The repaired
tracers pass **2 / 0** with 38 expectations, and the complete coordinator suite
passes **41 / 0** with 202 expectations.

Candidate declaration persistence and observer publication are now one shared,
generation-safe ownership transaction. Under the existing serialized ledger
owner, source uniqueness is revalidated, the candidate is derived from the
then-current declaration, and the exact replacement ledger image is committed
before the declaration map and snapshot registration publish synchronously.
A rejected write therefore leaves the exact prior durable generation, merger
projection, route, machine, terminal, and source ownership visible; an initial
failure publishes none. Retrying either operation converges without weakening
the existing confirmation or tombstone queues.

The exact 21-file Arc F JUnit gate passes **558 / 0** with **2,619**
expectations; its 126,699-byte record has SHA-256
`5f8dae14f29ff2097516d3f911445d987f5732ef76f1cdccc53c5c76b077fa61`.
The complete 70-file Bun gate passes **1,110 / 0** with **4,734** expectations;
its 265,884-byte record has SHA-256
`486397fde865f06bb13672afb10403eb51096c999a1cccc9620ef090b1c686ac`.
Focused coordinator/merger/routing/handoff proof passes **152 / 0** with 791
expectations. Core/UI/example types, explicit UI **227 / 0**, Vite, post-build
artifact custody **7 / 0**, Rust **63 / 0**, locked Cargo check, and diff
hygiene pass. Rustfmt debt improves from 41 base hunks to 40 current hunks in
the same five files.

Two sidecar builds are byte-identical: native **60,083,568 bytes** /
`b9956d4d7563bc26831630bb7d1764940ed6fd1e71a24c9acf668d41a5658a2e`,
runtime gzip **40,044,453 bytes** /
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **211,508 bytes** /
`51b0a965d7a71081fb04f52d18874829448f62d83e67bbe35d8fb6317a2ce05d`.
The gzip expands to the unchanged 103,699,331-byte Linux x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with `/lib64/ld-linux-x86-64.so.2`, Bun 1.3.5 baseline provenance, and maximum
`GLIBC_2.25`. Exactly those three ignored regular artifacts exist; none is
tracked and the obsolete monolith remains absent.

Custody remains branch `claude/fresh-canvas`, base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, 23 modified tracked plus 28
Arc-F-scoped untracked paths, and an empty index. Version 0.1.7 and untouched
UI/example source remain exact. Approved SSH copy and all three pending copy
decisions remain unchanged. A fresh full-diff simplifier, fresh independent
**0 MUST / 0 SHOULD** review, Brian's copy decision, and any separately
approved real-machine smoke remain. No remote/configuration access, dependency
installation, stage, commit, push, install, cutover, smoke, or unrelated
`HANDOFF.md` read/write occurred.

Tenth-repair fresh simplification closure (2026-08-06, uncommitted): Sol/xhigh
goal `019fd580-14ad-75f1-b0d1-ae73cd54459c` re-read all 51 Arc F paths through
separate reuse, quality, and efficiency lenses. It rejected consolidations that
would blur distinct persistence, confirmation, tombstone, transport, routing,
and stream-cleanup owners. One repeated directory-sync fault injector in the
ownership tests became a shared helper. No architecture, UI, copy, or version
change was needed.

The audit did reproduce one durability defect test-first at **5 / 1**. A
replacement ledger write renamed its candidate into place before syncing the
parent directory; if that sync rejected, the coordinator correctly kept the
old live declaration but a restart opened the rejected candidate. The ledger
now remembers its last fully durable generation and rolls the stable pathname
back before rejecting. A failed first-generation sync removes the uncommitted
ledger; a rollback failure preserves the primary sync error first in an
`AggregateError`. The expanded ownership/context proof passes **49 / 0** with
228 expectations, including restart-visible replacement, first-write, cleanup,
and double-failure cases.

The exact 21-file Arc F JUnit gate passes **561 / 0** with **2,631**
expectations; its 127,240-byte record has SHA-256
`55c06bc549d344e71438b11c0d678f2361481f16ff6d069062fd20375902746a`.
The complete 70-file Bun gate passes **1,113 / 0** with **4,748** expectations;
its 266,416-byte record has SHA-256
`563a03476e20c3a17dd7cce3b7bdddea83da254896a0689f7e4da8c46716359f`.
Neither report contains a failure or error element. Core/UI/example types,
explicit UI **227 / 0** with 856 expectations, the 1,803-module Vite build,
post-build artifact custody **7 / 0**, Rust **63 / 0**, locked Cargo check, and
diff hygiene pass. Rustfmt remains inherited debt at 40 current versus 41 base
hunks in the same five files. Restricted test and Vite attempts failed only on
sandbox-denied Unix-socket/temp writes; identical approved reruns passed.

Two fresh sidecar builds are byte-identical: native **60,083,568 bytes** /
`f638e1b2d90407874de4189d9d1754f95d83be504144c3d27d78e8addbee938b`,
runtime gzip **40,044,453 bytes** /
`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`,
and daemon bundle **212,024 bytes** /
`26dabc174509e3638e29f13d113c9720e45570956f7f641b84a1ad4e5b864945`.
The gzip expands to the unchanged 103,699,331-byte Linux x86-64 ELF, SHA-256
`e800ee4ae97f361ec0872b9ef7361df6cabeae2486b02a57187bcaf4ebfbce2a`,
with `/lib64/ld-linux-x86-64.so.2` and maximum `GLIBC_2.25`. Exactly those three
ignored regular artifacts exist; none is tracked or a symlink, and the obsolete
monolith remains absent.

Custody remains branch `claude/fresh-canvas` at base/HEAD
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`. Version 0.1.7 and untouched
UI/example source remain exact. Brian approved all five product sentences; one
production copy seam now owns every emitter and comparison, while public
provisioning, duplicate-context frame/reload/routing, and duplicate-session
routing tests pin the rendered text. The focused SSH/provisioning/context/
session matrix passes **331 / 0** with **1,425** expectations and core
TypeScript passes. Only a separately authorized real-machine smoke remains
before the Arc F final gates and commit. No remote/configuration access,
dependency installation, stage, commit, push, install, cutover, smoke, or
unrelated `HANDOFF.md` read/write occurred.

Approved-smoke resolution repair checkpoint (2026-08-06, uncommitted): the
`dev-brian` smoke stopped during its local, pre-mutation identity-resolution
step. OpenSSH 10.2 legitimately emitted the mixed-case directive name
`canonicalizePermittedcnames`, while Tend accepted only lowercase directive
names. No artifact upload, remote daemon start, context sync/activation,
routed operation, or smoke cleanup was attempted.

The public resolver tracer for that legitimate unrelated directive moved
**0 / 1 → 1 / 0**. A separate public tracer for recognized `User` and
`HostName` names moved **0 / 1 → 1 / 0**. Tend now accepts the ASCII
case-insensitive directive-name grammar used by OpenSSH and normalizes a
recognized name before interpreting it. Case-variant duplicates remain
fail-closed for both `user` and `hostname`; existing malformed line, hostile
alias, control-byte, duplicate, missing-field, bounded-output, and sanitized
failure behavior is unchanged.

The complete SSH transport file passes **49 / 0** with **128** expectations.
The exact nine-file SSH/provisioning/routing/context/session matrix passes
**335 / 0** with **1,430** expectations outside the socket-restricted sandbox.
Its restricted run was **326 / 9**; all nine failures were the established
`EPERM` boundary on temporary Unix-socket binds. Core TypeScript, all five
byte-exact approved product strings, diff hygiene, empty-index custody,
branch/base, version 0.1.7, and unchanged UI/example source pass. This builder
checkpoint does not claim final review or smoke success. Fresh simplification,
independent review, and the approved smoke rerun remain required. This repair
performed no remote action or configuration access and did not stage, commit,
push, install, cut over, or read/write unrelated `HANDOFF.md`.

SSH directive-case simplification checkpoint (2026-08-06, uncommitted): fresh
Sol/xhigh goal `019fd72a-edab-7210-9952-2023cd18c833` reviewed the complete
builder delta through separate reuse, quality, and efficiency lenses. The
repair already reuses the resolver's existing ASCII directive validation,
canonicalization, sanitized-error, and public runner seams. Lowercasing the
validated directive name once before recognizing `user` and `hostname` is the
smallest readable implementation; values remain case-sensitive except for the
established canonical hostname lowercase. No duplicated production logic,
unnecessary abstraction, recurring work, or worthwhile code/test change was
found, so the builder implementation was intentionally retained.

Fresh focused proof passes **49 / 0** with **128** expectations. The exact
nine-file SSH/provisioning/routing/context/session matrix passes **335 / 0**
with **1,432** expectations outside the socket-restricted sandbox. Its
restricted run was **326 / 9**; all failures were the established `EPERM`
refusal to bind temporary Unix sockets. Core TypeScript, all five byte-exact
approved product strings, diff hygiene, empty-index custody, branch/base,
version 0.1.7, and unchanged UI/example source pass. This is a simplification
checkpoint, not final review or smoke success. A fresh independent **0 MUST / 0
SHOULD** review and the approved smoke rerun remain required. No remote action,
configuration access, stage, commit, push, install, cutover, or unrelated
`HANDOFF.md` read/write occurred.

SSH directive-case final independent review closure (2026-08-06,
uncommitted): fresh Sol/xhigh reviewer goal
`019fd72f-e51e-71b2-a9dc-649954b579dc` completed deep-review Phase 1,
stopped, and received explicit confirmation before inspecting the
implementation in Phase 2. OpenSSH's authoritative `ssh_config(5)` contract
states that directive keywords are case-insensitive while arguments are
case-sensitive. The reviewed parser admits only the same ASCII setting-name
alphabet under its non-Unicode `/i` regex, lowercases the validated name once,
and detects case-variant `user` and `hostname` duplicates after normalization.
Values remain unchanged except for the established canonical-hostname
lowercase operation. Hostile aliases, malformed lines, controls, missing or
duplicate fields, output bounds, sanitized errors, exact product copy, and
pre-mutation custody remain intact.

The final independent verdict is exactly **0 MUST / 0 SHOULD**. Fresh SSH
proof passes **49 / 0** with **128** expectations; core TypeScript passes. The
exact nine-file matrix passes **335 / 0** outside the socket-restricted
sandbox. Its final serialized (`--max-concurrency=1`) run recorded **1,433**
expectations; a prior serialized run and the sum of fresh per-file runs
recorded **1,432**. The earlier **1,430 / 1,432** checkpoint difference is
reconciled as timing telemetry: `context-hosting.test.ts`'s awaited
`eventually` helper deliberately retries synchronous `expect` callbacks and
Bun counts each caught transient assertion. All call sites await the helper,
it accepts no async callback, and it either observes success or rethrows at
its deadline, so no assertion or test work is lost and the stable result is
**335 / 0**.

Diff hygiene, empty index, branch/base/HEAD, version 0.1.7, all five exact
product strings, and unchanged UI/example source pass. The approved smoke
stopped locally before any remote mutation; the approved `dev-brian` smoke
rerun is the only remaining Arc F gate before final local gates and commit.
This review performed no remote action or configuration access and did not
stage, commit, push, install, cut over, or read/write unrelated `HANDOFF.md`.

Approved-smoke external-auth blocker (2026-08-06, uncommitted): the first
post-review rerun passed identity resolution and then stopped locally because
the smoke harness had overridden Tend's short production SSH runtime root with
macOS's long per-user temporary path, making its derived ControlPath exceed
OpenSSH's Unix-socket bound. Production already defaults to
`/tmp/tend-ssh-<uid>`; only the temporary smoke harness was changed to use an
equally short unique `/tmp` root. No remote command or write had begun.

The next approved rerun again stopped before the first remote preflight command
because the SSH master could not become ready. A direct read-only reachability
check exposed the external cause: gcloud's IAP proxy could not refresh the
current authentication token non-interactively and requested `gcloud auth
login`. The harness had not yet marked either generated remote root as owned,
so it performed no artifact upload, remote directory creation, daemon start,
context sync/activation, routed operation, signal, or cleanup. The approved
smoke remains blocked solely on Brian reauthenticating gcloud; its remote-write
authorization remains otherwise unchanged.

Authenticated smoke startup-budget repair checkpoint (2026-08-06,
uncommitted): after Brian reauthenticated gcloud, a direct diagnostic using
BatchMode and ConnectTimeout reached `dev-brian` successfully in about 7.9
seconds. The Tend smoke itself then stopped locally in ControlMaster readiness
before issuing any remote command or write. Its eight exponential readiness
checks covered only a few seconds, so the live master became available after
Tend had already failed closed.

The local TDD repair gives ControlMaster readiness an explicit approximately
15-second retry-wait budget. A master becoming ready after eight virtual seconds
now succeeds through the public connection interface, while a never-ready
master remains bounded below 15 seconds of readiness waits, is retired through
TERM/KILL/observed exit, starts no background reconnect, and accepts no work
after shutdown. The focused SSH transport suite passes **50 / 0** with **137**
expectations and core TypeScript passes. The approved smoke has not been rerun;
fresh simplification and independent review remain required before that rerun.
This repair performed no remote command, remote write, configuration access,
stage, commit, push, install, cutover, UI/version change, or unrelated
`HANDOFF.md` action.

Lead verification passes the exact serialized nine-file SSH/provisioning/
routing/context/session matrix at **336 / 0** with **1,442** expectations
outside the socket-restricted sandbox. The restricted first run was **327 / 9**;
all nine failures were the established `EPERM` refusal to bind temporary Unix
sockets, and the identical outside-sandbox run is wholly green. Core
TypeScript, diff hygiene, empty-index custody, branch/base/HEAD, version 0.1.7,
all five exact product strings, and unchanged UI/example source pass. This is
still a local repair checkpoint, not smoke success or final review.

Startup-budget repair simplification checkpoint (2026-08-06, uncommitted):
fresh Sol/xhigh goal `019fd750-6373-7440-88d8-19349684d1c2` reviewed only the
new ControlMaster readiness budget and its custody proof through separate
reuse, quality, and efficiency lenses. No shared retry helper matches this
policy without coupling independent backoffs. The named 15,000ms budget,
immediate first check, capped exponential delay, and pre-sleep budget guard are
already the smallest cohesive production implementation. The test deliberately
keeps the public approximately-15-second behavioral bound instead of pinning
the current 14,575ms schedule sum, so a behavior-preserving backoff refactor
will not fail an implementation-detail assertion. No production or test change
was warranted and the builder implementation was intentionally retained.

Fresh SSH proof passes **50 / 0** with **137** expectations. The exact
serialized nine-file matrix passes **336 / 0** with **1,441** expectations
outside the socket-restricted sandbox. Its restricted first run was **327 / 9**
with **1,391** expectations; every failure was the established `EPERM` refusal
to bind a temporary Unix socket. Core TypeScript, diff hygiene, the empty
index, branch/base/HEAD, version 0.1.7, all five exact product strings, and
unchanged UI/example source pass. A fresh independent **0 MUST / 0 SHOULD**
review and the already approved smoke rerun remain required. No remote action,
configuration access, dependency installation, stage, commit, push, install,
cutover, UI/version change, or unrelated `HANDOFF.md` read/write occurred.

Startup-budget final independent review closure (2026-08-06, uncommitted):
fresh Sol/xhigh reviewer goal `019fd755-c025-7803-b428-e9d4144404d3`
completed deep-review Phase 1, stopped, and received explicit confirmation that
15,000ms is a bounded readiness-sleep policy rather than a strict wall-clock
deadline inclusive of separately bounded `ssh -O check` calls. Phase 2/3 found
exactly **0 MUST / 0 SHOULD**. The immediate probe, capped exponential waits,
pre-sleep budget guard, and last legal probe admit the observed approximately
7.9-second IAP startup while keeping never-ready startup bounded. Exact
generation/shutdown checks still surround every awaited boundary; failed
startup owns one child through TERM/KILL/observed exit, installs no automatic
reconnect, and shutdown refuses later admission. Established-master reconnect
and forward-registration laws remain unchanged.

Fresh SSH proof passes **50 / 0** with **137** expectations. The restricted
serialized nine-file matrix was **327 / 9** with **1,389** expectations; all
nine failures were the established temporary Unix-socket `EPERM` boundary. The
identical approved outside-sandbox matrix passes **336 / 0** with **1,439**
expectations. Core TypeScript, all five exact centralized product strings,
diff hygiene, the empty index, branch/base/HEAD, version 0.1.7, and unchanged
UI/example source pass. The definitive report will be
`/private/tmp/tend-arc-f-startup-budget-final-review.md`; the same reviewer will
re-read this exact append and include it in the deterministic excluding-
`HANDOFF.md` worktree manifest before signing. The approved smoke has not been
rerun. No remote/configuration action, dependency installation, stage, commit,
push, install, cutover, UI/version change, or unrelated `HANDOFF.md` read/write
occurred.

Second startup-budget diagnostic and local calibration checkpoint (2026-08-06,
uncommitted): after the fully reviewed 15-second repair, the approved smoke
again stopped locally before any remote command or write. Root then launched
the exact verbose production-shape `ssh -M -N ...` master with a unique local
control socket. The master became healthy only after Tend's 15-second gate had
expired; `ssh -S <unique socket> -O check` then returned `Master running`.
Root sent `-O exit`, observed the child exit, and removed the empty unique
local diagnostic directory. The diagnostic issued no remote command or write.

Strict vertical TDD moved the existing public late-readiness tracer from eight
to twenty virtual seconds and required observable admission below 30,000ms of
scheduled readiness waiting. It proved RED at **49 / 1** with **134**
expectations under the 15,000ms policy. The minimal production change raises
only the named readiness-wait budget to 30,000ms; immediate checking, capped
exponential delay, the pre-sleep guard, and no final oversleep remain intact.
The never-ready public proof now asserts only the behavioral **>29,000ms** and
**<30,000ms** window, not an exact delay vector or sum, while retaining one
spawn, TERM then KILL, actual observed exit, no reconnect after a turn, and
post-stop admission refusal. The focused SSH suite passes **50 / 0** with
**137** expectations and all core/UI/example TypeScript checks pass.

The approved smoke has **not** rerun after this local calibration. Fresh
simplification and independent review remain required before it does. This
calibration performed no remote action or write, configuration access,
dependency installation, stage, commit, push, install, cutover, interface,
copy, UI, version 0.1.7, or unrelated `HANDOFF.md` change.

Lead verification passes the exact serialized nine-file SSH/provisioning/
routing/context/session matrix at **336 / 0** with **1,442** expectations
outside the socket-restricted sandbox. The restricted first run was **327 / 9**
with **1,391** expectations; all nine failures were the established `EPERM`
refusal to bind temporary Unix sockets. Focused SSH remains **50 / 0** with
**137** expectations. Core/UI/example TypeScript, all five exact product-copy
owners, diff hygiene, the empty index, branch/base/HEAD, version 0.1.7, and
unchanged UI/example source pass. This remains a local calibration checkpoint,
not smoke success or final review.

Fresh simplification goal `019fd76b-0093-7ed3-9660-59eb04d2e297` found no
worthwhile code or test change. Reuse found no shared retry utility with the
same policy; quality found the single named 30,000ms budget and behavior-first
bounds clearer than another abstraction or an exact schedule assertion; and
efficiency retained the immediate check, capped sleeps, and pre-sleep guard
without overshoot. Fresh SSH proof passes **50 / 0** with **137** expectations,
all TypeScript surfaces pass, and the identical serialized nine-file matrix is
**336 / 0** with **1,444** observed expectations outside the socket sandbox.
Its restricted run was **327 / 9** with **1,392** expectations, with exactly
the established nine Unix-socket `EPERM` failures. Diff hygiene, empty-index
custody, branch/base/HEAD, version 0.1.7, exact product-copy ownership, and
unchanged UI/example source pass. Independent review and the approved smoke
rerun remain; this pass performed no remote or configuration action and did
not stage, commit, push, install, cut over, or read/write unrelated
`HANDOFF.md`.

30-second readiness calibration final independent review closure (2026-08-06,
uncommitted): fresh Sol/xhigh reviewer goal
`019fd76e-ab13-7f71-b2e8-2cfa688ea56a` completed deep-review Phase 1, stopped,
and received explicit confirmation of the intended policy. The 30,000ms limit
is accumulated scheduled readiness sleep, excluding separately bounded and
cancellable `ssh -O check` latency. A successful last legal probe admits only
after the exact generation and shutdown checks plus forward validation; a
failed last legal probe fails closed. Failed startup still owns one child
through TERM, KILL, and observed exit, schedules no automatic reconnect, and
shutdown refuses later admission. An explicit later open-pool call may retry,
while established-master reconnect, forward-registration, retirement,
concurrency, and shutdown laws remain unchanged.

Phase 2/3 found exactly **0 MUST / 0 SHOULD**. The public late-readiness tracer
proves success after 20,000 virtual milliseconds and below the 30,000ms sleep
budget. The never-ready proof remains behavior-first at **>29,000ms** and
**<30,000ms**, without pinning an exact delay schedule or probe count, while
retaining one spawn and complete failure custody. Fresh SSH proof passes
**50 / 0** with **137** expectations. The restricted serialized nine-file
matrix was **327 / 9** with **1,392** expectations; all nine failures were the
established temporary Unix-socket `EPERM` boundary. The identical approved
outside-sandbox matrix passes **336 / 0** with **1,441** observed expectations;
the stable behavioral count is 336 and awaited `eventually` retries account
for expectation-count variance. Core/UI/example TypeScript, all five exact
centralized product-copy owners, diff hygiene, empty-index custody,
branch/base/HEAD, version 0.1.7, unchanged UI/example source, and chronological
documentation placement pass. The reviewer will re-read these exact final
bytes, record `/private/tmp/tend-arc-f-readiness-30s-final-review.md`, and sign
the deterministic excluding-`HANDOFF.md` worktree manifest at
`/private/tmp/tend-arc-f-readiness-30s-reviewed-manifest.txt`. The approved
smoke has not rerun. No remote/configuration action, dependency installation,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F approved smoke root-cause diagnosis (2026-08-06, uncommitted)

The approved infrastructure smoke remains deliberately model-free and
repository-free: it launches the synthetic executable `true` through a fake
terminal and verifies Tend transport, routing, attach, kill, and cleanup. It
spends no model tokens. A later Arc G real-agent smoke will target
`/Users/brianmeier/dev/michiadas` and select the cheapest model actually
advertised by the installed Pi CLI.

The first retained smoke rerun failed in guard preflight at unique remote root
`/tmp/tend-arc-f-smoke-524bb49ab732`; an exact literal-path lookup proved that
root absent. Five separately owned exact-master timing probes then became ready
in 2,585--3,101ms and retired their unique local sockets. A second instrumented
smoke reproduced the failure and proved the master exited 255 after 4,045ms,
while Tend masked that exit until its 30-second readiness budget expired. A
final bounded diagnostic captured the cause: the smoke's 88-byte control path
was accepted by Tend's `<100` guard, but OpenSSH appended the temporary suffix
`.9qTJNsV78LgA3z3Q`; the resulting 106-byte bind path failed with
`unix_listener: path ... too long for Unix domain socket`. The unique root
`/tmp/tend-arc-f-smoke-5e252ca05539` was never created because failure preceded
the first remote command or write.

This falsifies another timeout increase as a repair. Two separate local gaps
are now explicit: the smoke harness still needs a genuinely short SSH runtime
directory, and production must not accept a control path that OpenSSH cannot
bind or mask a pre-readiness master exit for the remainder of the wait budget.
No product source/test change, remote write, model invocation, configuration
access, dependency installation, stage, commit, push, install, cutover,
UI/version change, or unrelated `HANDOFF.md` action occurred during diagnosis.

## Arc F ControlMaster path/exit repair checkpoint (2026-08-06, uncommitted)

Brian approved the robust repair. Sol/xhigh builder goal
`019fd78d-e4dc-7870-91ed-9fd92060978f` followed strict behavior-first TDD.
Before any production edit, two 87-byte ControlPaths (one ASCII, one whose
UTF-16 length was shorter but whose UTF-8 encoding was not) incorrectly
spawned, and a master that had already exited consumed 35 readiness checks.
The focused RED was **50 pass / 3 fail** with **146** expectations. A custody
audit then strengthened the early-exit proof: a pending `ssh -O check` must
observe cancellation and settle before `ensureMaster()` rejects. That caught
the first draft at **52 pass / 1 fail** with **154** expectations instead of
allowing an admitted check process to outlive startup.

Production now refuses a ControlPath above **86 encoded UTF-8 bytes** before
directory creation or process spawn. The explicit bound is macOS's 104-byte
`sockaddr_un.sun_path` storage minus OpenSSH's observed 17-byte bind-time
suffix minus the terminating NUL; the unchanged default 32-hex digest path is
well inside it. Each master generation creates one normalized, non-rejecting
exit observer. Before readiness, exit aborts the admitted readiness check or
forward command through its existing short-command signal and drain seam; only
the pure readiness sleep is raced. The failure is not published until that
command drain and the existing TERM/KILL/observed-exit retirement complete.
After readiness, the same observer retains the established one-time
reconnecting transition. The public failure remains exactly
`The machine "brian@dev.internal" is unreachable.` and does not reflect SSH
stderr. The 30,000ms readiness policy, retry semantics, interface, product
copy, and default digest are unchanged.

The final focused SSH file passes **53 / 0** with **157** expectations. Core,
UI, and example TypeScript all pass. The exact supplied serialized nine-file
matrix passes **338 / 0** with **1,396** observed expectations outside the
socket sandbox; its restricted run is **330 / 8**, with the eight failures at
the established temporary Unix-socket `EPERM` boundary. The currently supplied
path set contains 53 SSH behaviors plus 285 existing behaviors; this exact
**338** total differs from the historical **336** ledger count and was reported
to the lead rather than normalized away.

Only unrelated test fixtures that intentionally exercise later custody or
forwarding behavior moved their SSH runtime roots to unique short `/tmp`
directories. The approved smoke harness now derives at most a 66-byte
ControlPath under unique `/tmp/tf-<nonce>-XXXXXX/{g,m,c}` roots, and all
temporary DEBUG stderr/timing instrumentation is removed. Its parser check
passes; exact harness SHA-256 is
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
The smoke was not run in this repair slice. No SSH/remote action, configuration
access, dependency installation, stage, commit, push, install, cutover,
interface/copy/UI/version change, or unrelated `HANDOFF.md` read/write
occurred. Fresh simplification and independent review remain before the
approved smoke rerun.

## Arc F ControlMaster path/exit repair simplification (2026-08-06, uncommitted)

Fresh Sol/xhigh goal `019fd7a2-e42c-7cf0-8a04-22b2eb72a484` reviewed only the
approved socket-byte and early-exit repair through separate reuse, quality, and
efficiency passes. Reuse found no shared helper with this generation, abort,
forward-registration, and reconnect lifecycle; extracting the observer or
retry policy would add coupling without removing behavior. Quality confirmed
that the **86-byte UTF-8** ControlPath guard is the exact inclusive portable
bound and runs before directory creation or process spawn. The ASCII and
multibyte 87-byte refusals prove public behavior rather than an internal
constant. One normalized non-rejecting master-exit observer aborts and joins
admitted readiness/forward commands, transitions a published master only once,
and retains established reconnect and shutdown semantics. Efficiency confirmed
that only pure sleep is raced while command drains remain joined; there is no
duplicate process observation, spawn, reconnect, or cleanup work worth
removing. No production, test, or smoke-harness change was warranted.

Fresh focused SSH proof passes **53 / 0** with **157** expectations and core
TypeScript passes. Provisioning composition first produced the established
sandbox-only Unix-socket `EPERM` result at **14 / 1** with **64** expectations;
the identical approved outside-sandbox run passes **15 / 0** with **67**
expectations. Scoped diff hygiene passes. The unique smoke runtime remains at
most 66 ControlPath bytes and its unchanged SHA-256 is
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
Independent review and the approved smoke rerun remain. This pass performed no
SSH/remote action, smoke, configuration access, dependency installation,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write.

## Arc F ControlMaster path/exit final independent review: GO (2026-08-06, uncommitted)

Fresh Sol/xhigh reviewer goal `019fd7a7-e404-7c80-8d94-0d551d734cfe`
completed deep-review Phase 1, stopped, and received explicit confirmation of
the intended boundary and lifecycle. The **86 encoded-byte** ceiling is
inclusive: Apple's current XNU and the installed macOS SDK declare a 104-byte
`sockaddr_un.sun_path`, while current upstream and locally observed OpenSSH
uses a one-dot plus 16-character temporary bind suffix. The final byte is
reserved for NUL. The 30,000ms policy remains accumulated scheduled readiness
sleep rather than total wall clock. Injected SSH runners are required to honor
their supplied abort signal; the production runner is authoritative.

Phase 2/3 found exactly **0 MUST / 0 SHOULD**. The byte check occurs before
directory creation or spawn and uses UTF-8 rather than UTF-16 length. Both
ASCII and multibyte 87-byte public refusals are pinned; ordinary valid-path
admission remains covered, and the inclusive arithmetic is direct enough that
another fixture at the exact implementation constant would not add a distinct
failure mode. Each master generation has one normalized lifecycle observer.
A pre-ready normal exit aborts and joins the admitted check or startup forward,
then joins master retirement and returns only the approved sanitized sentence,
without automatic reconnect. A post-ready normal exit retains the established
bounded reconnect. Rejected observation fails closed and remains shutdown-
owned. Child identity and closed-state checks prevent stale generations,
duplicate ready publication, or duplicate reconnect; shutdown shares the same
registered drains.

Fresh focused SSH proof passes **53 / 0** with **157** expectations. The
adjacent provisioning pair first reproduced only the established sandbox Unix-
socket `EPERM`, then passed identically outside that restriction at **43 / 0**
with **242** expectations. The exact nine-file SSH/provisioning/routing/
context/session matrix passes **339 / 0** with **1,458** observed expectations
outside the socket sandbox. This executable total supersedes the earlier
checkpoint's 338 transcription; no test was skipped. Core, UI, and example
TypeScript all pass. Diff hygiene, empty-index custody, branch
`claude/fresh-canvas`, HEAD/base
`7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`, version 0.1.7, exact centralized
product copy, and unchanged UI/example source pass.

The approved smoke harness parses without execution, contains no temporary
debug runner, and remains SHA-256
`115e5f3f4063839d1c63bd6d4ca34c41855aa246f1458307db91f99d9459e595`.
Its maximum ControlPath is 66 bytes, and its local and remote cleanup targets
remain unique, owner/type/symlink/process validated, and exact. Arc F's smoke
remains synthetic, model-free, and repository-free; Arc G later owns the
`/Users/brianmeier/dev/michiadas` real-agent smoke with the cheapest model
advertised by the installed Pi CLI. The final reviewer will hash these exact
appended bytes before signing the report. No smoke, SSH/remote action,
configuration access, dependency installation, stage, commit, push, install,
cutover, interface/copy/UI/version change, generated-artifact read, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F approved smoke missing-client diagnosis (2026-08-06, uncommitted)

The reviewed model-free smoke reached canonical machine
`brian_theoai_ai@dev-brian`, published `reconnecting` then `ready`, and entered
provision/sync/activate under unique root
`/tmp/tend-arc-f-smoke-8695edd630bf`. It then observed a merged
`arc-f-smoke` declaration but failed before routed work because
`clientForContext("arc-f-smoke")` was undefined. The harness entered its
validated targeted cleanup; exact local and remote literal-path checks proved
the unique root and both local temporary roots absent. No routed call, model,
repository checkout, configuration access, stage, commit, push, install, or
cutover occurred.

Fresh read-only Sol/xhigh diagnosis goal
`019fd7b7-1a1e-7d00-a34e-bef0b7cdab2f` reproduced the state three times and
identified a harness error rather than a product liveness defect.
`syncContext` intentionally publishes durable ownership and a blank
reconnecting card before daemon admission; an exact transient machine-
unreachable result therefore resolves with the declaration visible and no
client. Production context hosting owns recovery through its default 500ms
poll, which re-enters the same sync until the machine daemon succeeds. The
smoke bypassed that owner by calling the coordinator once, and its passive
context-id predicate could not drive recovery. A second explicit sync after a
one-shot fake failure converged to the exact client and completed sync/
activation in all three reproductions.

No production or harness change has been made at this checkpoint. The
recommended repair is a behavior-level real Context Hosting plus coordinator
retry test and a bounded active smoke sync loop that waits for the routed
client, with production code, interfaces, copy, and retry ownership unchanged.

## Arc F hosting-owned smoke readiness repair (2026-08-06, uncommitted)

Goal `019fd7c1-d6e1-7f33-9ca3-05e207835ad6` implemented the approved
harness-only repair while locking down the production retry owner. The new
behavior-level characterization uses real `startContextHosting` and real
`createRemoteContextCoordinator`: its fake gateway refuses the first daemon
admission with the exact canonical unreachable sentence, so the first manual
hosting tick leaves the declaration reconnecting and unroutable. A second tick
over the unchanged directory re-enters the same sync, obtains a valid client,
completes `host.sync` and `host.activate`, and converges the merged context to
`frame: null`. Production source and interfaces did not change.

Before the harness edit, a throwaway tracer using the real coordinator
reproduced the old predicate and exited 1 at the exact assertion
`RED: the old merged-id readiness predicate admitted routed work without a
client`; the tracer was deleted afterward. `/private/tmp/tend-arc-f-smoke.ts`
now creates one immutable sync input and performs at most three completed sync
attempts, sleeping 500ms only between attempts. It never abandons an in-flight
sync, requires `clientForContext` before routing, and then requires the merged
`arc-f-smoke` context to have `frame: null`. The harness still launches only
synthetic `true`, uses no model or repository, and retains the unique validated
`/tmp` roots and exact cleanup. Its new SHA-256 is
`9db0223c25e95dce2b4c1d2604ac309d42c5327010a26621aa3cc03e6ff5d7d9`.

Focused recovery proof passes **1 / 0** with **6** expectations; the complete
Context Hosting file passes **70 / 0** with **430** expectations. The adjacent
remote-contexts, SSH, provisioner, and adversarial provisioner matrix passes
**137 / 0** with **601** expectations outside the socket-restricted sandbox.
The sandbox's sole earlier failure was its expected Unix-socket `EPERM`; the
isolated provisioner rerun also passed **15 / 0** with **67** expectations.
Core, UI, and example TypeScript pass, the smoke parser passes without
execution, and scoped diff hygiene passes. No smoke, SSH/remote action,
configuration access, dependency installation, stage, commit, push, install,
cutover, generated-artifact access, or unrelated `HANDOFF.md` read/write
occurred.


## Arc F hosting-owned smoke readiness simplification (2026-08-06, uncommitted)

Goal `019fd7c8-d615-72f3-8a47-3a6f2fa38a5b` completed separate reuse,
quality, and efficiency passes over only the new hosting-owned recovery test
and approved smoke harness. Reuse found that the existing
`sshContextSource`, `eventually`, real Context Hosting, and real remote
coordinator seams already form the smallest honest behavior proof; no helper
or abstraction was added. Quality removed the redundant
`machineForContext` map assertion: the characterization now stays centered
on first-tick unroutable/reconnecting state, a second unchanged hosting tick,
the exact `host.sync` then `host.activate` calls, and final `frame: null`.
Production source and interfaces remain unchanged.

Efficiency retained the direct three-attempt loop and 500ms inter-attempt
sleep. Each sync finishes before the next begins, the final attempt does not
sleep, routed work remains gated first on a concrete client and then on the
ready merged frame, and constants or a retry abstraction would add ceremony
without reuse. The one concrete lifecycle gap was in the harness: its merger
is now retained and explicitly stopped after the coordinator drains. The test
cleanup order remains host, coordinator, merger, writer, then its unique root.
The harness still launches only synthetic `true`, uses no model or repository,
and preserves its exact validated local and remote cleanup.

Focused recovery proof passes **1 / 0** with **5** expectations; the complete
Context Hosting file passes **70 / 0** with **428** expectations. The exact
remote-contexts, SSH, provisioner, and adversarial provisioner matrix passes
**137 / 0** with **601** expectations outside the socket-restricted sandbox;
the restricted run reproduced only its known temporary Unix-socket `EPERM`.
Core TypeScript, smoke parsing without execution, scoped diff hygiene, and
empty-index custody pass. The simplified harness SHA-256 is
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
No smoke, SSH/remote action, configuration access, dependency installation,
stage, commit, push, install, cutover, production/interface/copy/UI/version
change, generated-artifact access, or unrelated `HANDOFF.md` read/write
occurred.

## Arc F hosting-owned smoke readiness final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd7cd-5244-73b3-a283-fac5eb1cd58a` reconstructed the repair before
execution and stopped after Phase 1. The lead explicitly confirmed that the
smoke is bounded by at most three fully settled sync attempts rather than a
wall-clock race, and that two deterministic calls to the exact production
`tick` seam are the intended proof of hosting-owned retry; the default 500ms
timer itself is not under test.

Phase 2 verified the confirmed data flow without finding a second retry owner.
The first real Context Hosting/coordinator tick durably declares the unchanged
SSH context, swallows only the exact canonical unavailable result into a
reconnecting frame, and exposes no routed client. The second unchanged tick
obtains the client, performs exactly `host.sync` then `host.activate`, and the
machine stream converges that context to `frame: null`. The harness similarly
uses one immutable input, at most three fully awaited attempts with 500ms only
between attempts, a concrete-client gate followed by a context-scoped
`frame: null` gate, and coordinator-before-merger shutdown. It remains
synthetic `true`, model-free, and repository-free; Arc G retains the separate
`/Users/brianmeier/dev/michiadas` cheapest-Pi-model policy.

Fresh independent proof passes the focused characterization at **1 / 0** with
**5** expectations, the combined Context Hosting/coordinator matrix at
**111 / 0** with **630** expectations, and the exact adjacent coordinator,
SSH, provisioner, and adversarial-provisioner matrix at **137 / 0** with
**601** expectations. The executable 630 total supersedes the supplied 628
checkpoint transcription. Core, UI, and example TypeScript pass. Parser-only
smoke bundling passes without execution; the harness remains SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
Diff hygiene and empty-index custody pass. Artifact-name custody finds exactly
the three ignored generated outputs and no stale monolith; no generated
artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation, stage,
commit, push, install, cutover, production/interface/copy/UI/version change,
generated-artifact content read, or unrelated `HANDOFF.md` read/write occurred.

## Arc F transaction-lock release diagnosis (2026-08-06, uncommitted)

The reviewed model-free, repository-free smoke was executed after the
hosting-owned retry repair. Three fully awaited sync attempts each remained
declaration-only and ended at the concrete-client assertion; targeted cleanup
removed the exact unique remote and local roots. Read-only Sol/xhigh diagnosis
goal `019fd7d9-83c7-7be0-abd1-873a8b361fc0` traced every collapsed failure
path and ranked the runtime upload deadline, install, lock custody, and daemon
health as falsifiable candidates.

One approved single-attempt diagnostic temporarily wrapped the existing
reviewed runner with safe stage names, elapsed time, and exit status only; it
logged neither argv nor stdin. The 40,044,453-byte runtime upload completed in
4,969ms, runtime installation in 1,334ms, and the bundle, activation, daemon
health, and other provisioning commands all succeeded. This falsified the
60-second upload/install hypothesis. Failure occurred only while releasing the
transaction lock: after Tend retired the local multiplexed SSH slave, all 150
ownership polls still reported `mine` at roughly 440–530ms each, so the
release failed closed and the coordinator correctly exposed no routed client.

The exact defect is a false custody assumption at the `spawnRemote` seam:
killing a multiplexed slave process does not close the ControlMaster-owned
remote session, so the remote holder survives until the entire connection
pool stops. Pool shutdown did retire it; a subsequent read-only `/proc` scan
found no exact `tend-lock-holder` process for any `/tmp/tend-arc-f-smoke-*`
root. Targeted cleanup succeeded, and the temporary diagnostic changes were
reversed byte-for-byte. The reviewed harness SHA-256 is again
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
No model, repository, configuration, dependency installation, stage, commit,
push, install, or cutover was involved.

## Arc F exact remote transaction-lock stop repair (2026-08-06, uncommitted)

Builder goal `019fd7ee-07ea-7151-ac91-532caaf1d5f0` implemented Brian's
approved exact-stop option. The strict provisioner-level RED first completed a
healthy daemon join while making local `SshProcess.kill` settle without
retiring the remote lock owner. The old 150-inspection release loop rejected
instead of issuing `tend-lock-stop`, so the new test failed for the diagnosed
ControlMaster custody defect before production code changed.

Release now retires the local child, but attempts exact remote cleanup even
when that local retirement fails. If the first lock inspection still proves
`mine`, one bounded on-host stop re-proves the regular non-symlink lock, owner,
mode, size, wanted token, recorded uid, exact candidate inode, `/proc` uid,
and byte-exact full holder argv immediately before TERM and again immediately
before KILL. TERM waits up to 2 seconds and KILL up to 1 second on-host. The
holder trap may clean its names; otherwise final inspection accepts only
missing or a validated busy successor, recovers only the exact stale old
owner, and rejects remaining mine or ambiguity. The latency-amplified 150 SSH
polls are gone; the existing 60-second command deadline, no-lease policy,
primary/release aggregate ordering, and forward-after-release boundary remain.

Executable adversarial coverage proves no signal for wrong token, pathname
owner uid, recorded uid, mode, symlink, candidate inode, `/proc` uid, or full
cmdline; TERM success; full identity reproof before KILL; fail-closed survival
after KILL; exact stale recovery when names remain; and no forwarding on local
custody, remote-stop transport, or live-owner failures. It also pins the race
where a validated successor wins after the initial mine inspection: a
non-zero exact stop plus final busy succeeds without signalling, unlinking, or
recovering the successor. Unexpected holder exit still aborts later mutation,
then recovers only its exact stale names. A shell-test subtlety found during
GREEN was fixed explicitly: every identity predicate returns on failure rather
than relying on `set -e` inside an `&&` function context.

The final focused provisioner pair passes **51 / 0** with **296** expectations
outside the local Unix-socket sandbox. The exact ten-file SSH, provisioning,
ownership, routing, context, and session union passes **372 / 0** with **1,463**
expectations. Core, UI, and example TypeScript pass; scoped whitespace/diff and
empty-index custody pass. `docs/rebuild-plan.md` now describes explicit exact
remote retirement instead of the disproved channel-close assumption. No
smoke, SSH/remote action, model, repository, configuration access, dependency
installation, generated-artifact read/write, stage, commit, push, install,
cutover, public SDK/product copy/UI/version change, or unrelated `HANDOFF.md`
read/write occurred. Fresh simplification and independent review remain.

## Arc F exact remote transaction-lock stop simplification (2026-08-06, uncommitted)

Fresh simplification goal `019fd801-f4a0-73e2-993f-b8b77242b33e` completed
separate reuse, quality, and efficiency passes over the exact-stop repair.
Reuse retained the private `/proc` and signal-command injection seam because it
executes the production shell against controlled process identity; no existing
helper carries the same token, inode, uid, and complete-argv proof. Extracting
the repeated predicates across separate remote invocations would add coupling
without removing target work. Efficiency retained one release inspection and
the bounded on-host TERM/KILL waits; the old SSH round-trip poll loop remains
absent.

Quality corrected the holder comment that still claimed closing a local
multiplexed slave necessarily ends its remote process. Four shell-source shape
assertions were replaced with behavior: after TERM the fake holder changes its
NUL-delimited `/proc` cmdline, and the real stop script re-reads that identity,
issues no KILL, leaves the lock untouched, and exits for the final inspection
to classify. Existing executable cases still prove exact refusal for every
ambiguous identity, TERM success, bounded KILL, survival failure, and successor
preservation. The production stop and release behavior, error ordering,
60-second command deadline, no-lease rule, public interface, and forward-only-
after-release boundary are unchanged.

Fresh focused proof passes **51 / 0** with **293** behavior-focused
expectations. The explicit ten-file union — `machine-ssh`, both
`machine-provisioner` files, `provision-activation`, `remote-ownership`,
`remote-hosting`, `remote-routing`, `remote-contexts`, `context-hosting`, and
`session-host` tests — passes **372 / 0** with **1,607** observed expectations
outside the local Unix-socket sandbox. This also corrects the builder ledger's
“nine-file” label; its 372 behavioral total already described these ten paths.
Core, UI, and example TypeScript pass. Scoped whitespace/diff hygiene and the
empty-index custody check pass. No smoke, SSH/remote action, model, repository,
configuration access, dependency installation, generated-artifact access,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F exact remote transaction-lock stop final review (2026-08-06, uncommitted)

Independent Sol/xhigh deep-review goal
`019fd80a-a8d2-71b0-8530-39658e562339` reconstructed the exact-stop repair,
its SSH custody seam, transaction cancellation, shell behavior, successor
races, stale-name recovery, and error ordering before execution, then stopped
at the mandatory Phase 1 boundary. The lead explicitly confirmed that the
stop command's status is provisional: release is proved only by final missing,
validated busy, or successfully recovered exact stale state. The lead also
confirmed the portable same-uid threat boundary; pidfd-grade proof-to-signal
atomicity is outside the kernel-3.10 SSH shell contract.

Phase 2 verified that local holder retirement failure is retained without
short-circuiting exact remote cleanup. `tend-lock-stop` re-proves the regular
non-symlink lock, owner, mode, size, wanted token, recorded uid, exact candidate
inode, `/proc` uid, and byte-exact full argv immediately before TERM and again
before KILL. Its bounded on-host waits preserve the 60-second command policy.
The holder trap and final exact inspection/recovery never signal or unlink a
validated successor; remaining mine, ambiguity, recovery failure, and transport
loss fail closed. Transaction failure remains first, release failure stays
visible, lock loss aborts and joins admitted mutation, and forwarding occurs
only after proved release.

Fresh focused proof passes **51 / 0** with **293** expectations outside the
local Unix-socket sandbox; the restricted run reproduced only its known
temporary-socket `EPERM`. The explicit ten-file union passes **372 / 0** with
**1,605** observed expectations; this executable total supersedes the prior
1,607 checkpoint transcription. Core, UI, and example TypeScript pass.
`git diff --check`, empty-index custody, product-copy centralization, and the
three-way 0.1.7 version agreement pass. Artifact-name custody finds exactly
the three ignored split outputs and no stale monolithic Linux sidecar; no
generated artifact contents were read.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. No smoke,
SSH/remote action, configuration access, dependency installation, stage,
commit, push, install, cutover, production/interface/copy/UI/version change,
generated-artifact content read, or unrelated `HANDOFF.md` read/write occurred.

## Arc F verified-flow shutdown diagnosis (2026-08-06, uncommitted)

After the exact lock-stop repair received independent GO, root reverified its
52-path manifest, signed report, empty index, diff hygiene, and the unchanged
reviewed smoke harness SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
The approved model-free, repository-free smoke then provisioned its unique
remote root, released the transaction lock, installed forwarding, routed draw,
spawned/attached/killed only synthetic `true`, and reached the `verified`
phase at merged revision 5. No model or project repository was used.

Only shutdown failed: deliberate `coordinator.stop()` abort surfaced a
`DaemonStreamCleanupError` from the accepted snapshot response. Targeted
cleanup still succeeded. A separate read-only SSH check proved the exact
remote root absent and found no matching smoke lock holder; the unique local
roots were absent as well.

Read-only Sol/xhigh diagnosis goal `019fd818-1607-70f0-8400-84b947e8af58`
reproduced the failure twenty times at the project seam and isolated Bun 1.3.5
stream semantics. A local Unix-stream probe proved that abort makes the
pending `reader.read()` and later `reader.cancel()` reject with the identical
stored `DOMException AbortError`, while the server-side response body receives
cancellation. The channel is released; Tend currently misclassifies the
already-errored stream's stored abort as a new cleanup failure. Stop ordering
and the remote transport are not causal.

Recommended behavior-first repair A is pending approval: normalize only the
triple proof that the caller signal is aborted, the primary read and cancel
errors are the same object, and that object is an `AbortError`. A different
cancel error remains `DaemonStreamCleanupError`, preserving the existing
accepted-channel custody invariant. No production/test edit, configuration,
dependency installation, generated artifact access, stage, commit, push,
install, cutover, public interface/copy/UI/version change, or unrelated
`HANDOFF.md` action occurred during this diagnosis.

## Arc F stored-AbortError shutdown repair (2026-08-06, uncommitted)

Builder goal `019fd838-047c-7872-82bd-846375f785f6` implemented Brian's
approved narrow option A. The strict behavior-first test first opened a valid
`hello` / `status` stream, attached the exact fetch signal to its body, errored
the pending read with one stored `DOMException AbortError` on caller abort,
and required `readSnapshots` to settle cleanly with `onClosed` exactly once.
Before production changed, that focused test failed **0 / 1** because the
accepted body cancellation surfaced as a cleanup rejection.

The channel client now normalizes only when the caller signal is aborted, a
primary failure exists, the primary and cancellation failures are the same
object, and that shared object is an `Error` named `AbortError`. It routes that
primary through the existing intentional-abort normalization. A complementary
behavior test proves two independently created `AbortError` objects still
produce `DaemonStreamCleanupError`; the existing plain cancellation-failure
case remains unchanged and green. No coordinator ordering, public type or
interface, product copy, UI, or version changed.

Final adjacent proof passes **53 / 0** with **229** expectations across the
daemon-channel and remote-context suites outside the local Unix-socket
sandbox. The exact eleven-file Arc F union — daemon channel, `machine-ssh`,
both provisioner files, provision activation, remote ownership, hosting,
routing, contexts, context hosting, and session host — passes **384 / 0** with
**1,638** expectations. Core, UI, and example TypeScript pass. Tracked and
task-owned untracked whitespace checks, empty-index custody, product-copy
centralization, and the three-way 0.1.7 version agreement pass. Artifact-name
custody finds exactly the three ignored split outputs and no stale monolithic
Linux sidecar; no generated artifact contents were read.

The remaining runtime proof is the separately reviewed verified-flow smoke,
which this narrow builder deliberately did not rerun. No smoke, SSH or remote
action, configuration access, dependency installation, generated-artifact
read/write, stage, commit, push, install, cutover, unrelated-worktree edit, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F stored-AbortError shutdown simplification (2026-08-06, uncommitted)

Fresh simplification goal `019fd801-f4a0-73e2-993f-b8b77242b33e` completed
separate reuse, quality, and efficiency passes over the narrow shutdown repair.
The production predicate remains inline and unchanged: only an aborted caller
signal plus an existing primary whose error is the identical cancellation
object, where that shared object is an `Error` named `AbortError`, throws the
primary through the existing outer intentional-abort normalization. Extracting
that one-use proof or returning directly would obscure identity/precedence or
bypass the established normalization. Distinct cancellation objects, including
independent `AbortError` instances, remain `DaemonStreamCleanupError`.

The worthwhile reuse change is test-only: one `encodeNdjson` helper now owns
the repeated JSON-lines byte encoding used by the two repair cases and two
adjacent cleanup cases. Explicit envelope sequences and stream lifecycle
controls remain visible, so the tests still assert observable stream behavior
rather than client branch shape. Core TypeScript caught and removed an
unnecessary broad typed-array annotation during the pass; runtime behavior did
not change.

Fresh adjacent proof passes **53 / 0** with **229** expectations. The exact
eleven-file Arc F union passes **384 / 0** with **1,635** observed expectations;
the stable behavior count is unchanged, while the already documented awaited
retry assertions account for expectation telemetry variation from the builder's
1,638. Core, UI, and example TypeScript pass. Tracked and task-owned untracked
whitespace checks and empty-index custody pass. No smoke, SSH/remote action,
configuration access, dependency installation, generated-artifact access,
stage, commit, push, install, cutover, interface/copy/UI/version change, or
unrelated `HANDOFF.md` read/write occurred.

## Arc F clean smoke and root-gate closure (2026-08-06, uncommitted)

The unchanged reviewed smoke harness (SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`)
completed the approved real `dev-brian` flow under unique root
`/tmp/tend-arc-f-smoke-e7a4d5fc6317`. It provisioned and activated the split
runtime, reached a ready merged stream, routed draw, spawned, attached, and
killed only synthetic `true`, verified merged revision 5, stopped the
coordinator cleanly, and completed targeted cleanup. A separate exact
read-only SSH check proved the remote root and matching transaction-lock holder
absent; the unique local roots were absent. This smoke was deliberately
model-free and repository-free. Arc G retains the separately approved real
agent smoke against `/Users/brianmeier/dev/michiadas` using the cheapest model
offered by the installed Pi CLI.

The fresh root gate passes **1,132 / 0** Bun tests across 70 files with 4,848
expectations, **63 / 0** Rust tests, core/UI/example TypeScript, the UI
production build, and two byte-identical consecutive split-sidecar builds.
The final ignored artifacts are the 40,044,453-byte cached Linux runtime gzip
(`f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5`),
the 213,900-byte Linux daemon bundle
(`72c83cf6bac7cf638418f6248d152cf052494f6d395764db811c3d69ea5ae22f`),
and the 60,100,080-byte macOS daemon
(`53b8371fa6ae2a4038eee5ae0381db7690d86a4bb82a7c3aa18fe371a4e45094`).
Rust, Tauri, and wire vocabulary agree on 0.1.7. `git diff --check` and
empty-index custody pass. The known `cargo fmt --check` baseline is unchanged
at 40 hunks.

One broad read-only version search accidentally included truncated text from
the ignored generated Linux bundle before the check was narrowed to the three
source version faces. No generated artifact was edited by that command, and no
conclusion relies on its contents. The unrelated untracked `HANDOFF.md`
remains untouched and excluded. No model call, project-repository access,
configuration mutation, dependency installation, stage, commit, push,
installation, or cutover occurred. A fresh independent final acceptance must
still return exactly **0 MUST / 0 SHOULD** before Arc F closes.

## Arc F final independent acceptance: GO (2026-08-06, uncommitted)

Independent Sol/xhigh goal `019fd80a-a8d2-71b0-8530-39658e562339`
completed the mandatory two-phase final review. Before execution it
reconstructed the split-artifact, canonical SSH, supervised connection,
transaction/recovery, remote hosting/ownership, merge/routing, and shutdown
boundaries. The lead explicitly confirmed the recorded smoke as execution
evidence, the `collectFiles` compatibility-seam scope, Arc G's ownership of the
real agent smoke, the same-uid/version/no-lease limitations, the unchanged
40-hunk rustfmt baseline, and the accidental truncated generated-bundle search
as non-mutating operational evidence.

Fresh independent execution reproduces the root gate: **1,132 / 0** Bun tests
across 70 files with **4,848** expectations, **63 / 0** Rust tests, locked
Cargo check, core/UI/example TypeScript, and the 1,803-module production UI
build. The reviewed smoke harness still hashes to
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
Current artifact names, sizes, and hashes exactly match the lead's two
byte-identical builds without reading generated contents. Three-way 0.1.7,
centralized product copy, `git diff --check`, task-owned untracked whitespace,
and empty-index custody pass; current rustfmt output is byte-identical to the
recorded 40-hunk current baseline.

Final verdict: **GO — exactly 0 MUST and 0 SHOULD findings**. The durable gate
is `.scratch/rebuild/gate-arc-f.md`. No production/test/interface/product/UI/
version change, final-review SSH, configuration access, dependency install,
stage, commit, push, install, cutover, generated-content inspection, or
unrelated `HANDOFF.md` read/write occurred.
