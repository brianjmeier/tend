# Releasing Tend

[CI](../.github/workflows/ci.yml) checks pull requests except components targeting `codex/public/pre-main`.
On a push to main, [the main workflow](../.github/workflows/main.yml) reuses a successful PR check
only for the same tree and base commit. Otherwise it runs CI again.
[Upgrade and release](../.github/workflows/update.yml) runs the desktop platform upgrade
checks and delivers desktop releases independently of mobile. [Mobile upgrade and release](../.github/workflows/mobile-release.yml)
runs the Android and iOS upgrade checks and delivers signed phone builds on separate,
non-blocking tracks triggered by the same version tag, so a mobile failure never blocks a
desktop release and Android and iOS never block each other. A maintainer can also start a manual rehearsal
without signing or publishing. Only a new stable version tag starts delivery. The maintainer’s push is the approval,
unless you turn on [Candidate and Stable](#candidate-and-stable) to test the signed files first.
No separate GitHub App or second approver is needed for a tagged release.
Upgrade and release never creates a source tag. [Cut a release](../.github/workflows/cut-release.yml)
pushes it with the maintainer's token on a main commit that has passed a rehearsal.
For fast local pre-tag rehearsals on Apple Silicon (without touching release signing credentials),
see [Local CD Rehearsals](local-cd.md).
Local installs use `local/vX.Y.Z` tags and a separate loopback feed.

Each desktop runner builds `tend-daemon` with `bun compile` on its own
architecture. The daemon and the local relay share the executable and run
as separate processes. The daemon uses its compiled roles and toolkits
when the shipped source matches its build. Edits to that folder switch it
to the live loader until the original files return. Personal roles and
toolkits always use the live loader.

The signing job takes each architecture's native daemon, `tend-runtime`
and code from the tested desktop. It creates all three linked-machine
archives after signing the Mac binaries and writes their sizes and digests
into every desktop manifest before signing the updates. A desktop can
also pack its own pair offline for another machine on the same platform.
A helper fingerprints the current executables and code before reusing a
local archive or accepting a matching peer marker. It checks the cached
bytes under `ships/local` in the data directory. After a restart, the
inputs must match the saved record and the archive must match the release
digest. Otherwise the helper rebuilds it. The package includes regular
files from the source directory under `code/`. A symlink to an external
role or toolkit can reload on Home, but its target stays on that machine.

For other platforms, a helper streams the release archive into a private
temporary file. It verifies size and SHA-256 before renaming the file into
the cache. Concurrent links share preparation. Each SSH process reads
the verified file from disk, and the peer checks the digest again.
The [cross-platform benchmark](backend-cross.md) exercises that path.

The companion supplies the Bun CLI for SDK checks and toolkit tests.
Linked machines need no system Bun installation. Earlier releases that
sent only the portable executable retain their original upgrade checks.

[Backend benchmarks](backend-benchmark.md) compare the three daemon builds,
including a run with 100 simultaneous agents.

The [tag request](../.github/workflows/request-release.yml) has no token
permissions, checkout, signing environment or artifacts. Its successful
completion starts the [default branch workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run).
That workflow verifies the request came from this repository, the workflow
path and the event. The workflow and the jobs that decide whether to trust a
request, _plan_ and the phones' _protections_, run main's own commit. Every
later job checks out and builds the tagged commit (`SOURCE`), so main keeps
moving while a release is cut. From main's code, plan requires the tag to
resolve to that commit, the commit to be on main, and the three delivery
workflows and `tooling/release` to be unchanged between it and main's tip, so
main's workflow never drives older release scripts. Protections checks again,
through the API, that the tag names that commit and that it is on main. A
request that fails these checks spends its tag. Every build and artifact
transfer takes place in the trusted run.

## Git for managed worktrees

Tend keeps a repository’s attributes from running filter, diff and merge
programs on every Git command it runs. Git 2.41 and newer take
`--attr-source` on each command. Older Git, such as Apple’s 2.39 on macOS 15,
Ubuntu 22.04’s 2.34 and Debian 12’s 2.39, gets a line Tend keeps last in each
managed clone’s `info/attributes`. Tend asks `git --version` once per machine
and refuses, in words, when it cannot read the version or keep that line. The
person’s own lines in that file stay. The macOS 15 fresh-runner upgrade job
sets `TEND_GATE_GIT=older-than-2.41`, so it runs on Apple’s Git and fails if
that runner ever ships Git 2.41 or newer; every other upgrade run checks the
isolation its machine’s own Git takes. On older Git that line also applies to
a person’s own Git commands inside a worktree Tend made, so Git LFS and other
filters do not run there either, and a `git add` of an LFS-tracked file
commits the whole file. Tend tells Home once per machine the first time it
isolates a clone there that way, and suggests updating Git. Once that machine runs Git
2.41 or newer, Tend takes its own line out again and leaves the person’s
lines. Their own checkouts elsewhere keep their filters.

Tend sets no Git version floor for security fixes such as CVE-2022-23521.
Apple and the distributions patch their builds while keeping the older
version string, so a floor would refuse patched Git.

## Upgrading settings from 0.0.19

Include the [setting declaration change](../apps/site/docs/own-toolkit.html#setting-jobs)
in the release notes. Each setting in a personal role, toolkit or installed
plugin now needs a `job`. Check the loader report for the setting ID and
update the source before relying on that toolkit. An empty settings list
needs no change.

The wire format now carries the job with each listed setting. Upgrade the
phone and linked machines alongside Home before testing remote settings.

## Upgrading from 0.0.19 to Leasehold

Include these steps in the release notes before distributing the first
[Leasehold](leases.md) update. Check the desktop and each linked machine.

1. Back up any data to keep, including stopped Supabase databases. Release
   browser, database and development server leases in the previous version
   and verify cleanup before upgrading. Releasing a database deletes its data.
2. Check that Tend can find Node.js 22.18 or newer on each machine that
   provides leases. The app includes the worker and requires Node to run it.
3. If an update already happened with old leases, review the earlier
   resources on the affected machine with the person who owns them.
   Leasehold leaves the old records in place and cannot reclaim them.
   Preserve the data before arranging cleanup with the previous version.

## The Nix package and nixpkgs

[`nix/`](../nix/package.nix) packages the published Linux archives for the
flake and for nixpkgs. After a release is published, the
[Nix workflow](../.github/workflows/nix.yml) reads its checksums, builds the
package on both architectures and opens a pull request here with the new
`nix/release.json`. It then prepares the nixpkgs change, builds it on
nixpkgs' master and shows the patch in the run's summary.

The _submit_ job waits in the `nixpkgs` environment until a person approves
that patch. nixpkgs [does not accept](https://github.com/NixOS/nixpkgs/blob/master/CONTRIBUTING.md#automationai-policy)
automated submissions nobody reviewed. An approved update opens a pull
request from the maintainer's fork, or replaces the one still open.

The first submission stops at a pushed branch, because nixpkgs asks for the
description of a new package in its author's own words. The run's summary
links to the page that opens it. Later releases leave that branch alone, so
review changes made there are kept.

Set this up once:

1. Fork `NixOS/nixpkgs` to the account that owns this repository.
2. Create the environment `nixpkgs`, limit it to `main` and make the
   maintainer a required reviewer.
3. Add the environment secret `NIXPKGS_TOKEN`, a classic personal access
   token with `public_repo` and `workflow`. A fine-grained token cannot open
   a pull request in a repository its owner does not control.

## Using a desktop update

In the desktop app, **Updates** is the fourth button in the sidebar footer.
A dot appears when an update is available. Open the panel and choose
**Download** to fetch and verify it. **Install** unpacks the new version,
checks its identity and prepares it alongside the running app. **Refresh**
waits for active work to finish, switches versions and reopens Tend.
Closing the panel leaves the operation running. Cancel stops a download
or a pending wait. Switching immediately requires confirmation because
it can interrupt work.

Scheduled checks and checks from the panel look for an update without
automatically downloading it. An explicit local channel request can still
prefetch a development build. The app that is currently running controls
the upgrade experience, so older versions retain their previous controls
until they upgrade.

## What the checks prove

| Target                                                                         | Upgrade check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple silicon Mac, Linux x64 and arm64                                         | Launch the current desktop window and daemon in a temporary home. Observe the page opening its authenticated stream, load an edited toolkit and write a value through the daemon, download and verify the update, prepare the SDK and data, take the idle hold and install. A supervisor starts the replacement after the old daemon exits. The new window must connect to the exact build and the daemon must return the original value. The toolkit must load with its edited name and both original source files byte for byte. |
| Ubuntu 22.04, 24.04 and 26.04, Debian 12 and 13, Fedora 43, Nix and Arch Linux | Repeat the desktop test on both Linux architectures (x64 only for the official Arch image) under Xvfb and D-Bus. The [Nix filesystem](../tooling/release/nix-runtime.nix) starts from scratch with the locked nixpkgs loader, nix-ld and WebKit. These test user-installed folders with each runtime, without booting the distro or changing a system package.                                                                                                                                                                     |
| Linked Mac and Linux                                                           | Start the old Home and link an isolated account through a temporary loopback SSH server. Start a Tendy there. Upgrade Home, check that Tend replaced the peer daemon and archive and retired the old process, then read the old conversation and get a new reply.                                                                                                                                                                                                                                                                  |
| Android                                                                        | On a fresh API 35 emulator, install and launch the old APK, verify the pairing page, update in place and launch again. Check both APKs, signer, installed bytes, version codes, first installation time, app user and saved data.                                                                                                                                                                                                                                                                                                  |
| iPhone and iPad                                                                | Build simulator apps from the two revisions. Each family runs on its own machine. Pair the original app with a temporary Home and open its board. Upgrade in place, authenticate the saved device without a new pairing code and render the replacement board twice. Check bundle identity, exact build number, version and data container. Both jobs must pass. Only signed Apple delivery uploads to TestFlight.                                                                                                                 |
| Release only                                                                   | Repeat the desktop and linked checks on fresh GitHub-hosted runners, using temporary loopback SSH for linked machines, with the final signed downloads, the real manifest and the old trusted key. Update the Android emulator with the signed APK that will ship. The full source CI suite must pass too.                                                                                                                                                                                                                         |

The baseline is the latest stable release in the public downloads repository.
The manifest must name the same version and source commit as its source tag.
The desktop binaries and signed APK come from that release. Before there is
a public release, the checks use a [pinned source snapshot](../tooling/release/bootstrap.commit)
at 0.0.0. This fixture is the reviewed 0.1.77 source with only its three
version pins changed. It lives on the separate branch `codex/public-zero-base`
and must never be tagged or distributed. The first delivery rehearses
an upgrade from this fixture to the pinned version, then a second desktop
upgrade from the candidate to the following patch.
A checkout missing the exact pinned commit fails before packaging.
The first APK pair uses the same signing identity. A manual run can exercise an
unchanged version pin by incrementing the patch in its disposable checkout.
Tag runs require the actual pinned version to advance.

The desktop probe uses the old release's Tauri updater and staging code,
driven by a test host alongside the running window. It redirects the
download to a local fixture server. Ordinary checks use a disposable key.
A separate disposable clone increments the candidate's patch once more.
The Mac and both Linux builds then run the candidate's own updater and
verify the next launch, saved settings, edited toolkit and linked conversation.
This extra build never enters the download channel.

The Linux test fixture predates self-update, so its first transition
uses the external installer against the running profile. Subsequent
transitions must exercise the previous release's own updater.

The public and private development channels have separate version histories.
The public series starts below the old development builds. A 0.1.x desktop
must stay on its existing channel, with its current data. A switch to 0.0.1
is a downgrade. Never force that switch or reset an existing profile.
For public testing, use a fresh profile in a separate OS account.

Linux self-update requires a user-owned app
folder, atomic directory exchange and a running `dev.tend.daemon.service`
with automatic restart. Update detached or package-managed installs through
their installer. Refresh remains the person's choice.

On Linux, every switch, including a rollback or its reversal, atomically
exchanges two complete directories and flushes their parent. The live path
always names a runnable tree. Until that exchange succeeds, the previous
recovery copy stays intact. The new app records the exact build it replaced.
Rollback can find it in `.app.incoming` after an interrupted exchange or
in `app.previous` after publication. Only a durably retired `.app.discard`
is recursively deleted. An old installation without a recovery record
cannot select an unverified rollback copy. Quit the window and run `bun run rollback:local`
from a Tend checkout to inspect the recovery plan. With `--yes`, Tend
stops its systemd user service, restores the previous app and its matching
database, restarts the service and checks its build. If the newer daemon
never migrated the database, the database stays in place. The displaced
build and any newer database stay on disk.

## Apple distribution modes

Two runners build the previous and candidate simulator apps in parallel. The candidate
build also compiles and caches the iOS UI test runner and helper once, packaging them into
its verified artifact so neither simulator family installs `xcodegen` or compiles the UI
runner on cold branches. The iPhone and iPad tests use the same pair of archives by artifact ID and
check their SHA-256 sums before extraction. Pairing can take longer than
opening the link. After the tap, the test allows up to 75 seconds for the
original board and fails early if the manual pairing form becomes active
again. A matching authenticated stream and the original process are required.

A separate job builds an unsigned iPhoneOS archive for a physical
device in parallel. It verifies the architecture, bundle identifiers,
version and build of the main app, widget and share extension.
Only private runs outside pull requests retain the unsigned archive.
An unsigned archive cannot go to TestFlight or directly onto a phone.

For a manually tagged release without Apple distribution credentials,
set the repository variable `TEND_APPLE_DISTRIBUTION` to `unsigned` before
pushing the tag. This explicitly selects the ad hoc Mac package and omits
TestFlight. Apple has not notarized that Mac app and Gatekeeper can stop it
from opening. The release notes must say so. All three desktop archives
still require verified production updater signatures, and the Android APK
requires its normal release key. The five protected environments for
release, Android and the three signed upgrade jobs remain mandatory.

With `signed`, desktop signing and notarization gate the desktop GitHub Release, while
iOS signing and TestFlight gate mobile iOS delivery independently in
[Mobile upgrade and release](../.github/workflows/mobile-release.yml). Android signing,
emulator verification, and APK attachment to the published release run on their own
independent track, resolving the latest release with a published APK as the Android
baseline when an earlier release shipped desktop-only.
Apple Developer enrollment alone does not select this mode or populate the
protected environments. Check for any separate release freeze that still
blocks tag creation before scheduling a release.
Missing and unrecognized values fail. An Apple failure can never select the unsigned path.
Review the release configuration and user-facing download instructions
before moving to signed builds.

## Configure GitHub once

1. Set the repository variable `TEND_RELEASE_REPOSITORY` to a public
   `owner/name` under the source repository's owner with a default branch.
   The downloads include readable SDK, toolkit and role code. Keep the
   downloads repository separate when the source is private.
2. Protect main and use [tag rulesets](https://docs.github.com/en/rest/repos/rules)
   covering `refs/tags/v*` without exclusions. Allow only trusted maintainers
   to create those tags. Use a separate rule that prevents updates and
   deletion, including by people who can create tags. Keep tag permission
   out of automation used for ordinary branch work.

   For each signing, remote and delivery environment, allow exactly one
   deployment branch named `main`. Leave required reviewers unset for the
   one-step tag flow. If an environment has required reviewers, those
   reviews still apply. Enable prevention of self-review and disable admin
   bypass for those reviews. The [environment API](https://docs.github.com/en/rest/deployments/environments)
   must then report `can_admins_bypass: false`. Standalone phone beta
   requests still require independent approval.

   Keep signing secrets in the corresponding environments only. Remove
   any old repository or organization copies after verifying backups.
   The [mobile release caller](../.github/workflows/mobile-release.yml) must pass each
   [phone workflow](../.github/workflows/phone-beta.yml) secret by name
   even when the secret only exists in the job's environment. GitHub
   [resolves omitted secrets to empty strings](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows).

3. Provision a separate production updater key pair outside the development
   environment. Set the repository variable `TEND_UPDATER_PUBLIC_KEY` to the
   base64 Tauri public verification key. Only the `release` environment gets
   `PUBLIC_UPDATER_SIGNING_KEY` and `PUBLIC_UPDATER_PASSWORD`. The local
   key is refused even with a changed comment. For the first public build
   the bootstrap probe uses this new public key. Later releases must find
   the same key in the actual previous public window.

   For signed Apple delivery, in `release` set `APPLE_SIGNING_IDENTITY` to the full Developer ID
   Application identity. Store the base64 PKCS#12 identity in
   `APPLE_CERTIFICATE` and its password in `APPLE_CERTIFICATE_PASSWORD`.
   Use a separate team key for notarization. Apple assigns team keys
   [role-based access across all apps](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/).
   A Developer key can also upload builds. Give each key only to its
   own environment and keep key IDs distinct.
   Set distinct repository variables `NOTARY_API_KEY_ID` and
   `TESTFLIGHT_API_KEY_ID`. Set `NOTARY_API_ISSUER` and the PEM secret
   `NOTARY_API_PRIVATE_KEY` in `release`. When source and downloads share one repository, only the draft and
   promotion jobs have `contents: write`. They use the job token and require
   the tag to exist. A separate downloads repository requires a
   `TEND_RELEASE_TOKEN` secret with contents write access only there. Back up signing keys securely.

4. Configure [phone signing and store access](phone-betas.md) in
   `phone-android` and, for signed Apple delivery, `phone-ios`,
   `deliver-ios` and `deliver-app-store`. Google Play delivery is separate and
   off until you [set it up](phone-betas.md#google-play) with `deliver-android`
   and the repository variable `TEND_PLAY_DELIVERY`. The phone build number
   is 2,000 + major × 1,000,000 + minor × 1,000 + patch. Minor and patch
   must each be below 1,000. This reserves a positive build for the test
   fixture and leaves the first public build (2001) above the development
   rehearsals (1077 and 1078). Keep a single signing identity for each
   platform and verify that the code exceeds all prior distributed builds.
5. Add the repository secret `RELEASE_TOKEN` for [Cut a release](../.github/workflows/cut-release.yml):
   a fine-grained personal access token for this repository only, owned by
   the maintainer the tag ruleset lets create `v*` tags, with Contents,
   Pull requests and Actions read and write. Its pushes start workflows,
   which the job token's pushes do not. Without the secret the cut fails at once.
6. Restrict `upgrade-macos-arm64`, `upgrade-linux-x64` and
   `upgrade-linux-arm64` to main. These environments require no secrets, except
   the transfer key of a [Candidate](#candidate-and-stable).
   Each signed upgrade uses a new hosted runner of the target architecture.
   It checks the archive signature, checksum, prior trust root and release
   manifest before running the actual update against a disposable profile.
   Linux checks exactly one automatic restart under the runner's systemd
   user manager. The linked check runs a temporary SSH server on loopback
   and verifies the peer upgrade in a separate home. No persistent host,
   external SSH key or personal machine participates.
7. The Linux install checks run each distro in an image pinned by digest
   in `tooling/release/runtime-images.json`, pulled from GHCR with the run's
   own token, so a release never downloads from a distro registry or
   mirror. After changing `tooling/release/runtime-image.ts`, run _Runtime
   images_ on main and commit the `runtime-images.json` it uploads. CI
   fails while the pins were built from a different `runtime-image.ts`.

## Confirm the artifact handoff

The upgrade jobs export an artifact ID for each architecture. The Linux
matrix, signing runner and remote probes consume those IDs. For the first
release the Android job also supplies the unsigned fixture's ID and SHA-256
digest. Signing checks the downloaded bytes first. The signed APK, IPA and
desktop uploads each have their own ID. The checks and delivery jobs reject
missing IDs before downloading. Retain the original run when investigating
a mismatch.

Linux x64 and arm64 ship as tarballs with detached Tauri updater signatures.
The Mac archive uses the same updater key in addition to its separate Apple
signature and notarization in signed mode. This workflow does not produce
a signed Debian or RPM repository.

## Candidate and Stable

A **Candidate** is a signed release that waits for a person. **Stable** is the
same files, published. This is off unless the repository variable
`TEND_RELEASE_TRACK` is `candidate`. Unset or `direct` delivers as described
above, and any other value stops a delivery before anything is built.

The desktop and the iPhone build each wait on their own, like the rest of their
delivery:

| Waits                            | Where                                   | What it holds back                                                               |
| -------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------- |
| Desktop, in `stable`             | Upgrade and release, after the draft    | The published release and the update feed.                                       |
| iPhone build, in `candidate-ios` | Mobile upgrade and release, once signed | TestFlight. App Store delivery also waits, because it needs both to have passed. |

**Android does not wait.** Its signed APK and Play bundle are Actions artifacts
that anyone who can read the repository can download, as in a direct release,
and [Google Play](phone-betas.md#google-play) delivery runs if it is on. The job
that attaches the APK waits three hours for the desktop release. If approval
takes longer, rerun that failed job after publishing, within the seven days its
artifact is kept.

The source, the tag, the logs, the unsigned builds, the signed iPhone archive and
the approval comments stay readable too. Only an App Store or TestFlight
install can use that archive. Sealed files protect the signed desktop
downloads between jobs, and the draft is visible to people who can push to the
downloads repository.

### Turn it on

1. Create the environment `stable`, and for signed Apple delivery
   `candidate-ios`. In each, allow only the branch `main`, disable
   administrator bypass and add the reviewers as people, not teams. They hold no
   secrets. Whoever reviews `stable` needs push access to the downloads
   repository.
2. Generate 32 random bytes as 64 lowercase hex characters, for example with
   `openssl rand -hex 32`, and keep them in a password manager. Set them as the
   environment secret `TEND_CANDIDATE_KEY` in `release`, `upgrade-macos-arm64`,
   `upgrade-linux-x64` and `upgrade-linux-arm64`. A missing or different key
   fails only after signing, when the tag is already spent.
3. For signed Apple delivery, check [who TestFlight lets in](phone-betas.md#candidates).
4. With no release running, set `TEND_RELEASE_TRACK` to `candidate`. The daily
   cut then waits for a person as well.

### Review the desktop

**Cut a release** ends at the draft and links to the waiting run. Its summary has
a command for a trusted checkout with Bun, the packages installed and `gh`
signed in:

```sh
bun tooling/release/candidate.ts fetch <repository> <tag> <commit> <draft> <digest>
```

It checks that the draft still holds exactly the tested files, says where it put
them and prints the comment that approves them. It installs nothing. These
files carry Tend's real identity, so try them in a separate account or virtual
machine, never on a live profile.

Then open **Review deployments** in the run, choose `stable` and paste that
comment. The gate accepts it only from a named reviewer, for that repository,
tag, commit, draft and digest, while the published release is still the one
the upgrade was tested from. Publishing then checks the draft once more and
makes that same draft the latest release.

To approve the iPhone build, use the comment in the summary of the mobile run
and choose `candidate-ios`. Approve it within 7 days: the signed build is kept
no longer, although GitHub leaves the approval open for 30.

### Reject or recover

**Reject** ends the run for good, whatever was approved before. Nothing is
published and the tag is spent. Delete the draft, fix the problem on main and
run Cut a release with `retry`. If a build did reach TestFlight, expire it in App
Store Connect.

A mistyped comment fails the gate without ending the run: rerun the failed job
and approve again with the right line. GitHub drops a deployment nobody reviews
within 30 days. Until a waiting run ends, no other release can start.

To go back, finish or reject every waiting run, then set `TEND_RELEASE_TRACK` to
`direct` or delete it.

## Cut a release

[Cut a release](../.github/workflows/cut-release.yml) runs once a day and can
be run by hand. When main has commits since the latest published release, it

1. takes the patch after the highest `v*` tag or main's pins, whichever is later,
   so a spent tag is never reused and a version never goes backwards,
2. pins that version on `codex/public/release-X.Y.Z` from main's exact commit
   and records what its Tendies read (`released.json`), in one commit, and
   opens a pull request for it,
3. waits for CI's own pull request run to pass and rebase-merges it like any
   other pull request, wherever main has moved,
4. rehearses the desktop checks in [Upgrade and release](../.github/workflows/update.yml)
   on the commit it landed as, through `codex/public/rehearse-X.Y.Z`,
5. pushes `vX.Y.Z` on that same commit and watches the trusted desktop release,
   found by the tag it is named after. The cut neither rehearses nor watches
   [Mobile upgrade and release](../.github/workflows/mobile-release.yml), which
   starts from the same tag. Follow that run for the APK and TestFlight.

The cut never holds main: other pull requests land while it runs, and the
tag still names exactly the commit that was rehearsed.

Each step that fails stops the cut and names the failing jobs and run in the
job summary. Until the tag is pushed nothing is released and nothing is spent.
Each job has one time budget shared by all its waits, inside its timeout; when
it runs out, the summary says what was still pending.

`retry` overrides three refusals: it deletes a release branch already tried
on this main, cuts past a spent tag and re-pins over main's untagged pin.
A retry's summary lists, by name, each one that run overrode.

When the cut stops, its summary says why. Rows marked failed turn the run red:

| Summary                                                                   | What to do                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing new since vX.Y.Z                                                  | Nothing.                                                                                                                                                                                                        |
| A release is still running                                                | Nothing. The next run cuts once it ends.                                                                                                                                                                        |
| Failed: the release branch was already tried on this main                 | Read the earlier failed run. Once fixed on main, the next daily run cuts again. To retry the same main, run Cut a release by hand with `retry`, which deletes the branch first.                                 |
| Failed: CI on the pull request failed, or the merge was refused           | Nothing was merged; the pull request stays open for inspection. Fix on main, or rerun by hand with `retry`.                                                                                                     |
| Failed: the rehearsal of the landed commit failed, or the tag push failed | Nothing was tagged, and main now pins the version untagged. Run Cut a release by hand with `retry`: it pins the next patch on top of main and rehearses it. Never tag an unrehearsed commit by hand.            |
| Failed: main pins X.Y.Z without its tag                                   | As above: run by hand with `retry`.                                                                                                                                                                             |
| Failed: vX.Y.Z is above the latest published release                      | That tag is spent: its trusted run failed. Each daily run fails the same way until a person looks at the run, any draft release and any TestFlight build, then runs by hand with `retry` to cut the next patch. |
| Failed: the trusted release run failed                                    | The tag is spent. Inspect any draft or TestFlight build, then run by hand with `retry`.                                                                                                                         |
| Candidate vX.Y.Z is ready for QA and not published                        | [Review it](#review-the-desktop) in the linked run.                                                                                                                                                             |
| Failed: out of time                                                       | The summary names what was still pending. A trusted run may still publish; follow its link.                                                                                                                     |

### Tagging by hand

Use this only when the cut cannot. Choose the reviewed current tip of main
whose three [version pins](../apps/channel/src/pins.ts) agree. A maintainer
creates and pushes the matching stable source tag on that commit, which
must stay on main. For example, for a reviewed commit pinned at 0.0.2,
the commands would be

```sh
git tag -a v0.0.2 <reviewed-commit> -m 'Tend 0.0.2'
git push origin refs/tags/v0.0.2
```

Land the pins with a record of what the release's Tendies read. A Tendy with
no record of what it read when it started, because it started before Tend
kept one or its record was lost, is told what changed since this file. Run

```sh
bun run guidance released 0.0.2 > apps/daemon/src/launched-with/released.json
```

after setting the pins. A test refuses a file newer than the pinned version.
The cut does both in its release commit.

### Delivery

After the desktop checks, CD notarizes the Mac app in signed Apple mode, signs
each desktop archive, runs the fresh-runner signed desktop and linked upgrades,
stages a GitHub draft, compares the downloaded draft to the tested bytes, and
promotes the desktop release as latest (`*.tar.gz`, `*.sig`, `latest.json`,
`SHA256SUMS`) without waiting for mobile. A [Candidate](#candidate-and-stable) waits
for a person between the draft and the promotion. In parallel,
[Mobile upgrade and release](../.github/workflows/mobile-release.yml) runs Android
and iOS on separate tracks: Android signs, verifies in-place on the emulator, and
attaches `Tend-$BUILD_NUMBER.apk` and its checksum to the published release; iOS
signs, validates, and uploads the IPA to TestFlight without blocking desktop or Android.
With [Google Play delivery](phone-betas.md#google-play) on, the signed bundle also goes
to Play's internal track, then Alpha. A person promotes production.

A failure blocks subsequent steps. A late failure may leave a draft or
an already uploaded TestFlight build. Inspect those before retrying.
GitHub and Apple cannot publish atomically. Never promote a partial draft
or move a release tag. Use a higher version for a corrected build.

### App Store updates

[Publish iOS updates](../.github/workflows/app-store.yml) runs on main
after **Mobile upgrade and release** succeeds for a signed release. It also checks
every three hours so a second update can wait for Apple to finish reviewing
the first. Running the workflow manually on main checks eligibility without
changing App Store Connect. Rehearsals and manual phone betas cannot publish.

Apple can report multiple iOS versions as ready for distribution. The
workflow uses the highest ready version by mobile build number. It excludes
all ready versions from the draft check. A missing ready version, a
malformed number or a duplicate stops submission. It submits the newest signed
GitHub release newer than that baseline whose TestFlight job succeeded, passing
over a newer release that never reached TestFlight. It checks the tag and source
commit on protected main, the main-only deployment environment, and the
successful publish job in Upgrade and release and the successful TestFlight job
in Mobile upgrade and release for that tag. It requires a single
valid, unexpired iOS build matching the app, version, build number and
existing encryption declaration.

Apple [carries forward the approved listing](https://developer.apple.com/help/app-store-connect/update-your-app/create-a-new-version/).
CD adds the English (US) release notes, attaches the processed build and
submits only that version for [automatic release after approval](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/).
Add version-specific notes to [app-store-notes.json](../tooling/release/app-store-notes.json)
for user-visible changes. Google Play shows the same notes, so keep them true
on both phones and within Play's 500 characters. Other versions get a short
compatibility note with the matching desktop version.

#### The listing

Each listing field is one plain text file under `native/store`. When a file is
there, CD compares it with the draft and sends it if it differs. When it is
missing, CD sends nothing and the text the store holds stays. None of the
fields below has a file yet: the approved text is only in the consoles. To take
a field over, copy the approved text into its file first and then edit it.

| File                                               | Field              | Limit           |
| -------------------------------------------------- | ------------------ | --------------- |
| `native/store/ios/en-US/name.txt`                  | Name               | 30 characters   |
| `native/store/ios/en-US/subtitle.txt`              | Subtitle           | 30 characters   |
| `native/store/ios/en-US/description.txt`           | Description        | 4000 characters |
| `native/store/ios/en-US/keywords.txt`              | Keywords           | 100 bytes       |
| `native/store/ios/en-US/promotional-text.txt`      | Promotional text   | 170 characters  |
| `native/store/ios/en-US/support-url.txt`           | Support URL        | one https URL   |
| `native/store/ios/en-US/marketing-url.txt`         | Marketing URL      | one https URL   |
| `native/store/ios/en-US/privacy-policy-url.txt`    | Privacy policy URL | one https URL   |
| `native/store/ios/review-notes.txt`                | App Review notes   | 4000 bytes      |
| `native/store/android/en-US/title.txt`             | App name           | 30 characters   |
| `native/store/android/en-US/short-description.txt` | Short description  | 80 characters   |
| `native/store/android/en-US/full-description.txt`  | Full description   | 4000 characters |

A test holds every file to its limit and refuses a blank file or a name no
field uses. CD does not send the Android files yet. Change that listing in
Play Console.

App Review cannot use Tend without a computer to pair with, so it gets the
[recorded walk-through](https://tend.brianmeier.dev/phone/review.mp4) instead.
Whatever else `review-notes.txt` says, it needs that link. The review contact
is a person's name, phone and email. This repository is public, so the contact
stays in App Store Connect. CD neither reads nor changes it. If a version has no
App Review details to put the notes in, CD stops and leaves its draft. Fill in
App Review Information on that draft, contact included, and the next scheduled
run goes on with it.

#### Screenshots

The [screenshots](../native/store/ios/screenshots) show sample gardens, five
each for two iPhone sizes (`iphone`, `iphone-large`) and a 13-inch iPad
(`ipad`). Replace a file to change the listing. The next version sends it,
because CD finds each image in Tend's App Asset Library by its checksum and
uploads only what is missing. When the live version already shows these
images in this order, the draft keeps the ones it inherited.

During a previous version's review, signed delivery uploads the images the
next release needs. Once that draft is editable, the workflow places them,
waits up to four minutes for Apple to confirm every device group, and only then
detaches the inherited screenshots and checks the order. The live images stay
in the library. An unexpected draft image stops the update for inspection.

If Apple does not confirm a group, the error lists the states and counts it
returned, and each placement with its image and state. CD accepts only the
[states Apple documents](https://developer.apple.com/documentation/appstoreconnectapi/appassetlibraryplacementstate)
for a draft, and names any other. Decide what a new one means before adding it
to `placementStates` in [screenshots.ts](../tooling/app-store/screenshots.ts).

Check the workflow summary for the submission state. An interrupted run can
resume a matching draft. A rejection, conflicting draft, unexpected locale,
different build or unrelated review item requires attention in App Store
Connect. Resolve it there and let the scheduled check retry. A store failure
does not invalidate the published GitHub release or require another tag.
