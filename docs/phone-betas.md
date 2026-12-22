# Phone betas

[Tagged releases](releasing.md) build both phone platforms and test upgrades
before delivery. Manual builds from main stop at CI artifacts for QA.
Anyone signed in with repository read access can
[download those artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts).
On public source, treat uploaded builds as public.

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
| `deliver-android`   | Store the Google Play service account's JSON key in the `PLAY_SERVICE_ACCOUNT_JSON` environment secret. The repository variable `TEND_PLAY_DELIVERY` turns the job on. See [Google Play](#google-play).                                 |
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

### Google Play

The separate `tend-play-<build number>` Actions artifact holds the signed
AAB and its checksum for seven days. When delivery is on, the `play` job in
[Mobile upgrade and release](../.github/workflows/mobile-release.yml) sends that
bundle to Google Play after the signed APK upgrade passes.

| Track      | Who puts a release there                                                                |
| ---------- | --------------------------------------------------------------------------------------- |
| Internal   | CD, for every tagged release.                                                           |
| Alpha      | CD, after Play's own APKs for that release prove to carry Tend's certificate.           |
| Production | A person, by promoting the release in Play Console. CD's account has no right to do it. |

The job

1. downloads the bundle by artifact ID and checks the digest the signing job
   passed on,
2. stops if Play already holds that version code, or a higher one, on any track,
3. uploads the bundle, sets the internal track to it with the
   [release notes](releasing.md#app-store-updates) both stores share, and commits,
4. waits up to 15 minutes for the APKs Play generates, through any outage in that
   time, and stops unless every one is signed with `ANDROID_CERT_SHA256`,
5. puts the same release on Alpha, the closed test
   [eligible testers can opt in to](https://play.google.com/apps/testing/dev.tend.window).

`TEND_PLAY_DELIVERY` is a repository variable. Unset or `off` skips the job.
`check` runs a real edit on both tracks, asks Google to validate it, compares
the certificate of the newest release Play already holds and then discards the
edit, so testers get nothing. `on` delivers. Any other value fails the job.

When the job fails, its log says which step stopped it.

- **Changes already in review.** CD stops rather than cancel a review that is
  under way, such as a promotion to production. Nothing was committed, unless
  the log also says the release is on the internal track. When Google has
  finished, rerun the failed job while its bundle is still kept.
- **Google Play did not say.** The answer to a commit was lost, so the release
  may or may not be on the track the log names. Look in Play Console first.
- **On the internal track only.** The certificate check or the Alpha step
  stopped, or a review started while CD waited for Play's APKs. A rerun is
  refused, because Play now holds the version code. Look at the error, then
  promote that release to Alpha in Play Console or wait for the next version. If
  Play signed with another certificate, do not promote it.

A Play failure does not touch the APK on GitHub or TestFlight. It does fail the
mobile run, so the App Store update waits for its three-hourly check. The
protections check for a tag does not ask for `deliver-android`, so a missing
environment never stops a release. The job checks its own environment instead.

#### Set it up once

1. In the [Google Cloud console](https://console.cloud.google.com/), choose or
   create a project and enable the
   [Google Play Developer API](https://developers.google.com/android-publisher/getting_started)
   for it.
2. In that project, under IAM & Admin, Service Accounts, create a service
   account for CD. Give it no Google Cloud role. Under Keys, add a JSON key and
   save the file.
3. In [Play Console](https://play.google.com/console/), under Users and
   permissions, invite the service account's email address. Add app
   permissions for Tend only: _View app information (read-only)_ and _Release
   apps to testing tracks_. Leave _Release to production, exclude devices, and
   use Play App Signing_ and every account permission off.
4. Create the environment, open only to main, and store the key in it. Then
   delete the file.

   ```sh
   repo=brianjmeier/tend
   gh api -X PUT "repos/$repo/environments/deliver-android" \
     -F 'deployment_branch_policy[protected_branches]=false' \
     -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api -X POST "repos/$repo/environments/deliver-android/deployment-branch-policies" \
     -f name=main -f type=branch
   gh secret set PLAY_SERVICE_ACCOUNT_JSON --repo "$repo" --env deliver-android < key.json
   ```

5. Turn on the check, and read the `play` job's summary after the next tag.

   ```sh
   gh variable set TEND_PLAY_DELIVERY --repo "$repo" --body check
   ```

6. When it says Play signs with Tend's certificate, turn delivery on for the
   tags after it.

   ```sh
   gh variable set TEND_PLAY_DELIVERY --repo "$repo" --body on
   ```

Until then, update the closed test by hand. Verify the artifact digest and
bundle checksum, then upload the AAB to the Alpha track for `dev.tend.window`.
Review the version code and release notes before sending the rollout to Google.
Stop doing this once delivery is on: CD refuses a version code Play already
holds.

Play App Signing uses Tend's existing signing certificate so users can update
in place. Keep the upload key and app signing identity backed up.
Production access requires a separate [closed test and application](https://support.google.com/googleplay/android-developer/answer/14151465).

### iPhone and iPad

Create the matching app in App Store Connect before delivery. The delivery
job checks for an existing build of the same app, platform, marketing version
and build number. If one exists, review the earlier upload before retrying.
Otherwise it validates the IPA, uploads it and waits for TestFlight to process it.
[App Store delivery](releasing.md#app-store-updates) follows successful publication
of the signed release. Enable automatic distribution for the
[internal testing group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).
Allow time for Apple's review when using external testers.
[TestFlight](https://testflight.apple.com/) supports automatic updates
for testers who opt in. Each build expires after 90 days.

#### Candidates

With [Candidate and Stable](releasing.md#candidate-and-stable) on, a signed
iPhone build waits for a reviewer before TestFlight. App Store Connect, not this
workflow, then decides who gets it. Before turning it on, check with the account
owner:

- **Automatic distribution** is off for every group, external ones included,
  and there is at least one internal group. Just before the upload, the delivery
  job reads every group and stops if one gets all builds or does not say.
- **App Store Connect Users.** Apple [gives this built-in group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-testers-to-builds)
  eligible builds by itself. If anyone in it should not see a Candidate, leave
  this off.

After TestFlight has processed the build, add it by hand to the internal group
that tests it, and to the other groups once it is published.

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
