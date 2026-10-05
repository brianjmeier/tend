# Follow-ups release handoff

## Integrated alpha.68 build checkpoint — 2026-10-05

PR511 is MERGED as8113c6cc5 after rebase/review. Two red/green regressions fixed
its unauthenticated catalogue-change feed and uncancelled refresh retirement;
225 affected tests,3702 core tests, full types/deps passed; scoped lexical review
removed20 narration comments and retained18 contracts, with zero flags.

Isolated phone subagent commit930ba723 was integrated as975ce4168. It proved that
daily-driver daemon67657 still mapped the preserved pre-QR same-version alpha67
bundle. Current UI was already scan-only. The repair adds a native revocation
regression and advances wire/Cargo/Tauri toalpha68/mobile counters1110 so normal
startup replaces that stale daemon. Combined checks pass:11714 ordinary/zero
fail,174 gates/11 guards,78 acceptance/zero skips, full types/deps/web builds.
The first sandbox-only targeted attempt failed EPERM on its isolated Unix socket;
reviewed execution passes. Both receipts are retained.

Full desktop build then correctly refused Linux daemon8389282bytes,674 over its
unchanged8MiB cap. A packaging optimization preserves all asset bytes and small
asset encoding but selects a Brotli window covering assets larger than4MiB,
capped24. The real4.8MiB asset uses window23, giving daemon8365014bytes in the
measured scratch build. A deterministic distant-repeat regression failed before
(equal131529bytes) and passes after; exact decoding and small-byte compatibility
are asserted. No size guard/decoder/auth check is relaxed. Failed native run:
`.cache/release-preflight/alpha68-integrated-975ce4168/`; analysis/red-green logs
remain in.cache. New source/fresh build run is required; no alpha68 install/QA
or main publication is claimed yet. Existing alpha67 backups/live state remain.

Next: fresh source-verified native desktop/Android builds, backed-up normal
alpha68 install/startup, verify actual daemon executable and health build68,
then production native QR/Home/restart/revoke and QR-only revoked screen/scanner
handoff, exact test grant removal/VM stop, final main push. The isolated agent
worktree is /Users/brianmeier/.codex/worktrees/phone-revocation-qr/tend; it did no
heavy build, install or user-state mutation. Prior approvals and all unrelated
binding stops remain. Heavy checks/builds stay serial with2 workers.

## Latest main publication checkpoint — native production pairing verified (2026-10-04)

**The concrete mobile TLS repair is committed at63acfe780** after Brian's
"commit and push to main" instruction. It enables the cached ring/std/tls12
provider only for Android/iOS and adds one existing rustls lockfile reference;
no package version/download or certificate/fingerprint bypass. The affected
Android build tests pass20/86; full Cargo passes238 tests/zero failures/3 ignores
using a short private root and two workers. APK full offline build, frozen source
and signature verification pass. All earlier failed/interrupted receipts remain.

**Actual release-APK production QR pairing, restart persistence, revocation and
access refusal now PASS.** The real desktop UI minted the QR; the native scanner
used its bundled model and the standard TLS path, then reached Home over the
production away link. One new Android device was enrolled. Force-stop/relaunch
reopened Home without rescan or storage seeding, reusing exactly that same grant.
Desktop Connections revoked only that QA device; the original empty device list
is restored and the APK says "This device is no longer paired." Exact VM64078 /
emulator-5580 was normally stopped and parent52180 joined; PID/serial/port5580
are absent. All data/logs/screenshots remain; no real workflow was prompted or
mutated and no other device or physical phone was touched.

**Remaining observed UI gap:** the post-revocation remote page displays the
browser code-entry form. Native scan-only adapter behavior on that served origin
remains open. Home observed local Tunnels; remote Day/Workers phone views and the
broader REL-16 integrated QA/audits are not claimed complete. Earlier Desktop
React185 observation remains unproved/open. Publication does not waive original
MCP511, dirty-machine, mirror/station/configuration/real-asks/power stops.

Verified delivery:
`.cache/release-preflight/alpha67-tls-63acfe780/delivery/Tend-alpha67-android-tls-1109.apk`.
APK SHA256 9edc7479f396b541ea30afad7439cc5f7686bf27318a588c6464ef5a8a29cc8b;
source archive SHA256 011a3d5e5df4b681b5bb9e05a21b7a9f63addb79f7781f5491c6c177e4700536,5971 files;
fresh certificate SHA256 73f78fd330a13ffde67626f7770561c25bbf03d3e3985fec0dfbcb13bda4b122.
Fresh scratch signer differs from previous phone installs; no in-place upgrade
claim. QA receipt/screenshots:
`<build root>/qa/production-phone/qa-result.json`; model byte proof:
`<build root>/qa/bundled-decoder-proof.json`; build/tests:
`.cache/candidate-tls-63acfe780-serial-verify-build-20261004.json`.
Earlier unaffected TS/gates/acceptance/types/web receipts retain their exact
source identities; no failed receipt is relabeled green.

Remote main093d33f43 was freshly fetched and is an ancestor of this release
branch. Final record-only commit and normal HEAD:main push are explicitly
approved; no force/tags or unrelated local main1869132a changes will be sent.
The main publication result is confirmed from the remote after push.

## Current publication work — approved mobile TLS fix (2026-10-04)

Brian's **"commit and push to main"** followed the prepared native TLS fix and
path-approval checkpoint. This authorizes applying and publishing that concrete
mobile-only repair. Native Cargo.toml adds cached rustls0.23 ring/std/tls12 under
Android/iOS dependencies; Cargo.lock adds only its existing rustls reference.
No package versions or dependency downloads changed. Applied Android feature
graph now selects ring; the same-version live TLS regression probe already
proved the before panic and after certificate-verified production upgrade.
No certificate/fingerprint bypass and no new lexical comments/suppressions.

Remote main was freshly fetched at093d33f43801572167515b9329d971e8585ab31f,
already an ancestor of the118-commit release branch. No rebase is needed. Local
main1869132a belongs to separate work and will not be overwritten or published.
Push will be a normal fast-forward of this release branch's HEAD to origin/main,
with no force. The clean main checkout's other branch/untracked work is untouched.
No PR511/dirty-machine/mirror/station/configuration/power stop is revoked.

Next: full Cargo checks using a short private temp root and bounded workers,
source/signature-verified Android rebuild, actual native production QR/Home/
restart QA, exact test-device revocation/refusal, owned VM shutdown/join, then
publish the final committed checkpoint to main. Earlier scanner success and TLS
failure below remain historical; full pairing is not yet claimed.


## Latest native checkpoint — scanner fixed, mobile TLS fix awaits path approval

**Application source1a8f18b76 built and source/signature-verified successfully.**
The APK contains three official local model assets and the ARM64 libbarhopper
engine, all byte-identical to Google's17.3.0 artifact, and its local module
registry descriptor. Delivery: `.cache/release-preflight/alpha67-bundled-1a8f18b76/delivery/Tend-alpha67-android-bundled-1109.apk`.
APK SHA256c0b29fc90101e1b4d0c70acfe80d98e94b21b0cdc5e3732825d83f5d55251638;
fresh certificatee4cea2b9679733ab27762e37b2fb05e211db8170d1132631e2cf2034abc740de;
source archive da1abf5d8f8223f361353fbf985ac10af9d3b09f0bc01c1ca7f94f5d3e14aa8f,
5,971 files. Android build is fully offline using the copied approved Maven cache.
Both corrected build tests20/86 and types pass at this source; prior complete
UI/examples/gates174/acceptance78/deps/web pass at3587155a7 remain documented,
with unaffected core/stations/machines passes atc3a61058f. Old failures stay failed.

**Actual native QR decoding PASSES on first launch without Play Store.** New
code was minted through live desktop Connections; a fresh private host-renderer
VM (97158,emulator-5580,startSun Oct4 21:47:26 2026) installed this exact APK.
Approved Only this time camera access was granted. Its native scanner selected
local barcode module10000 and decoded the real invitation immediately.

**Pairing still fails before enrollment:** native TLS panics inside rustls0.23.43
with no CryptoProvider, leaving Connecting pending. The actual Android dependency
feature graph enables only std, with neither ring nor aws-lc. Existing plain-ws
Rust tests and the TypeScript production seal probe do not exercise this native
HTTPS path. No QA device enrolled. Exact VM was stopped with guarded emu kill,
parent31517 joined, and PID/serial/port absent. All native logs/screenshots and
public device-status records remain under this build's `qa/production-phone/`.

A concrete **mobile-only** dependency fix is staged under
`.cache/rustls-provider-review/`: add cached rustls0.23 with ring/std/tls12 to the
Android/iOS dependency section of **native/tend-shell/Cargo.toml**, and one existing
rustls reference in **Cargo.lock**. No version changes/downloads or verification
bypass. Same-version0.23.43 scratch probe reproduces the panic before, then passes
normal TLS certificate validation and real production WebSocket upgrade with ring;
it closes without enrollment. Proposed feature graph proves mobile now has ring.
Tracked native files are unchanged. Async question requests Brian's path approval
under AGENTS; await explicit reply before applying. Original desktop/mirror/MCP/
real-station/configuration/power boundaries remain, and no new desktop install or
relay publication is needed for this mobile-only dependency change.

Next after approval: apply the two native files, appropriate Cargo/target feature
verification and source-verified APK rebuild, then actual QR/Home/restart QA,
revoke only the newly enrolled device, verify refusal, stop/join owned VM. If no
approval arrives, preserve the staged diff and truthful failure rather than
claiming pairing/restart/revocation succeeded.

## Latest continuation — Android decoder repair approved (2026-10-04)

2026-10-04 — Decoder build integration correction: 3587155a7 passed UI2,957,
examples3,407, gate174/11 guards, acceptance78, types/dependencies and both web
builds. Native preparation and the explicitly approved isolated Google Maven
fetch succeeded (65 required artifacts,20,752,922bytes; hashes preserved).
Rust compiled successfully, but R8 refused missing public BarcodeScanner/API
classes. No APK was produced/installed. The bundled17.3.0 AAR supplies the local
module/model and officially depends on play-services-mlkit-barcode-scanning18.3.1
for its public API; excluding that artifact was incorrect. Direct inspection of
the downloaded POM and classes.jar proves this. The correction retains Google's
complete graph and adds only the pinned bundled model. No missing-class keep
rule/suppression or dependency cache modification hides the failure. Both
approved test files pass20/86 again. Old source/build/error receipts remain.
Final rebuild uses a fresh preserved root, copied approved dependency artifacts,
and offline native build. It retains completed unaffected checks and reruns the
changed tooling tests/types and actual release build. Native QR QA remains pending.


2026-10-04 — The first decoder verification freeze c3a61058f passed core3,692,
stations781 and machines before one UI test failed: the existing native Android
patch integration uses a valid minimal Gradle script with no dependencies block.
The new patch incorrectly required that block. Corrected within the two approved
tooling files: create a dependencies block when absent; retain unique insertion
for an existing block and reject ambiguity. No additional fixture edit or scope
exception was needed. Both template and actual patch-CLI integration tests pass
**20 tests /86 assertions**. Failed serial receipt/logs remain under
`.cache/candidate-bundled-c3a61058f-serial-*`; no native preparation/download/build
had started. New source freeze and continuation verification follow.


The relay deployment and sealed probe below remain successful. Brian explicitly
approved **Only this time** camera permission; it was granted in the disposable
emulator. The earlier pending-permission checkpoint is superseded.

Real native scanning isolated two problems. The software renderer produced a
black preview. A fresh private copy using `-gpu host` displays the complete
synthetic QR through the actual scanner. The imagefile fixture also needed
white space and an adjusted horizontal position; preserved camera controls
prove the whole QR is visible. Neither attempt enrolled a device.

The scanner cannot decode because its unbundled Google Play barcode module is
unavailable. Host startup logs show `Waiting for the barcode module`, missing
`com.android.vending` module service, `Unable to bind to Phonesky`, and
`DynamicModuleDownloader: Zapp module request failed`. This proves the failure
in this Google APIs emulator; physical phone behavior is not claimed.

Brian approved changing **tooling/build/mobile-project.ts** and its test, and
fetching Google's official **com.google.mlkit:barcode-scanning:17.3.0** plus
required Maven dependencies into an isolated build cache. The generated Android
project now selects that bundled decoder and excludes the unbundled Play Services
variant. Staged regression failed before (13 pass/1 fail), passes after
(14 pass/0 fail/58 assertions), and the applied source test also passes.
No dependency download or rebuilt APK is claimed yet. No comments/suppressions
were added. Desktop/relay application source is unchanged.

Both owned VMs (39388 and 6983) were shut down through checked `emu kill` and
parents61986/73160 joined. PID, serial and port5580 are absent. All data/logs
remain. Public gateway status still lists zero devices, so none needed revoking.
Diagnostic receipt: QR serial build `qa/scanner-diagnosis-20261004.json`;
host logs/screenshots: `qa/production-phone-host/`; proposed/regression records:
`.cache/android-bundled-scanner-review/`.

Next: freeze the approved source, scoped Maven fetch, source-verified Android
release rebuild, fresh owned host-renderer VM, real QR pairing/Home/restart,
revoke only the newly enrolled device, verify refusal, stop/join. Keep memory
workers capped and all historical failures. Original broader stops still apply.

## Current QR-only build/install checkpoint — 2026-10-04

### Latest production execution — relay deployed, native camera checkpoint

**The approved Worker is now live** as37f9864f-6b9d-4bbb-8c3a-7d69704cd01e.
Previous97ddae5f-00b5-41b8-81c2-d1cd72ef1d62 is preserved for rollback. Exact
compiled hashc40cff37...e007 was uploaded with no bundle, keep-vars and strict;
RELAY namespaceb5d02ad46845466b961d4cae02c86cf2/class/migration/runtime settings
are byte-identical in pre/post metadata. Build stampfc89ef849 is the only added
variable. CLI access uses account:read/workers_scripts:write/offline_access.
Generic workers:write did not authorize the deployments API; it was replaced
by the specific script scope after normal official OAuth renewal. No tokens
were read directly. Do not ask for publication or sign-in again.

Live production sealed handshake opens and returns health200 in1,148ms;
health reports1 home; old plaintext home route returns app/QR guidance.
Evidence: `.cache/production-relay-bd2e30c5f/deployed-20261004.json` and named
pre/post metadata/logs. The Mac app surfaced React185/malformed-transfer before
QA; normal quit/restart restored Settings. Cause remains unproved; failure
receipt is retained. Actual Connections now says buildalpha.67+fc89ef849,
doorshosts/pipe/machine. New QA QR was minted through real UI, not socket bypass.

**Current fresh emulator is running:** PID39388, startSun Oct4 20:35:30 2026,
serialemulator-5580, AVDtend-phone, private datadir under the QR serial build's
`qa/production-phone/data`, 2GiB RAM, camera-backimagefile of the owned live QR.
Parent `.cache/android-qr-release-emulator-20261004.ts`, session61986. Owner JSON
contains full identity. Actual release APKb77e9...07d7 installs/launches and its
real QR-only screen is observed; no code field. First launch attempt hit the
already-created diagnostics root and failed before spawning; retained log.
Second guarded attempt reuses only that canonical owned root with no prior
owner and creates a fresh data directory. Old emulator remains stopped.

**NEXT: explicit camera permission.** The real Scan button is pressed, and
Android shows Only this time/While using/Don't allow. Automatic approval review
rejected selecting Only this time because camera permission was never explicitly
approved; no alternate path or grant occurred. Async question asks Brian to
allow **one-time camera access inside this disposable emulator**. It uses only
the owned synthetic QR PNG. No QA device has enrolled. Await that reply, then
perform the same ownership-guarded native UI action, actual QR/Home/restart QA,
revoke only the new device, verify refusal and stop/join the exact child.
Use `.cache/production-qr-phone-qa.py` (loads owner startTime; verifies PID,
argv/private dir/read-only/listener/serial/AVD before every action). Do not reuse
old hardcoded95827 helper. QR may expire while waiting; re-mint through live UI
and refresh the owned feed, or safely recreate the owned VM if imagefile needs
reload. Preserve receipts; no token/storage seeding or permission workaround.


Latest tested/built application source: **fc89ef849ee1ea6769d2bd5fbe58201df92f8dfa**.
Brian requested debugging/fixing production pairing, then ruled **Only QR for
new pairing; reopen an already trusted home/machine directly**. Native code
entry/lookup and unpinned relay-page fallback are removed. Old native code
handoff opens the QR camera. The native React pairing screen offers scanning
only; desktop guidance and docs match. Direct LAN browser pairing remains a
separate path. Do not introduce relay-supplied fingerprint trust.

**All checks and full native builds pass.** After Brian reported the computer
ran out of memory, ordinary shards and heavy phases ran sequentially. Cargo
and Gradle workers are capped at2 in the ignored preservation driver; its
22 guards /169 assertions pass. Old failed and interrupted receipts remain.
Current ordinary: **11,702 pass /zero fail /141 skips /18 todos**,11,861 cases,
768 files. Gate: **174 pass /zero fail /11 guards**,2,208 assertions. Enabled
acceptance: **78 pass /zero fail /zero skip**,817 assertions. Types,1,103-module
boundary /188-module runtime checks and both web builds pass. Exact logs and
phase timing: `.cache/candidate-fc89ef849-serial-verify-build-20261004.json`;
summary: `.cache/candidate-fc89ef849-verification.json`. No ordinary/check
process remains running (serial parent session58566 completed).

Immutable build root:
`.cache/release-preflight/alpha67-qr-fc89ef849-serial`.
5,971 source files; archive SHA256
55907f3c30feebc957669d2283c741f88b64e5f476800a205776a04b57eb35d7.
Desktop native SHA256
4d095727701fc23c4fbc53cb76f34233d905860c981fbd2f9ce47d9e4d61b9f1.
APK SHA256
b77e9f8a44595090a61c7d31406bf2e9fb2e1a19a4293f3cec9e706bb44607d7.
Both signatures and frozen-source checks pass. Actual signed packaged daemon
startup/normal stop passes at `/private/tmp/tend-packaged-daemon-uxLg5e`, with
no forced kill, remaining endpoints or cleanup errors.

**The QR-only alpha.67 repair is installed and launched on /Applications/Tend.app.**
Before normal quit/swap, all240 files of the previous alpha.67 were backed up
and both signatures verified. Backup:
`<build root>/qa/daily-driver-backup/Tend-alpha67-before-qr.app`.
The former installed directory is additionally preserved at
`/Applications/.Tend-alpha67-before-qr-fc89ef849-preserved.app`.
The earlier alpha.66 backup and previous installations remain untouched.
New app's real UI renders Workers, dev-brian stations and2 machines; the
preexisting Worker naming/session-missing failure remains. No real workflows,
settings, goals or asks were changed. UI then reported the Mac locked again.
Manual unlock was requested; do not automatically unlock or mint a code through
another route around the lock.

Latest delivery:
`<build root>/delivery/Tend-alpha67-qr-android-1109.apk` (hash-verified copy),
package dev.michiadas.tend.mobile, versionCode1109. Fresh scratch certificate
SHA25636db03864dc849441546c71a2df2cf07092969f07716611e0a7540cbc41842d9.
A differently signed previous phone APK cannot be updated in place with this
fresh signer. No physical phone was changed.

**Production cause is now proved by read-only deployed-source inspection.**
Brian approved Cloudflare dashboard inspection only and signed in manually.
Active Worker97ddae5f (100%,31 days old) upgrades only RELAY_HOSTS_PATH; its
remaining routes call the removed HTTP `core.carry` path. It has no phone-pipe
upgrade/dispatch in that fetch/class. Current repo worker.ts already has
isPipeRoute/pipeOpened/pipes handling. Evidence:
`.cache/production-relay-bd2e30c5f/deployed-routing-inspection-20261004.json`.
Local replacement Worker is82,274bytes, hash
c40cff37e5ddc5add769ae52398e0c2839925ef8332aaecab7c69e909fcae007.
Its source is identical betweenbd2e30c5f andfc89ef849. Dry-run bundle/receipt:
`.cache/production-relay-bd2e30c5f/`. **NOT PUBLISHED.** No remote editor changes.
Preserve existing variables and RELAY namespace/class/migration; retain97ddae5f
as rollback. Full GUID/source export can be captured through normal Wrangler
access before upload. Existing CLI OAuth refresh failed400; do not read or
share secret files. Proposed normal renewal scopes are account:read/workers:write.

**PUBLICATION IS NOW EXPLICITLY APPROVED.** After the visual explanation and
status clarification, Brian said **"I approve it"**, covering the exact tested
Worker deployment and normal Wrangler renewal. Do not ask for deployment
approval again. No upload has occurred yet: existing CLI auth was expired,
normal account:read/workers:write OAuth started, but the source editor AX read
timed out/reset CUA and the browser then reported unavailable. The official
OAuth page is queued because this chat is hidden; login session83082 timed out
waiting for its authorization code and exited1. That old OAuth URL is expired.
An async request asks Brian to unlock the Mac and bring this chat into view.
Once ready, issue a fresh normal OAuth request, complete the official renewal,
capture current full version/settings for rollback, deploy the already approved
bundle preserving variables/RELAY state, then actual release-APK QR pairing,
Home/restart QA and revocation of only the new test device. Verify refusal and
stop/join the exact owned VM. Approval receipt:
`.cache/production-relay-bd2e30c5f/deployment-approval-20261004.json`.

The previous emulator95827/emulator-5580 was stopped/joined; no QA device ever
enrolled, so there was none to revoke. No new emulator has been started. A fresh
owned VM needs a new PID/start identity/private datadir/listener/serial/AVD check
before every ADB mutation. SDK supports `-camera-back imagefile:<PNG>`; use only
an owned generated QR image, never a real webcam. Bound VM memory and preserve
all evidence. Do not seed credentials/storage or replace real native scanning.
Actual production phone success/revocation remain **unverified** until these
steps finish. Original MCP511, dirty-machine, mirror/station-cutover/real-asks,
configuration/secret and power-workaround stops remain binding. Normal daily-
driver install/backup/dev-brian startup are explicitly authorized. Adrafinil
stays paused. No subagents, dependency installs or pushes occurred.

## Current native / production QA checkpoint — 2026-10-04

Application source **`4c95ba1a4`** is fully green in ordinary (11,715), gate
(174 / 11 guards), enabled acceptance (78), types/dependencies and web builds.
Full desktop and Android builds are verified in
`.cache/release-preflight/alpha67-final-4c95ba1a4-native2`.
**Alpha.67 is installed on the actual daily driver**, after Brian explicitly
approved the install/backup, normal dev-brian startup, and closing Day's form.
The verified 240-file alpha.66 backup is under that run's
`qa/daily-driver-backup/Tend-alpha66.app`; the prior live bundle is also retained
at `/Applications/.Tend-alpha66-4c95ba1a4-preserved.app`. Native UI confirms
alpha.67 and active local/dev-brian stations. Light/Dark checked, Light restored;
System was auto-review-rejected, then explicitly skipped by Brian.

Additional approved fixture fix is committed at **`538f7059821d148d270c53425328fac5b6fc5724`**:
`native/tend-shell/tests/home.ts` adds realClock/realTimers to the real sealed
door. The old native fixture stopped the 64 MiB transfer because its required
clock was missing. Corrected full Cargo passes **238 tests / three ignores**
(213 units, six faults, 17 interop, two version checks), using short owned
temporary roots. Application production code is unchanged from the built SHA.
That checkpoint includes the fixture and newest receipt documents; the worktree is clean.

All native build/provenance details and failures are in REL-16's latest entry.
The initial desktop source guard caught two generated executables equal to the
pinned Bun runtime; that failed run remains intact. The ignored driver now uses
checked preservation of those exact new runtime copies; **22 guards pass**.
Native2 build receipts prove all frozen source bytes unchanged. Older failed
and prepared runs were not rewritten.

Release APK is hash-verified at:
`.cache/release-preflight/alpha67-final-4c95ba1a4-native2/delivery/Tend-alpha67-android-1109.apk`.
SHA256 `f7ab06d2e8e5325e14e34245dfb0fcbeb923f8fa3c2125a632cde71a767b1472`.
Package `dev.michiadas.tend.mobile`, versionCode1109. Its fresh guarded scratch
key differs from older installs; inherited test APK gave UPDATE_INCOMPATIBLE.
The new owned read-only emulator copy successfully installed/launched it after
removing only that copy's inherited package. No physical phone/base AVD change.

Brian's latest steering: **“hit the production relay, we want to test it”**,
then **“Pair the test emulator and revoke it after QA”**. Production health
returns one home; invalid lookup returns404/code-unknown. Actual daily-driver
Connections shows production relay connected and no current pairing code.
Brian manually unlocked the Mac. **Actual production pairing failed before
enrollment**: the live UI generated a code, the release APK's real code entry
reached lookup, and Android displayed "Tend could not be reached.
Reconnecting…". Lookup independently returned the current home, but its page
route timed out after 12 seconds. A separate sealed-pipe diagnostic also timed
out after 10 seconds without even opening the WebSocket. The same installed
daemon's direct sealed route answered health200 in20ms. This isolates a
production-route failure; it does not prove the deployed relay's exact cause.
Source review also finds typed-code pairing carries no pinned fingerprint,
whereas the live QR does. Keep those two findings distinct. **Phone Home,
restart persistence, responsiveness and actual revocation remain unverified.**

The exact owned emulator `emulator-5580`, PID **95827**, AVD `tend-phone` was
normally shut down and its parent session **84417 joined with exit0**. Serial,
process and port5580 are absent. Data/evidence remain under native2
`qa/production-phone/`. Both gateway snapshots show **devices[]**; no test
credential was created, so there was no device to revoke. QR camera approval
was requested asynchronously but had not arrived; no camera grant/scan occurred.
The prepared QR is not a scanner receipt. Do not claim pairing passed or reuse
the stopped PID. Any new emulator needs new ownership capture and per-mutation
identity/listener/serial/AVD checks. No physical phone/base AVD was changed.
Local QA flavor build in `alpha67-qa-4c95ba1a4-v2` is verified but unused after
the production-relay instruction; do not substitute it for the release APK.

CUA state exists (`upgradedTend`); if context compacted, call
`cua.rewriteDocumentation()` first. All native Mac UI actions use CUA. Re-read
the complete current tree before acting because user navigation changed indices.
The user continued navigating Tend during QA; avoid restoring an old page or
closing forms. A one-use code was generated/entered, but no device enrolled.
Do not expose pairing codes in final reports. Manual settings/config/source cutover remains
forbidden. Only normal Tend dev-brian upgrade/startup was newly authorized;
mirror publication, #511, dirty-machine logs/work and real asks cleanup remain
under the original binding stops. No power workaround or dependency installs.
**NEXT: investigate/repair the production relay route and the typed-code
connection contract within explicitly approved source/deployment scope, then
repeat actual release-APK pairing and revoke its new device after full QA.**
Testing the production service is authorized; publishing a relay change is not.
Read-only Wrangler deployment listing failed because existing OAuth refresh
returned400 and no noninteractive API token was available. No login, token
creation, temporary account or deployment was attempted. Exact deployed relay
version therefore remains unknown; do not report an outdated deploy as proved.

## Approved fixture continuation — 2026-10-04

Brian approved the requested fixture-only scope extension to all four failures.
Those four test files are now repaired; production and original assertions/time
bounds remain unchanged. Three diagnostic copies reproduced lost file-watch
readiness with their markers already written and virtual clocks still zero.
Their children now acknowledge marker writes over existing real stdout, with
native bytes/process custody retained. The UI failure did not recur in isolated
or instrumented UI checks; the test now awaits committed React sign-in admission
before its original clock advances. Its original cause remains unproved.

Focused families: **47 passes / 200 assertions**. All four scenarios passed
**20 repeats each (80 total)**; all types pass. Main was refreshed read-only and
remains `093d33f43`, already included in this branch. The incremental four-file
comment review found no added/deleted comments, suppressions or MUST KILL flags.
See REL-16's newest entry and `.cache/fixture-readiness-observer-20261004.log`,
`.cache/process-readiness-repeats-20261004.log`,
`.cache/signin-readiness-repeats-20261004.log` and
`.cache/four-fixture-comment-review-20261004.json`.

Next: freeze this combined repair, rerun source-matched ordinary/gate/acceptance,
types/dependencies and web builds, then prepare a new immutable native run and
build desktop/Android only once the complete checks pass. No new native build,
install, emulator or APK receipt exists yet. The older failures/preparations
below remain historical evidence; no failed outcome was relabeled passed.
All original binding stops and the current daily-driver boundary remain.

## Latest continuation — 2026-10-04

The Files overlap repair is committed at **`53cd55f83263c01c9d4fa0c2535a9fe5249d2063`**.
Its only executable-source change is `tests/acceptance/files-actions.test.ts`.
The fixture holds one correlated real LSP stdout response, waits until the
unchanged declaration handler admits v22, then releases and joins both calls
in `finally`. Native process methods/bytes/exit custody remain real. The exact
editor scenario passed **20/20 repeats**; no production change, sleep, retry,
bounds adjustment or assertion relaxation was introduced. The handoff itself
was explicitly included in that local checkpoint; no ignore rule was changed.

Matched checks at that SHA:

- All core/UI/examples types and dependency/runtime checks pass (1,103 source
  modules, 188 daemon modules); desktop/mobile web builds pass.
- Complete gate: **174 pass, zero fail, 11 guarded skips**, 185 cases, 12 files,
  2,208 assertions, 305.0 seconds.
- Enabled acceptance: **78 pass, zero fail, zero skips**, 20 files,
  817 assertions, 109.78 seconds.
- Ordinary: **11,711 pass, four fail, 141 guarded skips, 18 drawing todos**,
  11,874 cases, 768 files, 322.0 seconds. This remains a failed receipt.
- Incremental fixture diff: zero added lexical comments/suppressions, zero
  deletions and zero MUST KILL findings. The preceding broader review stands.
- Preservation-driver guard suite: **14 pass, zero fail**, 151 assertions.

Exact evidence: `.cache/candidate-53cd55f83-verification.json` and its named
ordinary/gates/acceptance/types/deps/web logs. The initial focused sandbox run
failed before action admission because Unix-socket listen was refused with
`EPERM`; reviewed execution outside the sandbox passed. Both outcomes remain.

The four new ordinary failures, untouched and awaiting scope authorization:

1. `apps/daemon/src/stations/program-preflight-runner.test.ts:154` — ignored-TERM
   probe timed out at 30 seconds before its original assertions; readiness uses
   `writtenFile`, a file watcher plus initial read.
2. `apps/daemon/src/stations/station-hosting.test.ts:7577` — live hung-probe
   timeout/retirement fixture also timed out at 30 seconds; same readiness helper.
3. `examples/stations/command.test.ts:159` — ignored-TERM/inherited-pipe teardown
   timed out at 30 seconds; its fixture readiness relies on `fs.watch`.
4. `packages/renderer/src/shell/AgentSettings.test.tsx:471` — expected two mock
   status polls, observed one at its unchanged one-second wait bound. It advances
   the renderer clock twice without first confirming that polling is armed.

These are readiness hypotheses from the actual failures and unchanged source,
not proved production diagnoses. Do not rerun until green or alter production
to conceal them. Async questions asked permission to extend fixture-only edits
to all four paths;
**no answer had arrived when this update was written**. Respect the current
user-provided AGENTS.md path-ownership limit until scope is resolved.

Fresh immutable native preparation:
`.cache/release-preflight/alpha67-final-53cd55f83`, **5,971 source files**, archive
SHA256 **`8823781831de48c753d0bfcbe2326767d15666901c438b232cd4d3281d58e6db`**,
one preserved barcode-scanner API generation. **NOT BUILT.** The two earlier
prepared generations remain intact. No desktop/Android artifact, install,
emulator launch or device QA was produced. Native builds remain behind the
all-green verification requirement. The current user-provided agent contract
expressly keeps the installed daily driver out of bounds, superseding the
historical install authorization below; do not replace it without a new explicit
instruction. All original binding denials below remain in force.

The record-only continuation checkpoint after `53cd55f83` changes this handoff
and REL-16 only; the matched executable-source receipts above belong to
`53cd55f83`, not an untested future fixture repair.

## Resume here

Fix the **acceptance fixture’s editor-version overlap**, then finish source-matched checks, preserved native builds, authorized installs/emulator QA, and APK delivery. Do not restart the broad audits or merely rerun until a flaky result is green.

Workspace: `/Users/brianmeier/dev/tend/.claude/worktrees/followups-orchestration`.
Branch: `docs/day-reach-screen`.
Current HEAD: **`f8755bb01760050940f95c7d195377d64d61744b`**.
Tracked source/index were clean at handoff. This handoff file itself is newly untracked: `tmp/` is not ignored. Account for it explicitly when making the next local checkpoint; the preservation driver refuses any untracked source. Do not delete or change ignore/permission rules to bypass that guard.

Read `docs/rebuild-plan.md` before planning/implementation. It is the law. Use this worktree, never the original checkout.

## Actual authorization and boundaries

Brian’s standing request: continue until the requested work is done; they authorized merging/testing, full desktop/phone builds and installs, emulator QA, and latest APK delivery. Hosted CI is not a gate; authorized merges use `--admin`. They required rebase onto current main before the end-only Cursor no-comments procedure. Latest genuine messages were **“continue”**, then **`/handoff`**; implementation was paused to write this document.

These specific stops are still binding, not superseded by generic continuation:

- **MCP PR #511**: managed worktree entry was rejected. Do not retry entry/rebase/repair through another path, agent, tool, or copied implementation. Read-only PR-tools refresh found it still OPEN/conflicted at remote head `1c2f2257bba12494590df46efe3f17d42cf4e1c6`; that is not a fresh verified push lease. Its ordered post-rebase comment pass remains blocked. #510/#512 were merged; **#395 is excluded and untouched**.
- The daemon worker’s batch inspecting its failed `machine-wide-green.log` and trimming two provisioner fixtures was denied, expressly forbidding split commands/other tools/peers. Preserve its dirty source; do not inspect/repair those denied outcomes. Worktree: `.claude/worktrees/agent-a84ec945b856d127b`. Green source through `b374697f7` was integrated separately; dirty machine slice was NOT.
- Setup mirror copy/publication and dev-brian operations were denied. No alternate publication, user-state cleanup or real stations cutover. Real `~/.local/state/tend/asks.json` was contaminated by an earlier test; genuine prior contents/manual recovery are unknown. Do not clean it yourself.
- Never directly touch `~/.config/tend/`. Later install authorization covers the requested binary swap, not configuration, secrets, real cutover or unrelated state.
- No force push, reset-hard, rm-rf, dependency installation, permission/config changes, passwords/secrets, or denied-action laundering. Adrafinil is paused: no unpause/caffeinate/power workaround.
- PR tools first (`bash ~/.claude/hooks/pr-tools.sh …`); gh only after a stated tool limitation. Use local Conventional commits with `Co-Authored-By: Claude Code <noreply@anthropic.com>`. PR bodies end with the required Claude Code generation line. No publication is currently authorized past the binding stops.

## Current confirmed failure — next action

File: `tests/acceptance/files-actions.test.ts:110–149`.
Test: **“two real editors complete independent versions through one TypeScript owner.”**

At frozen source `f8755bb01`, ordinary/type/dependency/web checks and complete gate passed, but enabled acceptance was **77 pass / 1 fail**. The test’s `Promise.all` of versions 21/22 expected version 21 status400 and got200 (`:120–124`). **No production invalidation defect was observed.**

Independent investigation (report received, no source edits):

- Five exact acceptance repeats passed.
- Actual RPC + real language server observer reproduced **4 older-success responses among 200 parallel pairs**.
- For the same editor key, observed ordering was **v253 admitted → v253 fulfilled → v254 admitted → v254 fulfilled**. The older response was completed before supersession, legitimately200.
- Causally controlled actual-RPC probe: **v501 response held at required process IO → v502 admitted → release → v501400, v502200/version502**.
- Independent editor results, stale-v19 refusal, credential refusal, and unchanged saved text remained correct.

Useful exact artifact: **`.cache/editor-race-observer.ts`** (157 lines). Read it, especially generated process-boundary proxy and declaration wrapper (`:25–111`) and controlled sequence (`:137–150`). It runs the real server, not a fake completion backend.

Production boundary evidence:

- `examples/stations/files/tend.station.ts:29–32` dispatches the real owner’s `complete` directly.
- `examples/stations/files/backend.ts:88–119`: editor request identity/version is replaced **synchronously before the first await**, and checked again after completion (`:104–115`).
- `examples/file-authoring/typescript-completion.ts:44–59` defines required `CompletionIo` and its real adapter; `.processes.spawn` is `typeof Bun.spawn`. Real stdout/stdin and native exit custody must remain intact.

### Agreed narrow repair

**Fixture/factory only**, in `tests/acceptance/files-actions.test.ts`; production Files/backend/completion code should not change.

1. Inject a response barrier through the already-required **real process IO** (`CompletionIo.processes.spawn`) in the generated private fixture root. Run the actual language server and preserve byte streams, native methods, PID/exit/reaping/environment.
2. Start v21 and await custody of its response.
3. Start v22 and observe its actual admission through the existing declaration action boundary (the real handler must run; do not mock it).
4. Release v21 in a `finally`-safe flow; retain the original stale400/fresh200/version22 assertions and every surrounding auth/independence/TSX/save/reload/LSP-retirement assertion.
5. No sleeps, retries, larger bounds, new production test hooks, global/module patches, or relaxing the 400 to200.

Prefer a small fixture-owned barrier, not copying the observer’s entire trace/parser machinery blindly. Existing proxy probe is evidence/reference, not permission to assert internal calls or fake owned code. A real output barrier and public action readiness can establish overlap without changing the production seam. Ensure teardown/cancellation releases held reads.

`tdd-bug-fix` was just loaded for this invariant. Its red phase is already concrete: `.cache/refrozen-acceptance-20261004.log` and the 200-pair causal observer. Brian said continue after the proposed fixture-only direction. **No fixture repair has yet been implemented.**

## Completed source/checkpoints

Do not cherry-pick/reimplement them again. Details, decisions, red/green evidence and source hashes are already in the repository QA ledger:

- `backlog/releases/issues/16-followups-integration-qa.md` — chronological authoritative evidence; older failures/pending statements are dated history, superseded by later receipts.
- `backlog/code-quality/issues/01-remove-optionality-and-defaults.md` and `02-inject-io-interfaces.md` — remain OPEN/incomplete, with final owner inventory and excluded-gate gaps.
- `.cache/session-goals-20261003.md` — G1–G6 checklist; update rather than inventing a new program.

Implemented/integrated: effective launch preview and accepted account/admission; retained New worker words/drafts; archive subtree; Day rail/settings/reach; Files declaration-owned state; private immutable spare warm + refs-only catch-up; retirement compensation/narrow bad-cache fallback; full IDs; canonical required Clock/TestClock; prepared Pi discovery leases and frozen discovery environment; required station/channel/file/phone/grant/hosted IDs and clocks; explicit monitor/database/namespace/authority choices; frame posting and null-window refusal; relative fixture dates; React-owned Desk focus; drag clock-handoff fences; completion IO/native platform facts.

Independent review approved the corrected drag pair, spare correction, and completion checkpoint. Broader audit closure is NOT implied.

### Last necessary readiness fix is complete

Frozen source `8d56a18dc` had one ordinary timeout in the child SIGKILL escalation test. It reproduced on repeat9 before assertions. Observer found TERM file already `received`, child alive, clock0, pending `[2000]`, and **no fs.watch wake for30s**.

- `8383dffab`: lifecycle fixture emits TERM acknowledgement on existing NDJSON after marker write; test uses ping/pong initialization and replaying frames, then direct marker reads.
- `bbdabc01a`: one `readyFrames` factory for TERM + group-retirement callers, removes dead `waitFile`/watch/dirname.
- `f8755bb01`: QA record only.

Production `child.ts`, process-group retirement, kernel/manual-timers,2,000ms escalation and all original assertions/bounds unchanged. Before/after adjacent suites: **66 pass,264 assertions**; full types/deps pass. Independent exact TERM **40/40**, then paired TERM+group **30 each /60 passes /330 assertions**, no dangling processes. Incremental Comment Sicko pass found **zero lexical comments/suppressions**, previous13 contract comments unchanged. Do not reopen this diagnosis.

## Fresh main and no-comments status

`git fetch origin main` was permitted and completed. Main tip: **`093d33f43`**; two new main continuation commits were preserved through a **conflict-free 100-commit rebase**. No push/merge/update of MCP occurred.

Cursor role source: `.cache/no-comments-final-rebase-agent.md`.
Supplied rebased scope: `.cache/no-comments-final-rebase-scope.diff` (`093d33f43..4a937616e`). Native Comment Sicko agent type unavailable; a general-purpose adapter loaded the exact instructions, disclosed to Brian.

Broad final pass: **0 deletions/restorations/reruns/edits**, **13 public-API-contract comments in6 files retained with symbol/test evidence**, no suppressions/MUST KILL/architect/encoding work. Only actual added/changed lexical comments inspected; main’s cleaned comments, docs, prompts and runtime/generated-source strings excluded. Incremental two-file readiness fix pass: **0 new comments/suppressions**, no action. Future fixture fix must get the same final incremental scope check after any rebase, not blanket rescanning main. #511’s ordered pass cannot be called done.

## Matched verification at current SHA

**Current `f8755bb01760050940f95c7d195377d64d61744b`:**

- Types and dependency/runtime pass (1,103 source modules,188 daemon modules; pending runtime/allowance inventory is not closed).
- Full ordinary: **11,715 pass,0 failures/errors,141 guarded skips,18 drawing todos**,11,874 cases,768 files,246.2s. `.cache/refrozen-ordinary-20261004.log`.
- Desktop/mobile web builds pass (only nonfatal >500kB chunk warnings). `.cache/refrozen-web-{desktop,mobile}-20261004.log`.
- Complete gate: **174 pass,0 failures/errors,11 guarded skips**,185 cases,12 files,297.8s. `.cache/refrozen-gates-20261004.log`.
- Enabled acceptance: **77 pass,1 fail**,78 cases,20 files,122.31s — editor fixture failure above. `.cache/refrozen-acceptance-20261004.log`.

These are not final green release receipts. A source fix requires a new commit/freeze and matched checks; never relabel this failure passed.

Skip/todo classification is already exact in REL-16. Preserve all18 drawing backlog todos; Linux/tool/loopback-SSH/soak/external-Linear/live-model guards are not completed work.

## Native state — prepared only, NO builds/install/device QA

Installed bundle inspected read-only at `/Applications/Tend.app`: identifier `dev.michiadas.tend`, version **alpha.66**. Candidate config is **alpha.67**, mobile counter **1109**, desktop signing `-`. Existing adb37.0.1 and AVDs `tend-phone`/`tend-tablet` verified by version/list only; no device launched.

Preservation driver +14 guard tests:

- `.cache/release-preflight/preservation-driver.ts`
- `.cache/release-preflight/preservation-driver.test.ts`

Two immutable prepared runs, both **NOT BUILT**, keep both:

1. `.../.cache/release-preflight/alpha67-final-8d56a18dc` — failed ordinary source8d; archive `579716ec8946d7c1264b6de96fa14a371f48e6874f18beb99b7887f933c9513d`.
2. `.../.cache/release-preflight/alpha67-final-f8755bb01` — current acceptance-failed source; archive `f2fac31248870e78a66cf1bf533890250fa66222a908bd9f2d119a7ef7e56711`.

Each holds5,970 frozen source files, separate Cargo/Gradle/Android/app state/cache/temp roots, and one barcode-scanner `.tauri` API generation preserved by checked rename. Their `prepared.json` proves SHA/source inventory. Do not copy changed files into them or rewrite receipts. Future corrected source uses **another fresh direct-child run**.

Driver preparation/build calls require full SHA + `--frozen`, source-clean/owned directories, unchanged HOME and actual XDG_CONFIG_HOME, no Java user.home redirect. It preserves generated API/project state, requires ad-hoc desktop signing, proves/pins a **fresh scratch** Android debug keystore before signing, never reads/copies user keystores, and does **no install/QA** automatically. Read before executing. No native artifact/APK currently exists from this session; do not claim one.

After all final green checks: full preserved desktop and Android builds, signature/version/source-provenance checks, authorized backed-up desktop swap, owned disposable emulator only. Actual QA: effective defaults/account/draft refusal/reopen; archive subtree/refusal restoration; Day/calendar/reach; phone enrollment/board/durable requests/composer/IME/restart/orientation/light-dark. Deliver the APK and truthful report. Real stations cutover/Pantry/devbox/setup remain separate or blocked.

## Broad audits remain incomplete

CQ records contain the precise measured snapshot (not approved debt):180 defaults/95 files;13 all-optional candidates/8 files; date/wait/patch inventory. Owner’s preserved worktree `.claude/worktrees/agent-aa21cf22caa2b5933/.cache/g2/` holds exact JSONs and logs. Untracked `tooling/check-clock.ts` +test there are **NOT INTEGRATED**: six scanner tests pass but seven proven alias/property/patch/sleep misses, startsAt false positive, no approved manifest/wiring. Do not auto-baseline/allow or include them in native source.

Original daemon52-site table:38 verified migrated,14 remain; nine have denied/unproved dirty implementations and five untouched. See REL-16. No denied peer execution.

## Tools/skills/next-session notes

- `/opt/homebrew/bin/bun` **1.4.2**; prepend `/opt/homebrew/bin` to PATH for `bun run …` child commands. `~/.bun/bin/bun` is1.3.2 and rejected by shard guard.
- `CLAUDECODE=` gives visible Bun pass lines; never `--pass-with-no-tests`.
- Complete gate needs the existing executable:
  `/Users/brianmeier/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`.
- Suggested ongoing skills: test-writing, inject-io-interfaces, tdd-bug-fix; controlled-refactor only if the narrow fixture fix exposes real sibling duplication. Module-design/deep-restructure principles apply; their real installed skill files were read when the resolver lacked them. Browser work: agent-browser / agent-browser-smoke-test; native browser fallback only within permissions.
- Do not execute Theo prototype/workflow tools for Tend. No automatic user-home/config/permission edits. Max3 agents.
- Prior agents/reviewers completed; **none appeared in current ListAgents** at handoff. Do not invent pending results or rely on old agent IDs. Relevant evidence is in artifacts/reports above; spawn focused replacements only as needed.
- Main transcript context: `/Users/brianmeier/.claude/projects/-Users-brianmeier-dev-tend/9478d210-8901-437c-a127-09c61be556ad.jsonl` for historical approvals/tool boundaries if exact details are needed, not for bulk rereading.

## Alpha.68 final artifacts verified; native UI QA awaiting unlock — 2026-10-05

Frozen implementation source6888407306393d8e5bd9c629e3fbae6b9354a7e5 now has
successful full desktop and Android builds in the fresh immutable run
`.cache/release-preflight/alpha68-final-688840730/`. The unchanged Linux daemon
budget is met at8365014bytes. All133 embedded assets decode;119 shared unchanged
assets, including the large-window asset, byte-match Android's rebuilt web dist.
The two HTML entry points and12 hashed platform-build assets are not claimed as
cross-platform byte matches. The isolated packaged daemon startup/shutdown probe
passes without forced kill, leftover endpoints, or cleanup errors.

Android package dev.michiadas.tend.mobile has versionCode1110, verified signature,
APK SHA2565afb16d18774dce7154e9ad52b59fbf47cba424a75378d90f214daccefc0d3ee.
Official model assets/native decoder bytes and local module descriptors are
verified in the APK. Delivery is
`<run>/delivery/Tend-alpha68-android-1110.apk`; its manifest records source archive
80f19241d1fb13022192ad298da65d5c848f6c28626592951e7fb8bd3880a2f4 (5976files),
and scratch certificate34f23147fe2ec86a988eaa09760d480210baadc3bac2425dc0552e26e9517465.
Physical phone is untouched; no in-place update over another signer is claimed.

The existing alpha67 app has a signature/file-inventory verified backup at
`<run>/qa/daily-driver-backup/Tend-alpha67-before-alpha68.app`. Alpha68 is staged at
`/Applications/.Tend-alpha68-688840730-stage.app` but NOT swapped or launched.
CUA reports the Mac locked. Brian has been asked to unlock manually; no unlock,
backend invitation mint, daily-driver config change, or emulator launch occurred.
Normal UI quit/swap/launch, actual daemon identity proof, production native QR/
restart/revoke/QR-only scanner handoff, exact cleanup and final main push remain.
Fresh origin/main8113c6cc5 is an ancestor; only UI975ce4168 and compression688840730
implementation commits remain unpublished. PR511 is already merged. No unrelated
binding stop or broad audit/QA gap is waived. Full build receipt is
`.cache/candidate-alpha68-688840730-serial-verify-build-20261004.json`.

## Alpha.68 installed; scoped native revocation QA verified — 2026-10-05

Implementation source688840730 is installed asalpha68 after signature/inventory
verification and backup. The actual socket-owning daemon PID81916 maps
`/Applications/Tend.app/Contents/MacOS/tend-daemon`, matches the new bundle hash,
and reports health buildalpha68; stale daemon67657 is gone. Normal dev-brian
startup initially requested interactive SSH reauthentication, then automatically
reconnected. Existing stations are visible; pre-existing Worker arrival failure
remains. Brian's existing Day pane was restored after Connections QA.

**The post-revocation code-entry issue is verified fixed.** The exact signed
original APK (installed hash5afb16d18774dce7154e9ad52b59fbf47cba424a75378d90f214daccefc0d3ee)
used the real desktop UI invitation, bundled native decoder and standard sealed
TLS path to reach Home over production away. One QA device
7d68c7a2-6516-481f-8a67-ecf47e196f71 was paired. Cold force-stop/relaunch reopened
Home without scan/storage seeding, with the identical id/pairedAt and away link.
Desktop UI revoked only that QA grant. The phone then showed “This device is no
longer paired.” with QR instruction/Scan button and no EditText. Scan handed off
to the actual native camera/Cancel view; its consumed QR was refused without
reenrollment. The empty pre-QA device baseline is restored. Exact VM6868 /serial
emulator-5580 was normally stopped, parent52273 joined, PID/serial/port5580 absent.
No physical phone, real request, workflow, mirror or station cutover was mutated.

**Open finding — first fresh install camera startup.** Two fresh original-release
emulator starts showed “The camera could not scan” before Android's permission
prompt. A normal cold app relaunch recovered; the complete native flow above
passes after that recovery. This first-launch failure is NOT claimed fixed or
relabeled passed. The isolated agent compared workingalpha67/finalalpha68:
Java DEX/scanner/permission methods, launcher and generated capabilities match;
fresh native library identity68 is proved. Private logger/event/command-name
copies with unchanged Rust/permissions exposed successful QR decoding/sealed
navigation and an expired-code refusal, with no diagnostic grant. They were NOT
used for the final successful release run. Diagnostic VM89870 was stopped/joined
and evidence renamed intact to`<run>/qa/production-phone-diagnostics-preserved/`.
Original source/signatures/artifacts remain unchanged. Cause of first-start
failure remains unconfirmed; broader phone Day/Workers views and REL-16 audits
are still open. No dependency download, permission broadening, configuration or
power workaround was used. One-time emulator camera access was the existing
human-approved synthetic-image scope.

Receipts/screenshots: `<run>/qa/production-phone/qa-result.json`,
`revoked-screen.{xml,png}`,`revoked-native-scanner.png`,
`revoked-native-handoff.{xml,png}`,`installed-release-proof.json`,
`<run>/qa/running-daemon-proof.json`,`<run>/qa/daily-driver-install.json`.
`<run>` is `.cache/release-preflight/alpha68-final-688840730`.
Delivery and its source/signature/QA manifest:
`<run>/delivery/Tend-alpha68-android-1110.apk`, `manifest.json`.

Changed release paths: `apps/mobile/web/src/PairedRoot.test.tsx`,
`packages/protocol/src/wire-vocabulary.ts`,
`native/tend-shell/Cargo.toml`, `native/tend-shell/Cargo.lock`,
`native/tend-shell/tauri.conf.json`, `native/tend-shell/tauri.android.conf.json`,
`native/tend-shell/tauri.ios.conf.json`,
`tooling/build/embedded-phone-app.ts`, `tooling/build/embedded-phone-app.test.ts`,
`tmp/handoff-followups-release.md`,
`backlog/releases/issues/16-followups-integration-qa.md`.
The UI regression/version identity and lossless compression commits are975ce4168
and688840730 respectively. PR511 was rebased/reviewed/fixed and merged8113c6cc5.
11714 ordinary tests,174 gates and78 acceptance tests pass at the integrated UI
source; final compression change has16 affected tests/80 assertions, full types,
full native builds/signatures/startup proof. Original8MiB daemon budget is intact.
No test/receipt/audit limit has been relaxed. Source/build identities and all
failed attempts are retained separately. Final record-only commit and normal
HEAD:refs/heads/main push are authorized; no force/tags/unrelated local-main work.
Publication outcome will be verified from the remote immediately after push.

## Station activation fault lifetime repair — alpha.69 candidate, 2026-10-05

The live station check applied both ready updates through Tend's UI and proved
all12 station rows have no pending source version. Both daemon68 health identities
are ready and the remote artifact generation matches the installed bundle.
All8 configured station trees match the authoritative setup repository across
1920 code files; no setup repository, credentials, configuration or mirror was
edited/published. All8 authored view bundles serve HTTP200 at their active
fingerprints;4 hosted stations use Tend's normal default surface.

Workers still displays a historical arrival error even though its current source
settles arrivals without naming. The isolated real-host regression proves the
previous activation's arrival failure survives replacement/restart. The generic
repair clears only loop/arrival runtime conditions when a new activation is
committed; a view-only refresh retains the existing activation's error. New
handler failures still narrate, successful arrivals clear them, and late retired
callbacks remain fenced. No workflow names, message parsing, user data cleanup,
new API, process policy or source-source replacement is introduced.

Red evidence:2 expected failures/1 view-only control pass. Green:4 regressions /
15 assertions, affected full suites198 pass/0fail/943 assertions. Full types pass.
Full core/station/machine shards5353 pass/0fail,136 guarded skips/18 existing todos.
Boundary/runtime checks pass. Receipt folder is the private ignored
`.cache/stations-latest-audit-20261005/`; failed/interrupted checks are preserved.
Version advances toalpha69/mobile counter1111 so actual daemon startup takes the
changed implementation. Fresh source-frozen native builds, backup and install,
remote generation and all-station health verification are still pending.

The operator also requested devbox debugging and then explicitly approved resting
33 idle Claude sessions while preserving the Day assistant. Global memory
exhaustion was confirmed in kernel logs; a development server inside the Tend
service group was killed. The VM was subsequently rebooted by the operator.
32 supported rest operations are verified, all32 records remain, and the
33rd session changed epoch and was verified in the archive; an earlier rest
reply was unconfirmed, so no further operation was sent after that change.
The archive cause is not established.
Day assistant remains running. Tend group memory fell from15.2GiB to2.7GiB;
available VM memory is21GiB and swap is effectively empty. Raw guest logs, cloud
identities, user session lists and source metadata remain private under.cache;
none are copied into this Git history. No VM resize/reset, arbitrary process kill,
private-key/config read, power or policy edit was performed by this agent.

## Alpha.69 installed; all-station health and memory recovery verified — 2026-10-05

Frozen implementation source `0cd8f591c2a3daa6112ecf95cfce85d46612f6e7`
is installed as `0.0.1-alpha.69` after signature and file-inventory verification.
The previous daily-driver bundle is backed up at
`.cache/release-preflight/alpha69-stations-0cd8f591c/qa/daily-driver-backup/Tend-alpha68-before-alpha69.app`.
Normal app startup updated dev-brian. The actual local daemon executable matches
the installed bundle; the remote health build and artifact generation match its
packaged Linux artifacts. Both daemons report ready.

All 12 stations are active: one local and 11 on dev-brian. No station has a
pending source update or runtime fault. Workers' historical arrival failure is
gone after activation replacement. The eight configured source trees match
1,920 authoritative code files; their eight authored view bundles return HTTP
200 at the active fingerprints. Four hosted stations use the normal default
surface. Tend's Machines UI confirms all stations active, and the existing Pull
Requests pane was restored afterward. These are runtime/source/view checks;
business workflow side effects were not manufactured for this QA.

Fresh post-restart memory check at 14:45 UTC: 31 GiB RAM, 10 GiB used, 21 GiB
available, 56 KiB swap used, and load averages 0.28/0.45/0.64. Tend's service
group uses 1,659,527,168 bytes (about 1.55 GiB), zero swap, and has no automatic
restarts. The earlier global OOM exhausted RAM and swap; resident agents, tool
processes, and the killed development server in Tend's group contributed.
The daemon itself had been roughly 0.5 GiB. The operator's reboot and approved
session rests relieved the pressure; resuming many concurrent workloads can
recreate it. All 32 confirmed rested sessions retain their records and stayed
rested through this upgrade. The 33rd session's earlier reply was unconfirmed;
it changed epoch and was found archived, so no further operation was sent.
Its archive cause remains unknown. The protected Day assistant is running.

Verification at the frozen implementation: 11,718 ordinary tests pass, zero
failures, 141 guarded skips and 18 existing todos; 174 gates pass with 11 guarded
skips; all 78 acceptance tests pass. Types, dependency boundaries and runtime
checks pass. Full desktop and Android builds, signatures, source/version checks
and isolated packaged-daemon startup/shutdown pass. Android counter is 1111;
the signed delivery APK is in the same run's `delivery/` directory. Alpha.69
phone production QA was not repeated; the earlier first-install camera finding,
broader workflow QA and unrelated audit allowances remain open.

Final live receipts are `qa/station-maintenance-result.json`,
`qa/running-daemon-proof.json` and `qa/daily-driver-install.json` under
`.cache/release-preflight/alpha69-stations-0cd8f591c/`. Build/check receipts and
failed attempts remain separate and ignored. This final record changes only
this handoff and `backlog/releases/issues/16-followups-integration-qa.md`.
Next is the already authorized normal main push and exact remote-HEAD check.
