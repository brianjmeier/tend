# CB-02: retained generation installation checkpoint

The integrated canonical-create extension accepts a journal-owned recorded tree
for restart recovery only with its matching reservation. It validates exact
parent/tree identity and captured contents before activation, then uses the same
claims, ordinary fingerprints, retained config/view, pin and loop path as fresh
creation. Forged owner and substituted-tree cases refuse before activation;
an already installed directory cannot be installed again through this branch.
The journal owns durable move/completion records and same-process uncertain-host
fencing. Fresh combined verification passes **227 tests, 1,070 assertions**, zero
failures, plus all type checks and dependency boundaries (315 modules). See
/private/tmp/tend-canonical-final.log and the journal proof's integrated section.

The existing hosting owner now exposes one internal `installPreparedCreate`
composition boundary. It accepts an already evaluated config, exact controller
bytes, a built/absent/failed view outcome, framework build identity, ordinary
whole/activation fingerprints, captured source, destination parent identity and
the caller-owned source filesystem. Its publication callback runs once under the
same admission as polls, reload and machine-pin release.

The original installation checkpoint used temporary source materialization.
The subsequent journal integration now supplies durable canonical create and
recovery through this boundary, with a boot reservation barrier; see the journal
proof's integrated-create section. No public SDK, compiler mode or dependency
was added.

## Decision and lifecycle

The captured artifacts are authoritative for this initial generation. Later
changed-source discovery and explicit reload keep ordinary compiler behavior.
There is no global compiler-convergence policy or new compile-mode taxonomy.

Before invoking publication, hosting validates local mode/transport, portable
name, build, ordinary fingerprint shape, root identity, create-only absence and
competing identity/custody claims. Declaration refresh excludes the supplied
target from ordinary evaluation while refreshing other local and durable claims.
After publication it verifies parent/tree identity, complete source files and
recorded directories, refreshes competitors and compares both ordinary destination
fingerprints. The transfer source digest never substitutes for these fingerprints.

The accepted target seeds existing evaluated/ready/view state. Existing world
publication installs its config, adapters, pin and loop in their established
order. The prepared controller is not imported again during same-process create;
its action closure and exact view are retained through ordinary polling. Restart
uses the existing pin restoration path, which evaluates the retained bundle.

Shutdown joins the admitted operation. Closure during the publication callback
refuses subsequent activation after the callback settles. Hosting closes only
its own opened descriptors; it never closes the caller's filesystem or deletes
published source on a later refusal. The source journal owns recovery of that source.
The callback must not enqueue another host operation behind itself.

These checks coordinate Tend operations and detect observed filesystem changes;
they do not provide inode-CAS isolation against arbitrary concurrent same-UID
editors. Pin persistence retains its existing post-activation ordering and crash
window. The integrated journal now owns durable canonical movement and recovery;
an uncertain host answer stays pending until restart rather than being inferred
from snapshot equality.

## View outcomes and bounded pin compatibility

Per-fingerprint view history now carries built source, absence, or failed-view
detail. A failed retained generation keeps its fallback and diagnostic through
restart; a newer failed replacement cannot overwrite its active artifacts.

New pin records use version 2 with buildId, fingerprint, activationFingerprint
and a view status object. Built source still lives in view.js. Failed diagnostics
are limited to 4,096 characters. The exact legacy unversioned record is still
read: hasView=true becomes built, false becomes absent. It never invents lost
legacy diagnostics. Unknown versions, malformed shapes and incompatible builds
are refused; reads never rewrite legacy records. No migration sweep is added.

## Differential findings retained from the prerequisite

Ordinary whole/activation fingerprints match when the same self-contained
TypeScript, directory-index imports, JSON and package.json data are materialized
under distinct staging and destination trees. Controller/imported-JSON changes
alter both; view-only changes alter whole. Editing the original authoring tree
after capture cannot replace the prepared pair.

Compiler equivalence is intentionally not claimed. Ordinary sibling style scans
include classes excluded from captured builds. Ancestor JSX configuration can
make ordinary compilation fail while captured preparation passes. An ambient
bare package can resolve ordinarily while captured preparation refuses it.
The tests now prove that exact initial artifacts remain served despite these
potential differences, then that a deliberate view edit/reload follows ordinary
style rules. No compatibility across framework/Bun versions was established.

## Red evidence and verification

The first red run failed because installation did not exist and the old pin
shape discarded outcomes. A subsequent boundary red test found that remote
custody for the same destination was deduplicated as one identity claimant.
A separate destination-ownership check now refuses that case before activation.

A final retained-source regression exercises restart, a view-only edit, reload,
and the bytes written back to the pin. It first refused reload because the ready
config came from ordinary evaluation while the active config came from the pin.
Hosting now keeps same-activation ready config/source with the active generation
and retains restored controller bytes on its ReadyVersion. The corrected flow
passes and writes the exact original captured controller bytes back to the pin.
Independent review added the stopped-daemon variant: edit the view before the
first restoration tick, then immediately reload its pending version. That also
reproduced the config mismatch. Both config and source now prefer a matching
active **or restored** generation before ordinary evaluation; the variant passes
and preserves exact controller bytes.

Before that final correction, the focused run passed **45 tests, 180 assertions**.
It covers
real evaluation counts/action closures, exact view serving, poll/restart outcomes,
ordinary later reload, changed fingerprints/content/tree/parent, prepublication
build/name/root/transport/mode/occupied-target refusal, queued local collision,
new durable remote custody, held publication versus reload/release/poll, and
explicit stop/root-disposal joins. Caller-owned filesystem handles remain usable.
Before that correction, the hosting suite passed **98 tests, 528 assertions** and
the adjacent boot/remote group passed **37 tests, 144 assertions**.
Core TypeScript, dependency boundaries (**315 modules**) and whitespace checks pass.
The first controller-pair correction passed **143 tests, 705 assertions** and
**37 caller tests, 144 assertions** before the stopped-daemon review variant.

Pre-cleanup-correction reviewed verification: **144 hosting/pin/generation tests
pass, zero failures, 718 assertions**; **37 boot/remote caller tests pass, zero
failures, 144 assertions**. Core TypeScript, dependency boundaries (315 modules)
and owned-path whitespace checks pass after the stopped-daemon correction.

Logs:

- /private/tmp/tend-install-red.log
- /private/tmp/tend-install-custody-red.log
- /private/tmp/tend-install-custody-green.log
- /private/tmp/tend-install-final-focused.log
- /private/tmp/tend-install-hosting.log
- /private/tmp/tend-install-final-types.log
- /private/tmp/tend-install-final-deps.log
- /private/tmp/tend-install-final-callers.log
- /private/tmp/tend-install-restored-source-red.log
- /private/tmp/tend-install-restored-source-green.log
- /private/tmp/tend-install-corrected-final.log
- /private/tmp/tend-install-corrected-callers.log
- /private/tmp/tend-install-corrected-types.log
- /private/tmp/tend-install-corrected-deps.log
- /private/tmp/tend-install-stopped-view-red.log
- /private/tmp/tend-install-stopped-view-green.log
- /private/tmp/tend-install-reviewed-final.log
- /private/tmp/tend-install-reviewed-callers.log
- /private/tmp/tend-install-reviewed-types.log
- /private/tmp/tend-install-reviewed-deps.log

Owned changes are context-hosting.ts, context-pin.ts, the new context-pin.test.ts,
context-source-generation.test.ts and this report. The hosting test file required
no changes in this slice. Independent review and combined integration gates remain
with the integration owner; this checkpoint does not complete canonical create.

## Cleanup review: final destination probe

Cleanup moved the destination custody check ahead of the final awaited absence
probe. Independent review identified that ownership could arrive during that
probe and reach publication before the later check refused installation.

The regression delivers remote custody during the real final lstat through a
delegating filesystem root inspection. Before the fix, the publication callback
ran once. Hosting now rechecks claims after the second absence probe, immediately
before its final shutdown check and publication. The callback remains at zero
and the destination remains absent. This correction adds exactly that one
production check; it does not change pin behavior, view limits or source policy.

Exact pre-edit files are retained under /private/tmp/tend-final-probe-before/.
Red/green logs are /private/tmp/tend-final-probe-red.log and
/private/tmp/tend-final-probe-green.log. Post-correction focused results use
/private/tmp/tend-final-probe-focused.log; core types use
/private/tmp/tend-final-probe-types.log. Earlier focused/combined results above,
and the integration owner's already-running full gate, predate this correction.

Post-correction verification: **48 generation/pin tests pass, zero failures,
193 assertions**. Core TypeScript and owned-path whitespace checks pass. Source
is frozen for the integration owner's review and remaining combined checks.

## Host-only source publication reservations

Hosting now issues opaque publication-owner and reservation capabilities for a
trusted internal journal. `reserveSourcePublication` and
`releaseSourcePublication` use the existing hosting admission. At most 64 active
reservations retain only directory name, context ID, request key and destination
parent identity. Released handles lose their metadata. No capture, compiled
artifact, new runtime owner or manufactured DirectoryState is retained here.

The same claim from the same owner is idempotent. Conflicting destination/request
bindings, capacity overflow, forged capabilities and capabilities from another
host refuse. Installation requires a live matching owner/handle and verifies its
directory, context ID and parent identity. The owner must reconcile durable
evidence before releasing its reservation; this proof exercises that trusted
internal precondition without pretending to implement the journal evidence check.

A reserved name is excluded from ordinary fingerprinting, evaluation, view
building and remote synchronization. It remains protected from removal and pin
pruning, contributes its context identity to ordinary collision arbitration,
and retains any existing active generation. Remote source reconciliation retains
the protected name rather than treating it as a disappearance. Unrelated polling,
reload, actions and machine-pin release continue. An unrelated create or a reload
or machine-pin release of the reserved context refuses.

The owning handle permits the prepared installer to activate through its own
reservation at an absent destination. The reservation remains until explicit
owner release. Adopting an already-published canonical tree, durable reservation
recovery, journal persistence and boot ordering are deferred. Callers can issue
validated reservations before the first pass, but no bootstrap wiring or public
authority/configuration surface was added.

Behavior-first tests exercise pre-discovery exclusion without a placeholder,
pin retention, unrelated edit/reload/action/release, duplicate-ID arbitration,
existing activation after source disappearance, matching installation and release,
handle binding, capacity, foreign/forged/stale handles and shutdown joining a held
poll before queued reservation admission. Exact pre-edit snapshots are under
/private/tmp/tend-reservation-before/. Logs are
/private/tmp/tend-reservation-red.log, /private/tmp/tend-reservation-first-green.log,
/private/tmp/tend-reservation-final.log, /private/tmp/tend-reservation-boundary-final.log,
/private/tmp/tend-reservation-final-types.log and
/private/tmp/tend-reservation-final-deps.log. The frozen host/generation/pin run
passes **152 tests, 759 assertions**, and the boot/remote caller run passes
**37 tests, 144 assertions**, both with zero failures. Typechecking and dependency
boundaries (315 modules) pass. Frozen logs are
/private/tmp/tend-reservation-frozen.log, /private/tmp/tend-reservation-callers.log,
/private/tmp/tend-reservation-frozen-types.log and
/private/tmp/tend-reservation-frozen-deps.log. This reservation slice changes only hosting, the generation tests and this
report; the hosting test file is unchanged.

## Coordinator post-cleanup checks

Reservation review found that machine-pin release protected the reservation's new
ID and local activation, but missed a prior remote ID attached to the same source
directory. Release now waits for remote ownership restoration and checks delegated
and durable remote identities before calling the release owner. Two regressions
failed before the fix and pass afterward: an already-delegated directory and a
durable owner before first discovery, both reserving a different new ID and
asserting zero remote releases. The post-cleanup baseline for this correction is
/private/tmp/tend-reservation-review-fix-before/. Fresh post-fix verification:
**42 generation tests, 204 assertions**, zero failures; all core/UI/example type
checks and boundaries (315 modules) pass. Logs are
/private/tmp/tend-reservation-review-{red,green,generation,types,deps}.log.
The coordinator's earlier 211-test reservation cleanup run predates this correction.

Independent final review closed both custody regressions. The coordinator's fresh
post-fix generation/boot/remote-hosting run passes **101 tests, 466 assertions**,
zero failures in 71.47 seconds; log:
`/private/tmp/tend-reservation-review-fix-root.log`. The one reservation cleanup
pass reused bounded reservation lookup and shared validation without changing
the test assertions; its subsequent review correction did not start another
cleanup loop. Canonical journal publication and recovery remain the next slice.

### Earlier retained-generation checkpoint

The single cleanup passed its focused 145-test group before the final custody
probe correction. After that one-line correction, the coordinator's fresh
generation/pin/boot/remote-hosting group passes **107 tests, 455 assertions**,
and the enabled acceptance suite passes **39 tests, 307 assertions**. Standard
sidecar artifacts rebuild successfully. The whole-repository run began before
that correction and passed **3,257 tests, 68 skips, zero failures**; it is paired
with these final affected-code checks rather than presented as an all-post-fix
run. See the integration baseline for exact logs and remaining platform gates.
