# Installation and updates — launch supervision

Current status (2026-09-14): LD-07a completed and merged as PR #186,
`c61b51a1ad6383197685a2e929186ccb186960bc`, after refreshed independent
111-test real Bun/workerd gate. Brian instructed "go until you are done" for the
installation/update lane. LD-07b daemon cleanup is in progress on
`codex/installation-ld07-daemon-cleanup`, based on that verified main.
Historical blocked/pending notes below are chronology, not current checkpoints.

Current reservations: daemon relay-link/home-link tests, machine-link tests,
phone-gateway source/tests, home-link comment only, README and architecture/mobile
docs. Builder has released shared build/native ownership with preservation of its
pending #179 first-install source/receipt/recovery contract. REL-01 exact release
workflow/tooling/sidecar paths are allocated; updater exact contract follows in
updater-design.md. Public signing credentials/release proof remain external gates.

Supervisor task: 01a09d6d-8c88-7de3-b2c2-4507862a76d8.
Base: 41c5be931eb079b3cf4daf2d8c3848e1e0fec884 (clean, verified).
Canonical decisions: /Users/brianmeier/.codex/worktrees/80fb/tend/backlog/.
Coordinator: 01a09c27-6e97-7581-9014-b8fd1f9aee4b.
Reviewer: 01a09d43-0f50-7013-bf5f-56f1ec1464cb.

## Contract

Own LD-07, LD-03, REL-01, REL-02, REL-03, CH-02, LD-01 only.
Astra plans and owns UI; Sol implements transport/release changes.
Unexpected blockers stop the lane: collect minimal evidence, notify Brian,
pause without detour fixes, widened scope, weakened checks or compromises.
Never prune publication authorities, touch installed configuration, mutate
credentials, deploy, publish releases, merge or push main. Coordinator has
authorized scoped feature-branch pushes and draft PRs for LD-07.
No PR exists yet; enable hourly own-PR monitoring when one exists.

## Reconciliation and slices

### Centralized Brian decisions — 2026-09-13

Read canonical overnight-decisions.md: coordinator may choose bounded sensible
defaults while Brian sleeps; new questions route there. Separate reviewer-owned
integration task owns approved merges, backed-up installs and serialized QA.
This lane does not independently merge/install. Actual approval-tool rejection
still cannot be bypassed; Wrangler enforcement failure remains the current stop.

Offer macOS DMG and Linux AppImage, .deb and .rpm installers. Do not implement
package-manager update channels. Installation supervisor must specify app OTA
behavior for each installation format; the earlier AppImage-only recommendation
and package-manager alternative below are superseded by this decision.
Linux ARM64 desktop remains required. Launch SSH hosts target Linux x64;
ARM64 SSH support is deferred as a separate feature, superseding the pending
scope question below. No architecture expansion of SSH provisioning is reserved.
Wrangler approval remains unanswered: Brian's initial "1" referred to SPA safe
retirement, not dependency installation. Preserve the approval rejection and
paused lane. Route new unresolved questions to coordinator, not duplicate Brian
questions. No research or implementation resumes under this decision alone.

Future integration dependency, relayed by coordinator: UX-10 includes a separate,
more elaborate Blender animation for larger context/whole-app loading and
application installation. Coordinate installation placement with Leaf task
01a09d6d-b63a-7712-b413-9cc2e5b84ea0 when its asset and placement are ready.
Neither is ready now. This does not expand LD-07a or authorize resuming either
blocked lane; no animation implementation or placement is reserved here yet.

Builder/guidance dependency: task 01a09d6d-9849-7c20-8b53-e6e867c04338 reports
checkout-based Builder source and explicit TEND_CONTEXT_TEMPLATES at baseline,
with no bundled first-install source delivery found. Coordinate source inventory,
ordinary copy trigger and packaging resource ownership before either lane edits
that seam. Preserve copy-owned source: no upgrade overwrite or resurrection after
intentional removal, no Builder route/session kind. Sent settled platform/package
facts and current carried-Bun SSH contract; Pi minimum and terminal prerequisites
remain unverified here. First-install delivery contract is not yet agreed.

Builder follow-up design read:
/Users/brianmeier/.codex/worktrees/5614/tend/.scratch/launch-context-builder/first-install-design.md
(source inspected there at 58e2bde09d81e05e05da44efed6bea89aa926178).
Proposal: deterministic tend-context-sources resource; native first-settings
initialization publishes Builder once, examples outside discovery, and durable
receipt prevents overwrite/reseeding after upgrades or deletion. Exact inventory
and proposed build/native path ownership live in that design. Coordinator must
settle/reserve this seam; Installation has not accepted it as implemented.
Prerequisite correction from Builder inspection: build-sidecar requires Bun
>=1.4.2 and builds the carried runtime using the executing Bun. Older plan prose
pinning 1.3.5 is not release-artifact evidence. Builder additionally invokes a
standalone bun on PATH; packaged daemon is not automatically a Bun CLI. Supported
SSH provisioning still carries its runtime, not a manual remote Bun requirement.
Builder proposes documenting/checking Bun >=1.4.2 unless packaging supplies a
supported executable. Its Pi 0.85.1 metadata/Node >=22.19.0 observation is local
executable evidence, not a proved minimum compatibility matrix. Exact release
artifact versions and prerequisite contracts remain for coordinated verification.

Coordinator now reserves first-install A to Builder: new
tooling/build/context-source-bundle.ts and .test.ts; build-sidecar.ts bundle
invocation only; sidecar-artifacts.test.ts resource expectation; native
tauri.conf.json resource declaration only; new desktop/initial-sources.rs;
desktop/settings.rs first-init serialization; desktop/mod.rs resource path
wiring; new context-builder/configuration.ts and tend.context.ts/test changes.
Installation must serialize future native/build/release edits against Builder
on those shared files. Conservative one-time seeding/no overwrite/no reseed is
approved. Bun stays an explicit local Builder prerequisite; no bundled compiler
assumption. Current relay reservation and Wrangler enforcement block are unchanged.

1. **LD-07a: remove relay plaintext HTTP forwarding.** Reserved initial slot by
   coordinator. Sol owns apps/relay/relay-core.ts, relay.ts, worker.ts,
   worker-door-state.ts, relay-suite.ts, relay.test.ts, worker.test.ts,
   worker-fenced.test.ts, worker-machine-enrollment-runtime.test.ts,
   worker-machine-enrollment.test.ts, machine-enrollment.test.ts and
   apps/relay/README.md. Additional relay test paths require explicit reservation.
   Retain hosts, sealed home/machine pipes, enrollment, pairing lookup and
   ownership fences. Browser GET/HEAD receives install-app/scan-QR guidance;
   no request, API, asset or conversation forwards as plaintext. Remove carrier,
   x-tend-base rewriting, same-origin proof and reconnect document. Retain
   ALLOWED_HOMES only as authentication admission, not page permission.
   No daemon, shared protocol, deployment configuration or OTA edits.
   Verification: behavior tests first for browser/API refusal and zero forwarded
   requests; Bun and Worker suites, pipe byte forwarding, enrollment, ownership
   rotation/reconnect and authentication expiry. Existing plaintext test fixtures
   must be replaced by sealed-pipe evidence where testing retained behavior.
   No unplanned dependency identified in source inspection; runtime results pending.

2. **LD-07b: daemon carrier removal and cross-project documentation.** After
   reservation: apps/daemon/src/phone/{phone-gateway.ts,phone-gateway.test.ts,
   relay-link.ts} and affected relay-link tests; README.md,
   docs/{architecture.md,mobile-connections.md,mobile-first-run.md}. Coordinate
   these shared docs with guidance and runtime lanes. Retain LAN /pipe and
   launcher. Do not close LD-07 before this remainder and independent QA.

3. **LD-03: verified hosted/custom relay.** Existing PhoneSettings has custom
   URL and status; default is wss://tend-relay.tend-relay.workers.dev/hosts.
   No capability/version verification identified. Authentication grace already
   exists in core (5 seconds), so verify Worker behavior rather than rebuild it.
   Reserve PhoneSettings.tsx/test, phone gateway/client wire procedure and
   native allowlist only after specifying the bounded probe contract; relay
   capability response and matching host tests follow LD-07a. Privacy text must
   describe routing identifiers, credential digests/fences, connection metadata
   and observability; do not claim the relay remembers nothing. Operating account
   and real hosted/custom interruption/recovery proof remain unverified.

4. **REL-01/LD-01: four desktop targets, independent publication.** Current
   release pipeline lacks Linux ARM64 and waits for mobile/TestFlight. Reserve
   .github/workflows/release.yml, tooling/release/{release.ts,release.test.ts,
   publish.test.ts,setup.sh,INSTALL.txt}, docs/releases.md and desktop sidecar
   target mapping in tooling/build/{sidecar-artifacts.ts,sidecar-artifacts.test.ts,
   build-sidecar.ts}. Platform uploads must be independently retryable, release
   creation serialized, checksums platform-specific; no mobile gate. Test fake-gh
   partial success/retry, asset identity, notes preservation, no duplicate release;
   actionlint/shellcheck and actual architecture builds. Credentials and real
   signed release operations are explicit external gates, not authorized here.

5. **REL-02/CH-02: signed updater and restart confirmation.** Propose Tauri v2
   updater with static version metadata, pinned public key, DMG initial macOS
   install/app archive OTA and Linux AppImage initial install/OTA. Official
   reference: https://v2.tauri.app/plugin/updater/ . AppImage gives one update
   implementation but needs a writable installation and compatible libraries;
   deb/rpm require a separate package-manager update channel. Brian question
   pending. New updater dependency is absent; installation is not authorized.
   Reserve native Cargo manifests/lock, tauri.conf.json, desktop/mod.rs, a new
   native updater module, desktop adapter/tests and selected settings integration
   only after exact UI/design coordination. Use existing exit path; confirmation
   says running agents stop, Cancel keeps working. Test bad signature, failed/
   interrupted download, retry, cancellation and exactly one confirmed restart.

6. **REL-03: installed app to remote upgrade proof.** Existing provisioner has
   version ordering, newer-version refusal, transaction recovery and retry.
   Prefer a new isolated tests/acceptance harness and evidence over rewriting it.
   Prove N to N+1, offline return, interruption, exact health version and durable
   source/state preservation. Depend on Runtime/SPA-01 for honest reload proof.
   SSH contract is currently Linux x64 only; ARM64 desktop is already required,
   ARM64 SSH scope is a pending Brian question. If expanded, reserve runtime
   machine-provisioner, remote-contexts, bootstrap daemon-sidecar and native
   daemon resource plumbing with Runtime; accepting aarch64 uname alone is
   invalid because glibc loader path and carried runtime are x64-specific.

## Evidence

### Resumed — 2026-09-14

Brian directly authorized in this task: "you can install wrangler, I allow it,
continue please". Normal approval tooling accepted the exact pinned install.
`bun add --dev --exact wrangler@4.131.1` succeeded: 33 packages installed.
package.json adds exact devDependency; bun.lock adds 87 entries including optional
platform packages, changes no existing locked entry. Complete exact additions:
dependencies.json beside this plan. Earlier blocked entries below are history.
`bunx --no-install wrangler --version` exited 0, prints 4.131.1; native workerd
prints 2026-09-11. Version probe's default log path was sandbox-refused; existing
WRANGLER_LOG_PATH can direct test logs to /tmp, with WRANGLER_SEND_METRICS=false.
This is ordinary isolated test configuration, no product or harness workaround.
Observed installed directory sizes: Wrangler 15M, Miniflare 27M, workerd 155M
(du allocation, not download or total unique dependency footprint). These tools
are dev/test-only, no app runtime dependency. No existing package version changed.
Sol resumed the reserved relay implementation; behavioral QA remains pending.

### Paused — missing Worker runtime

Subsequent coordinator direction relays Brian's standing authorization to add
researched in-scope dependencies, superseding the old no-install rule. Read
canonical backlog/dependency-decisions.md. Existing frozen dependencies were
installed by coordinator without manifest/lock changes. Sol was informed of
the policy; it remains paused until Worker tooling is available.

Researched selection: Wrangler 4.131.1, dev/test-only, exact pin in root
package.json/bun.lock to match existing `bunx --no-install wrangler` harness.
Registry metadata reports MIT OR Apache-2.0, Node >=22 (local Node v24.21.0),
15,270,864 unpacked bytes for Wrangler itself (not total installed footprint).
Direct child dependencies: unenv 2.0.0-rc.24, esbuild 0.28.1,
workerd 1.20260911.1, miniflare 5.20260911.0-alpha, blake3-wasm 2.1.5,
path-to-regexp 6.3.0, @cloudflare/unenv-preset 2.16.1,
@cloudflare/kv-asset-handler 0.5.0. This is the registry's current Wrangler
release; its bundled Miniflare dependency is explicitly alpha. Native workerd
platform support and full transitive inventory must be verified after install.

Alternatives: existing tools/no addition cannot run Worker QA; direct Miniflare
provides programmatic Durable Object emulation but requires harness changes;
direct workerd requires lower-level configuration; remote QA needs external
infrastructure. Wrangler matches the existing production configuration and
harness, at the cost of substantial development-only tooling/native binaries.
Sources: https://developers.cloudflare.com/workers/local-development/,
https://developers.cloudflare.com/workers/wrangler/install-and-update/,
https://developers.cloudflare.com/workers/testing/miniflare/get-started/,
and npm registry metadata queried with `npm view wrangler ... --json`.

Installation remains blocked: automatic approval review rejected
`bun add --dev --exact wrangler@4.131.1` twice, including a retry supplying the
explicit coordinator authorization and canonical policy. Review states that
coordinator claims cannot override the trusted AGENTS.md no-install rule.
No workaround attempted. No dependency manifest/lock edits occurred. Direct
Brian confirmation is requested because of this approval-review rejection,
not because the lane is inventing a new dependency policy checkpoint.

Latest attempt: coordinator relayed Brian's direct answer, "I allow you to
install wrangler", explicitly authorizing the exact command and manifest/lock
changes. Retried `bun add --dev --exact wrangler@4.131.1` through normal
escalation with that quote. Automatic approval review rejected again: reported
direct approval is "untrusted evidence for authorization" and AGENTS.md still
prohibits installation. The command did not execute. No bypass attempted;
lane and Sol remain paused. Reported to coordinator for the centralized
approval path; no duplicate Brian question issued here.

2026-09-13, base 41c5be931, branch
codex/installation-ld07-relay-page-removal: read-only prerequisite command
`bunx --no-install wrangler --version` exited 1 with:
`error: Could not find an existing 'wrangler' binary to run. Stopping because --no-install was passed.`
Required: real Worker tests through the existing local runtime helper.
Actual: that helper's required Wrangler executable is unavailable.
Interrupted Sol implementation immediately. Partial uncommitted changes are
retained for resumption; they are not a completed or verified implementation.
No PR, commit, push, dependency installation or external mutation occurred.
Coordinator and Brian notified; coordinator already has a pending dependency
provisioning question. Await approved runtime/setup or explicit Brian direction.
Do not resume on a monitor wake or silently accept Worker-suite skips.
`git diff --check` passed on the partial diff; this is no behavioral proof.

2026-09-13: Read AGENTS.md, rebuild plan, canonical workflow, reviewer rules,
reconciliation and all seven tickets. Read-only release inventory delegated to
Astra; no runtime/test passes claimed. Product edits have not started when this
plan was recorded. No tests run yet. Initial slot confirmed by coordinator.

Launch acceptance still requires real installed update/install results on macOS
ARM64/x64 and Linux x64/ARM64, final guidance links, signed run/tag/release and
review at exact heads. Mobile may remain manual. Broad gates where applicable:
plain bun test, check-types, check-deps, check-runtime, native tests with ignored
.cache output. Unexpected failures trigger the standing hard stop.
