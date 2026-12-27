# Releasing Tend

[CI](../.github/workflows/ci.yml) checks pull requests except components targeting an `<author>/pre-main` batch.
On a push to main, [the main workflow](../.github/workflows/main.yml) reuses a successful PR check
only for the same tree and base commit. Otherwise it runs CI again.
[The maintainer's Mac](local-cd.md#before-landing-one-command) may stand in for the macOS checks.
GitHub still builds and signs every release, and tests the signed files.

Every landing that changes what people install becomes a **candidate** by itself.
A candidate is for the maintainer and testers. It reaches everyone only when the
maintainer [releases it](#release-a-candidate-to-everyone).
For local rehearsals on Apple Silicon, see [Local CD Rehearsals](local-cd.md).
Local installs use `local/vX.Y.Z` tags and a separate loopback feed.

Each desktop runner builds `tend-daemon` with `bun compile` on its own
architecture. The daemon and the local relay share the executable and run
as separate processes. The daemon uses its compiled roles and toolkits
when the shipped source matches its build. Edits to that folder switch it
to the live loader, within about ten seconds, until the original files
return. Personal roles and toolkits always use the live loader.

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

A linked machine downloads its archive itself, with `curl`, from the release
or candidate page in the signed manifest. It checks the size and SHA-256 the
manifest lists before it unpacks anything, and it is given no sign-in. This
is also how a machine on the desktop's own platform gets it, when the pair
packed there has the release's digest.

The desktop sends the archive over SSH when the machine has no `curl`, cannot
reach the page, downloads less than 256 KiB a second for 20 seconds or gets
other bytes than the manifest lists. The upload goes on from what a slow
download brought. A build with no page, such as a local or development build,
always goes this way.

For that upload a helper on the desktop streams the release archive into a
private temporary file. It verifies size and SHA-256 before renaming the file
into the cache. Concurrent links share preparation. Each SSH process reads
the verified file from disk, and the peer checks the digest again. A transfer
ends only when nothing more has arrived for a minute, and Tend then goes on
from what is there by itself. Once a machine is linked, the archives that earlier
versions downloaded are removed.
The [cross-platform benchmark](backend-cross.md) exercises that path.

The companion supplies the Bun CLI for SDK checks and toolkit tests.
Linked machines need no system Bun installation. Earlier releases that
sent only the portable executable retain their original upgrade checks.

[Backend benchmarks](backend-benchmark.md) compare the three daemon builds,
including a run with 100 simultaneous agents.

One run builds, tests and signs the commit that started it, so later landings
cannot change what it makes. A tag starts nothing.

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

## Upgrading from 0.0.19 or older to Leasehold

An update from 0.0.19 or older goes straight to [Leasehold](leases.md), so
these steps hold for every such machine. Check the desktop and each linked
machine.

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
Tend looks for a newer build on this computer's channel when it opens,
every ten minutes and after the computer wakes. When it finds one, it
downloads and verifies it, unpacks it beside the running app and dry runs
its upgrade steps, all by itself. Nothing the Tendies do is interrupted,
and a linked machine keeps its build until this computer refreshes.

A dot appears once the update is ready. **Refresh** waits for active work
to finish, switches versions and reopens Tend; only a person presses it.
Cancel stops a download or a pending wait. Switching immediately requires
confirmation because it can interrupt work.

A download or preparation that fails says why once on the Updates row and
keeps the running build, and a ready update stays ready. Tend tries it again
ever more rarely, from the next check up to every twelve hours, and checks
for free space before it downloads. A dry run that refused is not run again
by itself: **Retry** runs it again and, when the dry run found code that
needs the new SDK, hands the folder to the porting agent. An automatic check
never starts one, and a canceled download waits for the person too. The app that is
currently running controls the upgrade experience, so older versions
retain their previous controls until they upgrade.

## What the checks prove

| Target                                                                         | Upgrade check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple silicon Mac, Linux x64 and arm64                                         | Launch the current desktop window and daemon in a temporary home. Observe the page opening its authenticated stream, load an edited toolkit and write a value through the daemon, download and verify the update, prepare the SDK and data, take the idle hold and install. A supervisor starts the replacement after the old daemon exits. The new window must connect to the exact build and the daemon must return the original value. The toolkit must load with its edited name and both original source files byte for byte. |
| Ubuntu 22.04, 24.04 and 26.04, Debian 12 and 13, Fedora 43, Nix and Arch Linux | Repeat the desktop test on both Linux architectures (x64 only for the official Arch image) under Xvfb and D-Bus. The [Nix filesystem](../tooling/release/nix-runtime.nix) starts from scratch with the locked nixpkgs loader, nix-ld and WebKit. These test user-installed folders with each runtime, without booting the distro or changing a system package.                                                                                                                                                                     |
| Linked Mac and Linux                                                           | Start the old Home and link an isolated account through a temporary loopback SSH server. Start a Tendy there. Upgrade Home, check that Tend replaced the peer daemon and archive and retired the old process, then read the old conversation and get a new reply.                                                                                                                                                                                                                                                                  |
| Android                                                                        | On a fresh API 35 emulator, install and launch the old APK, verify the pairing page, update in place and launch again. Check both APKs, signer, installed bytes, version codes, first installation time, app user and saved data.                                                                                                                                                                                                                                                                                                  |
| iPhone and iPad                                                                | Build simulator apps from the two revisions. Each family runs on its own machine. Pair the original app with a temporary Home and open its board. Upgrade in place, authenticate the saved device without a new pairing code and render the replacement board twice. Check bundle identity, exact build number, version and data container. Both jobs must pass, here or on the maintainer's Mac. Only signed Apple delivery uploads to TestFlight.                                                                                |
| Release only                                                                   | Repeat the desktop and linked checks on fresh GitHub-hosted runners, using temporary loopback SSH for linked machines, with the final signed downloads, the real manifest and the old trusted key. Update the Android emulator with the signed APK that will ship. The full source CI suite must pass too.                                                                                                                                                                                                                         |

The baseline is the latest stable release in the public downloads repository.
The manifest must name the same version and source commit as its source tag.
The desktop binaries and signed APK come from that release. Before there is
a public release, the checks use a [pinned source snapshot](../tooling/release/bootstrap.commit)
at 0.0.0. This fixture is the reviewed 0.1.77 source with only its three
version pins changed. It lives on the separate branch `ci/upgrade-base`
and must never be tagged or distributed. The first delivery rehearses
an upgrade from this fixture to the pinned version, then a second desktop
upgrade from the candidate to a later one of the same number.
A checkout missing the exact pinned commit fails before packaging.
The first APK pair uses the same signing identity. A manual run can exercise an
unchanged version pin by incrementing the patch in its disposable checkout.
A candidate requires a pinned version above the released one.

The desktop probe uses the old release's Tauri updater and staging code,
driven by a test host alongside the running window. It redirects the
download to a local fixture server. Ordinary checks use a disposable key.
A separate disposable clone makes one more candidate.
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

A build up to 0.0.25 deletes a database that Leasehold stopped, with its data, a day
after it was last used. Later ones keep it until its Tendy ends. Before it goes back
to such a build, the command says how many databases are stopped.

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

To cut candidates without Apple distribution credentials,
set the repository variable `TEND_APPLE_DISTRIBUTION` to `unsigned`. This explicitly selects the ad hoc Mac package and omits
TestFlight. Apple has not notarized that Mac app and Gatekeeper can stop it
from opening. The release notes must say so. All three desktop archives
still require verified production updater signatures, and the Android APK
requires its normal release key. The five protected environments for
release, Android and the three signed upgrade jobs remain mandatory.

With `signed`, a candidate is offered only when notarization, the upload to TestFlight
and the signed Android upgrade all passed. It goes to everyone only after Apple has
processed its iPhone build.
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
   automatic cut. If an environment has required reviewers, those
   reviews still apply. Enable prevention of self-review and disable admin
   bypass for those reviews. The [environment API](https://docs.github.com/en/rest/deployments/environments)
   must then report `can_admins_bypass: false`. Standalone phone beta
   requests still require independent approval.

   Keep signing secrets in the corresponding environments only. Remove
   any old repository or organization copies after verifying backups.
   The [phone candidate workflow](../.github/workflows/mobile-release.yml) must pass each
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
   `NOTARY_API_PRIVATE_KEY` in `release`. When source and downloads share one repository, candidates and
   releases are made with `RELEASE_TOKEN`, and no job's own token can write. A separate downloads repository requires a
   `TEND_RELEASE_TOKEN` secret with contents write access only there. Back up signing keys securely.

4. Configure [phone signing and store access](phone-betas.md) in
   `phone-android` and, for signed Apple delivery, `phone-ios`,
   `deliver-ios` and `deliver-app-store`. Google Play delivery is separate and
   off until you [set it up](phone-betas.md#google-play) with `deliver-android`
   and the repository variable `TEND_PLAY_DELIVERY`. The phone build number
   is 10,000 plus main's number of commits. Keep a single signing identity for each
   platform and verify that the code exceeds all prior distributed builds.
5. Add the repository secret `RELEASE_TOKEN` for [Release to everyone](../.github/workflows/release.yml):
   a fine-grained personal access token for this repository only, owned by
   the maintainer the tag ruleset lets create `v*` tags, with Contents,
   Pull requests, Actions and Workflows read and write. Do not give it Commit
   statuses: a status posted by the owner counts as [the maintainer's Mac](local-cd.md#before-landing-one-command)
   saying the checks passed. GitHub needs
   [Workflows](https://docs.github.com/en/rest/releases/releases#create-a-release)
   when main's workflow files changed after the commit being released, and its own
   job token can never have it. [Cut a candidate](../.github/workflows/cut-release.yml)
   uses this secret too.
6. Restrict `upgrade-macos-arm64`, `upgrade-linux-x64` and
   `upgrade-linux-arm64` to main. These environments require no secrets.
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

## Candidates and releases

| You want to                   | Do this                                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| Cut a candidate               | Nothing: a landing on main does it. To start one yourself, run **Cut a candidate**.                  |
| Try it                        | Choose **Candidates too** in **Settings**, **Updates**.                                              |
| Release it to everyone        | Run **Release to everyone** with its 8 characters.                                                   |
| Go on after a stopped cut     | Rerun the failed jobs within 3 days. If its page is not out yet, a new cut works too.                |
| Go on after a stopped release | Run **Release to everyone** again with the same 8 characters. What is done already is left as it is. |

### How a candidate is cut

[Cut a candidate](../.github/workflows/cut-release.yml) starts on every push to
main, or by hand. It

1. looks for something new. It stops if nothing a person installs changed since
   the last candidate or release, judged by [what the build takes in](../tooling/release/installed.ts),
2. waits for main's own check of the same commit, and runs CI only if that did not
   pass,
3. tests the upgrade from the latest release, from the oldest candidate still
   offered since that release, and from this candidate to a later one, then
   signs and notarizes the desktop, and does the same for the phones.
   The iPhone and iPad upgrades are skipped if [the maintainer's Mac](local-cd.md#before-landing-one-command)
   already passed them for the same files,
4. uploads the iPhone build to TestFlight once both sides passed. It does not wait for
   Apple to process it, which can take half an hour,
5. publishes one GitHub prerelease with exactly the files that were tested.

One cut runs at a time. Landings during a cut become one more cut of the newest
main.

If a cut stops before its page is out, nothing is offered and no number is used. If
it stops after, rerun the failed jobs within 3 days: another cut leaves that page as
it is, and the candidate cannot be released until its own run has finished. An iPhone build that
already reached TestFlight is used again for the same commit. If the page was
published before the stop, rerunning only checks that it holds the tested files.

Main carries the number of the next release, such as 0.0.26. A candidate is
called by the first 8 characters of its commit, such as `ab12cd34`. Its build is
`0.0.26+872.ab12cd34.<source digest>`, where 872 counts main's commits. That count
decides which of two builds is newer. Phones use 10,000 plus the same count as
their build number.

### Get candidates

In **Settings**, under **Updates**, choose **Candidates too**. This applies to that
computer. Released versions are the default, also when the choice cannot be read.
Tend then offers the newest of both, and never an older build. Someone who switches
back keeps the candidate until a newer version is released.

Tend 0.0.25 and older have no such choice. Install the first candidate by hand from
its page under [Releases](https://github.com/brianjmeier/tend/releases).

A phone needs its computer's candidate, from TestFlight or the APK on the
candidate's page. An iPhone can get its build later than the computer, once Apple has
processed it. Until then the two may not connect. An Android phone on 0.0.25 or older cannot open that page itself:
open it by hand. **See what’s new** on the update card opens the page, which lists
what landed since the last release.

### Release a candidate to everyone

1. Copy the candidate's 8 characters from **Settings**, **Updates**, or its page.
2. Open [Release to everyone](../.github/workflows/release.yml), choose **Run
   workflow** and paste them. This works on a phone too.

The run first says which candidate goes out, the number it becomes, when it was
built and what landed since the last release. It stops, and changes nothing, if the
id is wrong or old, if its checks did not finish, or if its files are not the ones
that were tested. It can check this for 90 days after the cut. It then waits up to
30 minutes for Apple to finish the iPhone build. If Apple is only slow, run it again
later. If Apple refused the build or never showed it, that candidate cannot be
released: land what it needs and release the next one.

It then publishes the same files as `v0.0.26` and makes that the latest release.
Nothing is built or signed again. Nix, the App Store check and, when on, Google Play
follow. Last, it moves main to the next number. Until that lands, no candidate is cut.

Keep a candidate's page while anyone runs that candidate: Tend downloads files for
linked machines from it. Once released, the release holds the same files, and Tend
uses those if the candidate's page is gone.

If a run stops halfway, run it again with the same id. It goes on from where it
stopped: a version that is out is not published twice, Google Play gets the bundle
if it has not, and main moves to the next number unless it already has.

An older candidate can be released too. What landed after it is then cut again
under the next number.

The run checks that the repository owner started it. That does not tell the
maintainer from an agent that uses the maintainer's GitHub login.

### The first real run

Tests cannot prove GitHub's and Apple's side. Do this once, in this order:

1. Run [the desktop checks](../.github/workflows/update.yml) and
   [the phone checks](../.github/workflows/mobile-release.yml) by hand on the
   branch. They sign and publish nothing.
2. Merge, then enable **Cut a candidate** and run it once by hand.
3. Check that the [latest release](https://github.com/brianjmeier/tend/releases/latest)
   is still 0.0.25.
4. Run **Release to everyone** with `00000000`. It must fail and change nothing.

### App Store updates

[Publish iOS updates](../.github/workflows/app-store.yml) runs on main
after **Release to everyone** succeeds. It also checks
every three hours so a second update can wait for Apple to finish reviewing
the first. Running the workflow manually on main checks eligibility without
changing App Store Connect. Candidates and manual phone betas cannot publish.

Apple can report multiple iOS versions as ready for distribution. The
workflow uses the highest ready version by mobile build number. It excludes
all ready versions from the draft check. A missing ready version, a
malformed number or a duplicate stops submission. It submits the newest
released version newer than that baseline whose candidate was completed, with the
build number its APK carries. It requires a single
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
