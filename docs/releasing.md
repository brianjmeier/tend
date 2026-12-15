# Releasing Tend

[Upgrade and release](../.github/workflows/update.yml) runs the upgrade checks
on pull requests, pushes to main and manual branch runs. Only pushing a new
stable version tag starts delivery. The maintainer’s push is the approval.
No separate GitHub App or second approver is needed for a tagged release.
The workflow never creates a source tag. Local installs use `local/vX.Y.Z` tags and a separate loopback feed.

The [tag request](../.github/workflows/request-release.yml) has no token
permissions, checkout, signing environment or artifacts. Its successful
completion starts the [default branch workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run).
That workflow verifies the request came from this repository, the workflow
path, the event and the tag. The tag must resolve to the exact protected
main commit being checked out. A request for an older or unrelated commit
fails. Every build and artifact transfer takes place in the trusted run.

## What the checks prove

| Target | Upgrade check |
| --- | --- |
| Apple silicon Mac, Linux x64 and arm64 | Launch the current desktop window and daemon in a temporary home. Observe the page opening its authenticated stream, load an edited toolkit and write a value through the daemon, download and verify the update, prepare the SDK and data, take the idle hold and install. A supervisor starts the replacement after the old daemon exits. The new window must connect to the exact build and the daemon must return the original value. The toolkit must load with its edited name and both original source files byte for byte. |
| Ubuntu 22.04, 24.04 and 26.04, Debian 12 and 13, Fedora 43, Nix and Arch Linux | Repeat the desktop test on both Linux architectures (x64 only for the official Arch image) under Xvfb and D-Bus. The [Nix filesystem](../tooling/release/nix-runtime.nix) starts from scratch with the locked nixpkgs loader, nix-ld and WebKit. These test user-installed folders with each runtime, without booting the distro or changing a system package. |
| Linked Mac and Linux | Start the old Home and link an isolated account through a temporary loopback SSH server. Start a Tendy there. Upgrade Home, check that Tend replaced the peer daemon and archive and retired the old process, then read the old conversation and get a new reply. |
| Android | On a fresh API 35 emulator, install and launch the old APK, verify the pairing page, update in place and launch again. Check both APKs, signer, installed bytes, version codes, first installation time, app user and saved data. |
| iPhone and iPad | Build simulator apps from the two revisions. Each family runs on its own machine. Pair the original app with a temporary Home and open its board. Upgrade in place, authenticate the saved device without a new pairing code and render the replacement board twice. Check bundle identity, exact build number, version and data container. Both jobs must pass. Only signed Apple delivery uploads to TestFlight. |
| Release only | Repeat the desktop and linked checks over pinned SSH on each remote host with the final signed downloads, the real manifest and the old trusted key. Update the Android emulator with the signed APK that will ship. The full source CI suite must pass too. |

The baseline is the latest stable release in the public downloads repository.
The manifest must name the same version and source commit as its source tag.
The desktop binaries and signed APK come from that release. Before there is
a public release, the checks use a [pinned source snapshot](../tooling/release/bootstrap.commit)
at 0.0.0. This fixture is the reviewed 0.1.77 source with only its three
version pins changed. It lives on the separate branch `codex/public-zero-base`
and must never be tagged or distributed. The first public version is 0.0.1.
The first rehearsal upgrades 0.0.0 to 0.0.1, then 0.0.1 to 0.0.2.
A checkout missing the exact pinned commit fails before packaging.
The first APK pair uses the same signing identity. CI can exercise an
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

The iPhone job also builds an unsigned iPhoneOS archive for a physical
device after testing the simulator upgrade. They verify the architecture, bundle
identifiers, version and build of the main app, widget and share extension.
Only private runs outside pull requests retain the unsigned archive.
An unsigned archive cannot go to TestFlight or directly onto a phone.

For a manually tagged release without Apple distribution credentials,
set the repository variable `TEND_APPLE_DISTRIBUTION` to `unsigned` before
pushing the tag. This explicitly selects the ad hoc Mac package and omits
TestFlight. Apple has not notarized that Mac app and Gatekeeper can stop it
from opening. The release notes must say so. All three desktop archives
still require verified production updater signatures, and the Android APK
requires its normal release key. The five protected environments for
release, Android and the three remote upgrade hosts remain mandatory.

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
   Use a notarization-only credential with no TestFlight upload rights.
   Set distinct repository variables `NOTARY_API_KEY_ID` and
   `TESTFLIGHT_API_KEY_ID`. Set `NOTARY_API_ISSUER` and the PEM secret
   `NOTARY_API_PRIVATE_KEY` in `release`. In either mode give
   `TEND_RELEASE_TOKEN` contents
   write access only to the downloads repository. Back up signing keys securely.
4. Configure [phone signing and TestFlight](phone-betas.md) in
   `phone-android` and, for signed Apple delivery, `phone-ios` and
   `deliver-ios`. The phone build number
   is 2,000 + major × 1,000,000 + minor × 1,000 + patch. Minor and patch
   must each be below 1,000. This reserves a positive build for the test
   fixture and leaves the first public build (2001) above the development
   rehearsals (1077 and 1078). Keep a single signing identity for each
   platform and verify that the code exceeds all prior distributed builds.
5. Create `upgrade-macos-arm64`, `upgrade-linux-x64` and
   `upgrade-linux-arm64`. In each, set `TEND_UPGRADE_HOST` to
   `user@host` on port 22 and `TEND_UPGRADE_KNOWN_HOSTS` to the verified
   OpenSSH host key line. Put the dedicated private key in
   `TEND_UPGRADE_KEY`. Missing hosts or mismatched keys fail the release.

Use dedicated, disposable, non-root accounts with no real Tend profile.
Allow SSH from the hosted runners and execution in /tmp. The non-interactive
PATH needs Bun 1.4.5, Git, Python 3, OpenSSH client and server, tar, gzip
and standard Unix utilities. The Mac needs a logged-in GUI session able
to open windows. Linux needs the Tend GTK/WebKit runtime, Xvfb, xauth
and dbus-run-session. The Linux account needs a running systemd user
manager with a user bus at `$XDG_RUNTIME_DIR/bus`, a mounted `/proc`,
`systemd-run` and `systemctl`. The check creates a uniquely named
transient service for the temporary app and verifies one automatic restart.
Each host runs both desktop versions and both sides
of its own linked-machine check. The remote account and runners do not
receive the release signing keys.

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

Choose the reviewed current tip of main whose three [version pins](../apps/channel/src/pins.ts)
agree. A maintainer creates and pushes the matching stable source tag.
Keep main at that commit until delivery completes.
For example, for a reviewed commit pinned at 0.0.1, the commands would be

```sh
git tag -a v0.0.1 <reviewed-commit> -m 'Tend 0.0.1'
git push origin refs/tags/v0.0.1
```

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
