# Releasing Tend

[CI](../.github/workflows/ci.yml) checks pull requests except components targeting `codex/public/pre-main`.
On a push to main, [the main workflow](../.github/workflows/main.yml) reuses a successful PR check
only for the same tree and base commit. Otherwise it runs CI again.
[Upgrade and release](../.github/workflows/update.yml) runs the platform upgrade
checks as part of delivery. A maintainer can also start a manual rehearsal
without signing or publishing. Only a new stable version tag starts delivery.
By default the maintainer’s push approves publication. To test the final
downloads privately before publishing, opt into [Candidate and Stable](#candidate-and-stable).
Upgrade and release never creates a source tag. [Cut a release](../.github/workflows/cut-release.yml)
pushes it with the maintainer's token on a main commit that has passed a rehearsal.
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

Check for Git 2.41 or newer on every machine where Tend manages worktrees.
Tend uses Git’s `--attr-source` option to isolate its commands from checkout
filters. An older Git refuses that option. Upgrade Git on that machine before
retrying. This leaves the filters used by a person’s own Git commands intact.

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

Two runners build the previous and candidate simulator apps in parallel.
The iPhone and iPad tests use the same pair of archives by artifact ID and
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

With `signed`, signing, notarization and TestFlight must all pass.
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
   The [release caller](../.github/workflows/update.yml) must pass each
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
   `deliver-ios` and `deliver-app-store`. The phone build number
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
   `upgrade-linux-arm64` to main. Direct delivery requires no secrets in these environments.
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
   mirror. After changing `tooling/release/runtime-image.sh`, run _Runtime
   images_ on main and commit the `runtime-images.json` it uploads. CI
   fails while the pins were built from a different `runtime-image.sh`.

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

**Candidate** is the next signed build under review. **Stable** is the public
release. These names describe what the team has verified and work for cuts
made on demand or on a schedule. Both use the same version, updater identity
and signed files. There is no new client setting or background update channel.

The normal cut still lands a version pin and spends a source tag. On a public
repository the tag, source, workflow logs, approval comments, unsigned build
inputs and simulator test artifacts can be public. Keep private QA notes
elsewhere. [Readers can download Actions artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts),
so Candidate encrypts all signed archives, signatures, APK, Play bundle and
IPA in transit between jobs. The verified distribution files go into a
[GitHub release draft visible to people with push access](https://docs.github.com/en/rest/releases/releases#list-releases)
on the downloads repository. Trust everyone with that access. A GitHub
prerelease would expose the files publicly. Keep writers out of the draft
during QA. The final byte comparison and the publication call are separate
requests. Consider [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)
to protect the files after publication.

### Enable private QA

1. Create a GitHub environment named `stable` in the source repository.
   In signed Apple mode, create a second one named `candidate-ios`.
   In each, allow only the branch `main`, disable administrator bypass and add required
   reviewers as individual users. Choose a reviewer with push access to the
   downloads repository. Enable prevention of self-review when a second person
   handles QA. Both review environments hold no secrets. The workflow checks
   the branch and reviewer rules before building. It refuses bypass when
   GitHub reports it enabled. Even when that setting is absent from the API,
   the workflow requires the [actual review for this run](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run)
   after approval. Team membership alone cannot approve a Candidate.
2. Generate one fresh 32-byte transfer key with a trusted password manager
   (64 lowercase hex characters). Save it securely and set the same
   `TEND_CANDIDATE_KEY` environment secret in `release`, `phone-android`,
   `upgrade-macos-arm64`, `upgrade-linux-x64`, `upgrade-linux-arm64` and,
   for signed Apple builds, `phone-ios` and `deliver-ios`. Keep it separate
   from signing keys and out of repository secrets, logs and reviewer machines.
   The protected jobs need GnuPG with loopback pinentry and
   `--no-symkey-cache`. Run `bash tooling/release/candidate-transfer.sh check`
   on `ubuntu-24.04`, `ubuntu-24.04-arm`, `macos-15`, `macos-26` and, for
   signed Apple builds, `xcode-27` before rollout. The custom `xcode-27` job
   also checks before building. Recheck changed images. A missing or
   mismatched key may surface only after signing or notarization, when
   the version is already spent.
3. For signed Apple builds, review [TestFlight access](phone-betas.md#testflight-access)
   with the account owner before changing any settings. Record the current
   group settings and automation. Apple gives the built-in
   [App Store Connect Users group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-testers-to-builds)
   access to eligible builds automatically. Confirm every member is
   authorized for private QA. If the audience is unknown or includes
   anyone else, **keep direct delivery in place**.

   Between releases, pause other build assignment automation, configure a
   manual internal QA group and disable automatic distribution everywhere
   it is configurable. These settings affect every upload for this app.
   Before spending a tag, have an authorized operator run the read-only
   `bun tooling/release/testflight.ts private` check in an isolated, trusted
   checkout with the existing protected delivery credentials. It uses
   `ASC_KEY_ID`, `ASC_ISSUER`, `ASC_KEY_PATH`, `VERSION` and `BUILD_NUMBER`.
   Use the pinned app version and its build number. Keep credentials in
   the protected environment. This command only reads the app and group
   configuration. It cannot verify the tester roster.

   Require a complete [beta group list](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-betagroups)
   with at least one internal group. Each group must report a boolean
   `isInternalGroup` and explicitly report `hasAccessToAllBuilds` as
   `false`. Stop if a group has automatic access, a flag is missing or
   null (including on external groups), results span more than one page
   or the check is unavailable. If this account cannot meet the conditions, restore the
   recorded settings and leave `TEND_RELEASE_TRACK` unset or `direct`.
   Never infer private access from an empty group or a missing flag.

4. Before the next cut, set the repository variable `TEND_RELEASE_TRACK` to
   `candidate`. Both daily and manual cuts now pause for QA. The default
   (unset or `direct`) keeps the existing flow. Other values stop delivery.
   Keep the mode and key fixed through the entire run, including retries.
   Manual rehearsals and standalone phone betas are separate workflows.

### Review and promote

1. Run **Cut a release** as usual. After the signed desktop and Android
   upgrade checks and draft comparison, the cut signs off with a link to
   **Upgrade and release**. Follow that run for both review and the final
   result. The previous public feed stays live. Authorize any signed iOS
   upload before the IPA artifact expires seven days after signing.
2. From a trusted checkout of the reviewed source with Bun and authenticated
   GitHub CLI, run `bun install --frozen-lockfile --ignore-scripts`. Copy the
   complete command from **Candidate ready for QA** in the run summary.
   It has this form.

   ```sh
   bun tooling/release/candidate.ts fetch OWNER/REPO TAG SOURCE_SHA DRAFT_ID DIGEST IPA_ID_OR_none
   ```

   The command checks the private draft ID, every file name and byte against
   the tested set, and the manifest version and commit. It prints a fresh
   temporary folder and the exact approval comments. Each identifies the
   repository, tag, source commit, draft ID, file digest and IPA artifact ID
   (or `none`). The command never installs an app or changes the updater feed.
   Keep the folder private and remove it after testing.

3. Use disposable OS accounts or VMs and test data. These builds share the
   real production identity. Never start them against a live Tend profile.
   Extract the matching desktop archive, open Tend, check settings and
   conversations, start and reconnect a Tendy, exercise built-in and edited
   toolkits, link an isolated peer, then restart. On a spare Android device
   upgrade the previous APK and verify pairing survives. Check the fresh-runner
   Mac and both Linux upgrade reports and iPhone and iPad simulator results.
   Record the tested version, commit, digest, scenarios and findings.

   For signed Mac builds, test first launch on a fresh Mac VM as well. Use
   a browser to download the same archive from the authenticated draft.
   Compare it to the verified file with `cmp` before expanding it in Finder.
   Confirm `xattr -p com.apple.quarantine Tend.app` shows a quarantine
   attribute and run `syspolicy_check distribution Tend.app` on macOS 14 or
   newer. Open it in Finder. Treat a missing quarantine attribute as an
   incomplete test. Never clear the attribute to work around a failure.

4. In signed Apple mode, recheck the tester list, including App Store
   Connect Users. Confirm all other assignment automation remains paused.
   In **Review deployments**, choose `candidate-ios` and paste
   the verified `Allow private TestFlight for` line. This authorizes only
   TestFlight transfer. Immediately before upload the workflow repeats
   the group checks using the delivery key. Keep the settings fixed through
   QA. Apple account holders can still grant access independently.
5. Wait for **testflight** to pass. In App Store Connect, manually assign
   that exact version and build to the reviewed internal group only. Install
   it via TestFlight on a spare iPhone and iPad with a prior paired version.
   Confirm pairing, conversations, background reconnect, notifications and
   widget behavior. Record the device results before approval. The Apple
   distribution IPA is separate from the download draft. Unsigned Apple
   mode skips steps 4 and 5.
6. Once QA passes, choose **Review deployments**, select `stable`
   and paste the exact `Promote` line. Both gates check the actual reviewer,
   protections and unchanged baseline. Before publishing, the workflow
   rechecks the baseline, draft identity, metadata, inventory and downloaded
   bytes, then promotes the original draft as latest without rebuilding.
   Confirm **publish** passed and check the public manifest and app update.
7. After a signed Stable release, [manually assign that build](phone-betas.md#testflight-access)
   to approved regular TestFlight groups. Publication leaves group access
   unchanged. Keep automatic distribution disabled for the next Candidate.

Mac notarization still contacts Apple during a signed build. App Store
submission uses the existing published-release checks. The Play bundle
stays encrypted in Actions and Play delivery remains manual. See
[Phone betas](phone-betas.md).

### Reject or recover

For a mistyped approval comment or a temporary API failure in a review
job, rerun failed jobs in the same run with unchanged inputs and approve
again with the correct verified line. The workflow requires a matching
approval for this gate and these bytes. Any rejection in the run blocks
promotion, regardless of the order GitHub returns reviews.

If **testflight** timed out after upload, inspect the app, platform,
marketing version and build number in App Store Connect. Even if processing
later succeeds, the workflow refuses to upload an existing build again.
Do not rerun the upload or promote the draft manually. Treat the tag as
spent. Stop testing and expire any uploaded build, including a build that
appears later, then follow the higher-patch recovery below.

Choose **Reject** on the pending deployment if QA fails. The public updater
stays on the previous Stable release. Inspect the unpublished draft and
any TestFlight uploads. If an iOS build was uploaded, stop testing it and
expire it in App Store Connect. Remove the test installs and keep the source
tag. Never publish a rejected draft or recycle its version. Fix the issue
on main and run **Cut a release** with `retry` for a higher patch. Use this
recovery for an expired artifact or changed draft. After publication, revert
or correct the problem on main and ship a higher patch through the gates.
Changing a tag cannot roll back installed clients.

### Return to direct delivery

1. Between cuts, finish or reject every pending Candidate and wait for
   the runs to end. Keep rejected runs closed. Check for uploads still
   processing and confirm that every rejected or abandoned Candidate
   uploaded to TestFlight has expired before restoring automatic access.
2. Set `TEND_RELEASE_TRACK` to `direct` or remove the variable. This changes
   future GitHub cuts only.
3. For signed Apple builds, review the current TestFlight group roster and
   eligible builds with the account owner. Restore the recorded settings,
   re-enabling automatic distribution only for previously automatic groups
   whose access is still approved. Resume any previously authorized build
   assignment automation. Leave manual groups manual. Verify the intended
   audience of the next direct release in App Store Connect.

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
4. rehearses [Upgrade and release](../.github/workflows/update.yml) on the
   commit it landed as, through `codex/public/rehearse-X.Y.Z`, rerunning only
   the iPhone and iPad in-place upgrades, at most twice,
5. pushes `vX.Y.Z` on that same commit and watches the trusted release, found
   by the tag it is named after, again rerunning only the flaky phone upgrades
   at most twice.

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

After the checks, CD notarizes the Mac app in signed Apple mode.
Both modes sign each desktop archive
and the APK. The signed remote and Android checks must succeed before a
GitHub draft is created. The workflow compares the downloaded draft to
the tested bytes. Candidate mode waits here for review. Signed Apple
delivery then validates and uploads the IPA and waits for TestFlight
processing. In signed Candidate mode, physical-device QA and Stable approval
follow processing. Both paths check the baseline and
draft bytes again and publish the
draft as latest. The release contains three desktop archives with detached
signatures, `latest.json`, `SHA256SUMS`, the APK and its checksum.

A failure blocks subsequent steps. A late failure may leave a draft or
an already uploaded TestFlight build. Inspect those before retrying.
GitHub and Apple cannot publish atomically. Never promote a partial draft
or move a release tag. Use a higher version for a corrected build.

### App Store updates

[Publish iOS updates](../.github/workflows/app-store.yml) runs on main
after **Upgrade and release** succeeds for a signed release. It also checks
every three hours so a second update can wait for Apple to finish reviewing
the first. Running the workflow manually on main checks eligibility without
changing App Store Connect. Rehearsals and manual phone betas cannot publish.

The workflow starts with the oldest signed GitHub release newer than the
live iOS version. It checks the tag and source commit on protected main,
the main-only deployment environment, and the successful TestFlight and
publish jobs for that tag. It requires a single valid, unexpired iOS build
matching the app, version, build number and existing encryption declaration.

Apple [carries forward the approved listing](https://developer.apple.com/help/app-store-connect/update-your-app/create-a-new-version/).
CD adds the English (US) release notes, attaches the processed build and
submits only that version for [automatic release after approval](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/).
Add version-specific notes to [app-store-notes.json](../tooling/release/app-store-notes.json)
for user-visible changes. Other versions get a short compatibility note with
the matching desktop version.

For 0.0.19, the [screenshots](../tooling/app-store/0.0.19) show sample gardens on two iPhone sizes and a 13-inch iPad.
During a previous version’s review, signed delivery can upload these images to Tend’s App Asset Library.
The next editable 0.0.19 draft uses the processed images. The workflow checks every device group
before detaching the inherited screenshots, then checks the order before submission.
The live images stay in the library. An unexpected draft image stops the update for inspection.

Check the workflow summary for the submission state. An interrupted run can
resume a matching draft. A rejection, conflicting draft, unexpected locale,
different build or unrelated review item requires attention in App Store
Connect. Resolve it there and let the scheduled check retry. A store failure
does not invalidate the published GitHub release or require another tag.
