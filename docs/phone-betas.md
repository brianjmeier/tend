# Phone betas

[Tagged releases](releasing.md) build both phone platforms and test upgrades
before delivery. Manual builds from main stop at CI artifacts for QA.
Anyone signed in with repository read access can
[download those artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts).
On public source, treat manual beta uploads as public. The opt-in
[Candidate flow](releasing.md#candidate-and-stable) encrypts signed files
for tagged releases. Signed Candidates pause before TestFlight for
a tester access review and again before publication for device QA.
Check [TestFlight access](#testflight-access) before enabling this flow.
Some Apple accounts cannot isolate a Candidate from regular testers.

## Build

On main, dispatch [Build a phone beta](../.github/workflows/phone-beta.yml)
with a platform and a positive build number greater than the previous one
for that platform. The app version comes from the checked-in version pins.
The workflow verifies the same commit with CI before packaging. Review
the resulting artifact and checksum from the run.

Allow only the protected main branch in each environment, including for
tag-triggered delivery. Follow the [release protections](releasing.md).
Keep signing secrets in the platform environment. For tagged releases,
the maintainer’s tag push authorizes the phone builds alongside desktop.
Manual beta builds require an independent environment reviewer. If no
reviewers are configured, only the tagged route can sign.

| Environment         | Inputs                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phone-android`     | Set the `ANDROID_CERT_SHA256` variable to the expected signing certificate's 64 hexadecimal digits. Secrets are the single-line base64 `ANDROID_KEYSTORE`, `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD`. |
| `phone-ios`         | Set `APPLE_DEVELOPMENT_TEAM` to the signing team ID. Secrets are a base64 Apple Distribution identity in `IOS_CERTIFICATE`, its `IOS_CERTIFICATE_PASSWORD`, and a base64 App Store distribution profile in `IOS_MOBILE_PROVISION`.      |
| `deliver-ios`       | Use the repository variable `TESTFLIGHT_API_KEY_ID` and set `TESTFLIGHT_API_ISSUER` in this environment. Keep the PEM contents in `TESTFLIGHT_API_PRIVATE_KEY`. Use a separate identity for Mac notarization.                           |
| `deliver-app-store` | Set `APP_STORE_API_KEY_ID` and `APP_STORE_API_ISSUER` as environment variables. Store the App Manager key’s PEM in the `APP_STORE_API_PRIVATE_KEY` environment secret. Keep this key separate from TestFlight and notarization.         |

For Android push, the build reads the four public Firebase app variables.
It also reads the `TEND_RELEASE_REPOSITORY` variable, so a phone behind its
computer can open that version's release page to download the APK.
For the iOS widget, share extension and push, the identity step also reads
`IOS_WIDGET_PROVISION` and `IOS_SHARE_PROVISION`. The
[mobile configuration guide](../apps/daemon/src/phone/providers.md)
lists the bundle ids, app group and per-daemon credentials. Leaving these
settings empty produces a beta without those capabilities.

Keep signing identities backed up separately. The iOS identity script is
for a disposable GitHub-hosted macOS runner. Keep it off a developer's
personal machine. Never commit a signing identity or a provisioning profile.

## Deliver

The release workflow uses the signed artifact IDs from the same tagged run.
It checks their checksums and the signed APK upgrade before delivery. Both
APKs must have the expected single signing certificate, application ID,
version name and version code. Debuggable builds are rejected.

### Android

The same Android build produces a universal APK and an Android App Bundle
(AAB). The workflow validates the bundle with Google's pinned bundletool,
checks the application ID, version and debug flag, and verifies each digest
on the signing runner. The APK and bundle use the configured Android
identity. The signed APK and checksum ship with the desktop downloads. Android
requires permission to [install from that source](https://developer.android.com/distribute/marketing-tools/alternative-distribution).
The OS confirms the install. Preserve the app ID and signing key between
versions. A debug install signed by a different key may require one fresh
install and pairing. Check a second upgrade on the same phone and verify
the old pairing still works.

The separate `tend-play-<build number>` Actions artifact holds the signed
AAB and its checksum for seven days. With Candidate enabled the transfer
key custodian must first verify the Stable promotion, download the matching
artifact and decrypt both files with GnuPG on a trusted machine. Keep the
key in the password manager and enter it at the GnuPG prompt.
To update the existing Google Play
closed test, verify the artifact digest and bundle checksum, then upload
the AAB to the Alpha track for `dev.tend.window`. Review the version code
and release notes before sending the rollout to Google. Play App Signing
uses Tend's existing signing certificate so users can update in place.
Keep the upload key and app signing identity backed up.
[Eligible testers can opt in here](https://play.google.com/apps/testing/dev.tend.window).
Production access requires a separate [closed test and application](https://support.google.com/googleplay/android-developer/answer/14151465).

### iPhone and iPad

Create the matching app in App Store Connect before delivery. The delivery
job checks for an existing build of the same app, platform, marketing version
and build number. If one exists, review the earlier upload before retrying.
Otherwise it validates the IPA, uploads it and waits for TestFlight to process it.
[App Store delivery](releasing.md#app-store-updates) follows successful publication
of the signed release. Allow time for Apple's review when using external
testers. [TestFlight](https://testflight.apple.com/) supports automatic updates
for testers who opt in. Each build expires after 90 days.

### TestFlight access

App Store Connect controls build access per app and group. Its settings
apply across direct releases, Candidates and separately uploaded betas.
The standalone phone workflow stops at artifacts. A later manual upload
uses the same app settings. Changing `TEND_RELEASE_TRACK` leaves those
settings alone.

**Direct delivery.** Follow the existing tester policy. An internal group
with [automatic distribution](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)
enabled can receive new builds as they process. For a manual group, an
authorized operator must assign each build separately.

**Before enabling signed Candidates.** Record the current group settings,
membership and any automation that adds builds. Check the built-in **App
Store Connect Users** group separately. Apple says its members
[automatically receive access to eligible builds](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-testers-to-builds).
Turning off distribution for other groups cannot exclude them. If anyone
in that group is outside the approved QA roster, or membership cannot be
verified, keep direct delivery in place. Do not remove people or change
account permissions to force a Candidate through.

For an eligible account, use a dedicated manual internal QA group and
follow the [account checks](releasing.md#enable-private-qa). While Candidate
is enabled, leave automatic distribution off for every group and pause
other automation that assigns testers. The workflow refuses any reported
all-build access, even for an empty group or one containing only approved
testers. If Apple's API cannot confirm the required flags on every group,
including external groups, stay on direct delivery.

**Before Stable.** After the `candidate-ios` review and successful processing,
open the app in App Store Connect. Under **TestFlight → Builds → iOS**,
select the matching version and build number. Verify the groups and
individuals with access, then use **Groups → +** to add only the reviewed
internal QA group. Never add external testers or use a public link for a
Candidate. Verify the actual audience before device QA.

**After Stable.** Once **publish** succeeds, manually add the same build
to the intended regular tester groups. Check each group's membership
first and follow Apple's external testing review process where required.
Stable promotion never assigns TestFlight groups. Keep automatic delivery
off for future Candidates. To restore earlier settings, follow
[Return to direct delivery](releasing.md#return-to-direct-delivery).

## Acceptance

Start with the last distributed build on a disposable paired device.
Update the daemon, reconnect, open a long conversation, watch a live tool
call, answer a question, then revoke access and confirm the next call
fails. Pair again. Install the phone beta on top of the previous signed
build and repeat. Check cancellation, a bad signature, a changed checksum
and an older build number before widening distribution.

For a mobile beta, pair with a devbox that hosts Home and use a relay that
runs independently of the Mac. Stop the test Mac daemon. With the phone
asleep, raise questions from two Tendies and open their notifications in
reverse order. Each should open the correct board. Check that using another
paired device delays an alert and answering there cancels it. Pin a Tendy
and open it from the widget and the bubble. Share a link and two photos
with a caption. Check Home’s chat for the editable draft, remove a photo,
and confirm no upload until Send. Interrupt delivery, retry, and check for
a single message with the right caption and identical bytes. Check that
any existing Home draft returns. [Share routing](agents/shares.md)
includes an example toolkit.
