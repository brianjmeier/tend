# Releasing Tend

[CI](../.github/workflows/ci.yml) checks pull requests and pushes to main.
[Upgrade and release](../.github/workflows/update.yml) runs the platform upgrade
checks as part of delivery. A maintainer can also start a manual rehearsal
without signing or publishing. Only a new stable version tag starts delivery. The maintainer’s push is the approval.
No separate GitHub App or second approver is needed for a tagged release.
Upgrade and release never creates a source tag. [Cut a release](../.github/workflows/cut-release.yml)
pushes it with the maintainer's token once the same tree has passed a rehearsal.
Local installs use `local/vX.Y.Z` tags and a separate loopback feed.

The [tag request](../.github/workflows/request-release.yml) has no token
permissions, checkout, signing environment or artifacts. Its successful
completion starts the [default branch workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run).
That workflow verifies the request came from this repository, the workflow
path, the event and the tag. The tag must resolve to the commit being
checked out, which must be main's tip when the request completes. A request
for an older or unrelated commit fails, and spends its tag. The trusted run
checks that main's tip is still that commit twice: when it plans, and again
when it signs the phones (`Verify source and sign eligible phones / protections`).
After that it requires only that the commit stays on main. Every build and artifact transfer takes place in the trusted run.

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

| Target | Upgrade check |
| --- | --- |
| Apple silicon Mac, Linux x64 and arm64 | Launch the current desktop window and daemon in a temporary home. Observe the page opening its authenticated stream, load an edited toolkit and write a value through the daemon, download and verify the update, prepare the SDK and data, take the idle hold and install. A supervisor starts the replacement after the old daemon exits. The new window must connect to the exact build and the daemon must return the original value. The toolkit must load with its edited name and both original source files byte for byte. |
| Ubuntu 22.04, 24.04 and 26.04, Debian 12 and 13, Fedora 43, Nix and Arch Linux | Repeat the desktop test on both Linux architectures (x64 only for the official Arch image) under Xvfb and D-Bus. The [Nix filesystem](../tooling/release/nix-runtime.nix) starts from scratch with the locked nixpkgs loader, nix-ld and WebKit. These test user-installed folders with each runtime, without booting the distro or changing a system package. |
| Linked Mac and Linux | Start the old Home and link an isolated account through a temporary loopback SSH server. Start a Tendy there. Upgrade Home, check that Tend replaced the peer daemon and archive and retired the old process, then read the old conversation and get a new reply. |
| Android | On a fresh API 35 emulator, install and launch the old APK, verify the pairing page, update in place and launch again. Check both APKs, signer, installed bytes, version codes, first installation time, app user and saved data. |
| iPhone and iPad | Build simulator apps from the two revisions. Each family runs on its own machine. Pair the original app with a temporary Home and open its board. Upgrade in place, authenticate the saved device without a new pairing code and render the replacement board twice. Check bundle identity, exact build number, version and data container. Both jobs must pass. Only signed Apple delivery uploads to TestFlight. |
| Release only | Repeat the desktop and linked checks on fresh GitHub-hosted runners, using temporary loopback SSH for linked machines, with the final signed downloads, the real manifest and the old trusted key. Update the Android emulator with the signed APK that will ship. The full source CI suite must pass too. |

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
4. Configure [phone signing and TestFlight](phone-betas.md) in
   `phone-android` and, for signed Apple delivery, `phone-ios` and
   `deliver-ios`. The phone build number
   is 2,000 + major × 1,000,000 + minor × 1,000 + patch. Minor and patch
   must each be below 1,000. This reserves a positive build for the test
   fixture and leaves the first public build (2001) above the development
   rehearsals (1077 and 1078). Keep a single signing identity for each
   platform and verify that the code exceeds all prior distributed builds.
5. Add the repository secret `RELEASE_TOKEN` for [Cut a release](../.github/workflows/cut-release.yml):
   a fine-grained personal access token for this repository only, owned by
   the maintainer the tag ruleset lets create `v*` tags, with Contents,
   Pull requests, Actions and Administration read and write. Its pushes
   start workflows, which the job token's pushes do not. Administration lets
   the cut turn the lock ruleset on and off; without it each ruleset call
   returns 403 and the cut says so. Without the secret the cut fails at once.

   Create the ruleset the cut holds main with, once. It blocks every update
   to main, has no bypass and starts off:

   ```sh
   gh api -X POST 'repos/{owner}/{repo}/rulesets' --input - <<'EOF'
   {"name":"Release cut holds main","target":"branch","enforcement":"disabled","bypass_actors":[],"conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},"rules":[{"type":"update"}]}
   EOF
   ```

   Without it the cut fails before reading main and names this step.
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
   mirror. After changing `tooling/release/runtime-image.sh`, run *Runtime
   images* on main and commit the `runtime-images.json` it uploads. CI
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

## Cut a release

[Cut a release](../.github/workflows/cut-release.yml) runs once a day and can
be run by hand. When main has commits since the latest published release, it

1. takes the patch after the highest `v*` tag or main's pins, whichever is later,
   so a spent tag is never reused and a version never goes backwards,
2. pins that version on `codex/public/release-X.Y.Z` from main's exact commit
   and records what its Tendies read (`released.json`), in one commit,
3. rehearses [Upgrade and release](../.github/workflows/update.yml) on that branch,
   rerunning only the iPhone and iPad in-place upgrades, at most twice,
4. opens a pull request, waits for CI's own pull request run to pass and
   rebase-merges the tested commit, provided main has not moved,
5. checks the merge commit holds the tested tree and is still main's tip, pushes `vX.Y.Z` on it and watches the trusted
   release, again rerunning only the flaky phone upgrades at most twice.

Each step that fails stops the cut and names the failing jobs and run in the
job summary. Until the tag is pushed nothing is released and nothing is spent.
Each job has one time budget shared by all its waits, inside its timeout; when
it runs out, the summary says what was still pending.

`retry` overrides three refusals: it deletes a release branch already tried
on this main, cuts past a spent tag and re-pins over main's untagged pin.
A retry's summary lists, by name, each one that run overrode.

When the cut stops, its summary says why. Rows marked failed turn the run red:

| Summary | What to do |
| --- | --- |
| Nothing new since vX.Y.Z | Nothing. |
| A release is still running | Nothing. The next run cuts once it ends. |
| Failed: the release branch was already tried on this main | Read the earlier failed run. Once fixed on main, the next daily run cuts again. To retry the same main, run Cut a release by hand with `retry`, which deletes the branch first. |
| Failed: the rehearsal or CI on the pull request failed | The branch and any pull request stay for inspection. Fix on main, or rerun by hand with `retry`. |
| Main moved during the cut, or while merging | Nothing. The next run cuts again from the new main and replaces the old branch. |
| Failed: the merge does not hold the tested tree, main moved on past it before the tag, or the tag push failed | Nothing was tagged, and main now pins the version untagged. Run Cut a release by hand with `retry`: it pins the next patch on top of main and rehearses it. Never tag the untested tree by hand. |
| Failed: main pins X.Y.Z without its tag | As above: run by hand with `retry`. |
| Failed: vX.Y.Z is above the latest published release | That tag is spent: its trusted run failed. Each daily run fails the same way until a person looks at the run, any draft release and any TestFlight build, then runs by hand with `retry` to cut the next patch. |
| Failed: the ruleset Release cut holds main already holds main | Check that no cut is running, then clear it with the command in the summary and run again. |
| Failed: the trusted release run failed | The tag is spent. Inspect any draft or TestFlight build, then run by hand with `retry`. |
| Failed: out of time | The summary names what was still pending. A trusted run may still publish; follow its link. |

### Main is locked while a cut runs

A release needs main to stay still from the bump until the trusted run's
last check of main's tip. Every session lands as the same owner, so a bypass
would not hold them back. Instead the cut turns on the ruleset
`Release cut holds main`, which blocks every update to main with no bypass:

- The bump turns it on before it reads main, and off again if there is
  nothing to cut or it stops.
- It stays on through the rehearsal and CI. The cut turns it off only for
  its own merge call, then on again at once, before checking the merge
  holds the tested tree at main's tip and pushing the tag. Anything that
  lands in that window still stops the tag.
- The watch turns it off once the trusted run's
  `Verify source and sign eligible phones / protections` job has passed,
  and keeps watching.
- Every stop, failure or timeout turns it off, trying three times. A last
  job, *Let main move again*, turns it off however the run ended, even when
  a job was killed, but only when this run turned it on: a hold a person
  set is left alone.

While it is on, another session's `gh pr merge` or push to main is refused
with a repository rule violation.
Nothing is wrong: wait for the cut and land again. The running cut is listed
under Actions, Cut a release.

If the bump finds the lock already on, no other cut can be running (runs
queue one at a time), so a cut that died left it on, or a person holds main
on purpose. The cut fails without touching it, and *Let main move again* is
skipped. Once no cut is running and main may move, clear it with the
command the summary prints:

```sh
gh api -X PUT 'repos/{owner}/{repo}/rulesets/<id>' -f enforcement=disabled
```

The ruleset's id is in `gh api 'repos/{owner}/{repo}/rulesets'`.

### Tagging by hand

Use this only when the cut cannot. Choose the reviewed current tip of main
whose three [version pins](../apps/channel/src/pins.ts) agree. A maintainer
creates and pushes the matching stable source tag while that commit is
still main's tip. For example, for a reviewed commit pinned at 0.0.2,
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
the tested bytes. Signed Apple delivery then validates and uploads the IPA
and waits for TestFlight processing. Both paths check the baseline and
draft bytes again and publish the
draft as latest. The release contains three desktop archives with detached
signatures, `latest.json`, `SHA256SUMS`, the APK and its checksum.

A failure blocks subsequent steps. A late failure may leave a draft or
an already uploaded TestFlight build. Inspect those before retrying.
GitHub and Apple cannot publish atomically. Never promote a partial draft
or move a release tag. Use a higher version for a corrected build.
