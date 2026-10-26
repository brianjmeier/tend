# Releases

Setup status (2026-09-09): automation is implemented; signing credentials and
the first end-to-end CI release are pending in
[REL-01](../backlog/releases/issues/01-configure-release-credentials.md).
No signed release or TestFlight upload has been verified yet.

`.github/workflows/release.yml` builds on a pushed tag or a published GitHub
release. It also has a **Run workflow** button accepting an existing tag.
Build logic lives in `tooling/release/`; the workflow selects runners, supplies
credentials, and passes artifacts to the publishing job.

Every successful release gets:

| Download | Platform |
| --- | --- |
| `Tend-<version>-macos-arm64.dmg` | macOS, Apple Silicon |
| `Tend-<version>-macos-x64.dmg` | macOS, Intel |
| `Tend-<version>-linux-x64.AppImage` | Linux x64, Ubuntu 22.04 / Debian 12 baseline |
| `Tend-<version>-linux-x64.deb` | Debian / Ubuntu x64 |
| `Tend-<version>-linux-x64.rpm` | Fedora / RPM-based Linux x64 |
| `Tend-<version>-linux-arm64.AppImage` | Linux ARM64, built on Ubuntu 24.04 |
| `Tend-<version>-linux-arm64.deb` | Debian / Ubuntu ARM64 |
| `Tend-<version>-linux-arm64.rpm` | Fedora / RPM-based Linux ARM64 |
| `Tend-<version>-android-universal.apk` | Android, ARM64 / ARMv7 / x86 / x64 |
| `TESTFLIGHT.txt` | Public TestFlight invitation link for iPhone / iPad |
| `SHA256SUMS-<target>`, `INSTALL.txt` | Per-target checksums and installation instructions |
| `Tend-<version>-macos-<arch>.app.tar.gz` + `.sig`, `Tend-<version>-linux-<arch>.<AppImage\|deb\|rpm>.sig` | What an installed Tend updates through (below) |

One serialized job creates a missing release with generated notes. Existing
releases and human-edited notes are left unchanged. Each desktop target then
builds, verifies, checksums, and uploads only its own files. Android and
TestFlight publish independently as well. A failed platform leaves that job red
without withholding successful platforms. A rerun replaces only that target's
named assets and checksum, and never creates a duplicate release. Tag and release
events for the same tag are serialized. Releases created by this workflow's
`GITHUB_TOKEN` do not recursively trigger another workflow.

The release page exists with `INSTALL.txt` before the first build finishes. Its
downloads are intentionally partial while jobs are running or when one target
fails; an asset's presence and its matching per-target checksum are the record
that target completed. The release page does not imply every platform succeeded.

## In-app updates

An installed macOS or Linux Tend checks the **update channel**: `latest.json`
on the rolling GitHub release tagged `updates`, at
`https://github.com/brianjmeier/tend/releases/download/updates/latest.json`
(`releases/latest/download/…` skips prereleases, and every alpha is one). The
manifest names one signed artifact per platform key — `darwin-aarch64`,
`darwin-x86_64`, and `linux-{x86_64,aarch64}-{appimage,deb,rpm}` — so a deb
never receives an AppImage. macOS replaces the app bundle from the
`.app.tar.gz`; AppImage rewrites itself; deb and rpm run `dpkg -i` / `rpm -U`
under the system's privilege prompt. Nothing restarts silently: the user
confirms that running agents will stop, and only a finished install asks
for the restart.

The `updater` job runs after the four desktop targets and **fails closed**:
it writes `latest.json` only when all eight artifacts and their signatures
are on the tagged release, every signature verifies against the public
key committed in `tauri.conf.json`, and the four desktop builds agree on the
build id (`Tend-<version>-<target>.build-id`, `<version>+<source digest>`),
which becomes the manifest's `notes`. A partial run, a wrong signing key, or an
older tag finishing after a newer one leaves the channel where it was and
the job red. Re-run the failed jobs to complete it.

The repository is private today, so no installed app can reach this channel
until it is public. The `plugins.updater.endpoints` list in `tauri.conf.json`
stays committed empty: each build passes its channel's endpoints through
`--config` (below), and a build made without one says "This build has no
update channel." rather than claiming to be current.

### Channels

| Channel | `plugins.updater` | Built by |
| --- | --- | --- |
| `dev` | `endpoints: ["http://127.0.0.1:5198/latest.json"]`, `dangerousInsecureTransportProtocol: true` | `bun run install:local` |
| `release` | `endpoints: ["https://github.com/brianjmeier/tend/releases/download/updates/latest.json"]` | `release.ts build` in CI |

The table lives in `tooling/release/updater.ts` (`UPDATE_CHANNELS`). A build
consults only its own channel, so a `dev` build never reads GitHub and a
`release` build never reads the local server. Switching a machine's channel
means installing a build of the other channel. Nothing changes when the
repository goes public except that the GitHub channel becomes reachable.

### Local channel

`bun run install:local`, run in the main checkout, is the one way to install
a build of `main` on this Mac. The running Tend picks it up through its
updater; nothing quits or restarts until you press **Refresh to install**.

In the terminal it checks, then returns at once:

1. It refuses unless this is an Apple Silicon Mac, the checkout is the main
   one (not a worktree), it is on `main`, no tracked file has uncommitted
   changes (untracked files are fine), and after `git fetch origin` `main` is
   not behind `origin/main`. The first `bun` on `PATH` must be 1.4.2 or newer
   (`PATH="/opt/homebrew/bin:$PATH"`).
2. Signing: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
   come from the environment when both are set, otherwise from
   `~/.tauri/tend.key` and `~/.tauri/tend.key.password` (its trailing newline
   dropped); a missing file is named. They go only into the background
   process's environment, never into a log, a commit or a message.
3. Chromium for the tests: `TEND_CHROMIUM` when set, otherwise the newest
   Playwright Chromium under `~/Library/Caches/ms-playwright/chromium-*`.
   With none it refuses and says how to install one.
4. The version: one past the newer of `tauri.conf.json`'s `0.0.1-alpha.N` and
   the published `.cache/updates/latest.json`, written into
   `native/tend-shell/tauri.conf.json`, `native/tend-shell/Cargo.toml`,
   `native/tend-shell/Cargo.lock` (the `tend-native` entry) and
   `packages/protocol/src/wire-vocabulary.ts`, and committed as
   `chore(release): <version>`. When `HEAD` already is such a commit for a
   version newer than the published one (a run that failed), it is reused.
5. It starts the rest as a detached process, prints the version and the log
   path, `.cache/install/<version>.log`, and exits. Closing the terminal does
   not stop it.

In the background, with every line in that log:

1. The LaunchAgent `dev.michiadas.tend.local-updates` serving the main
   checkout's `.cache/updates/` on `http://127.0.0.1:5198` (files only, no
   listing, loopback only, survives logout) is installed, or left as it is
   when it already serves this checkout.
2. `bun install --frozen-lockfile` and the source digest
   (`tooling/build/build-id.ts digest`).
3. The tests, then a gate receipt at `.cache/gate-receipts/<digest>.json`
   (`tooling/test-shards.ts receipt`): by default the shards whose roots
   changed since the commit this worktree's `HEAD` held when the last tested
   receipt was written, read from the `HEAD` reflog, so a commit dated earlier
   that arrived later still counts (every shard when there is no tested
   receipt, when the reflog does not reach back that far, or when a
   root-level file such as `bun.lock` changed), then `test:gate`. A moved
   file counts in both the shard it left and the one it joined. Only a
   receipt install:local wrote (`selectedBy: "changes"`) or one that ran all
   five shards counts as the last tested receipt; a hand-run
   `test-shards.ts receipt <digest> gate` records `selectedBy: "hand"` and
   hides nothing from the next run.
   `--full` runs all five shards and the gate; `--untested` runs nothing and
   writes a receipt marked `untested: true`.
   Each shard runs its files in `bun test --parallel` workers, sized so the
   shards running together use about the Mac's cores, slowest files first by
   `.cache/test-timings/<shard>.json` (refreshed by every passing run), each
   with a fresh `TMPDIR` under `/tmp` that is removed when it ends, and a
   hung shard is stopped with all its workers. Once every shard's first run
   has ended, a shard's failed files run once more on their own: a pass
   there lets the shard pass, and the summary names each such test as
   flaky; a second failure fails the run. A failed run writes no receipt but records the
   shards that passed in `.cache/gate-passes/`, and the next run (after a
   `git pull` if `main` fell behind) skips those shards when no commit since
   touches their roots.
4. `build-id.ts build --bundles app` with the `dev` channel and
   `createUpdaterArtifacts`, signed with the signing key found in the terminal step.
5. Only if the receipt is for the digest the build carries and the tarball
   verifies against the committed key: `Tend-<version>-macos-arm64.app.tar.gz`,
   its `.sig`, and `latest.json` (`notes` = `<version>+<digest>`, followed by
   ` untested` for an `--untested` run, which Settings shows) into
   `.cache/updates/` of the main checkout, the manifest written last.
6. A `POST /native/update-check` on the running Tend's
   `~/Library/Application Support/dev.michiadas.tend/update-check.sock`, so it
   checks at once instead of within ten minutes. A Tend that is not running
   or already checking finds the build on its next check.
7. `git push origin main`, so the bump commit lands.

The log's last line, also posted as a macOS notification, is the outcome:
what was published and what the running Tend said, or why nothing was. A
failure before the publish pushes nothing and leaves the bump commit local;
running `bun run install:local` again reuses it. A failed push after a
publish says so, and the commit then needs pushing by hand.

The LaunchAgent is a development-machine tool; nothing of it ships.
`bun run tooling/release/local-channel.ts serve --uninstall` removes it.

### One-time updater setup

1. Generate the signing key once, on your own machine:

   ```sh
   bunx tauri signer generate -w ~/.tauri/tend.key
   ```

   Back up the private key and its password. Changing the key strands every
   installed Tend on manual downloads.
2. Add `TAURI_SIGNING_PRIVATE_KEY` (the private key file's contents) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as Actions secrets. Desktop release
   builds refuse to run without them.
3. Commit the public key (`~/.tauri/tend.key.pub`, one line) as
   `plugins.updater.pubkey` in `native/tend-shell/tauri.conf.json`. `release.ts
   check` refuses a tag while it is empty. The key is public; committing it
   is the point.
4. Create the rolling release once, by hand, and never move or delete it:

   ```sh
   gh release create updates --title "Update channel" --notes "latest.json for installed apps" --prerelease --target main
   ```

5. Ship a release (nothing to update to yet), then the next one: that pair is
   the N→N+1 proof on a Mac and on each Linux format. Before the first Linux
   release, read a built rpm's `rpm -qp --qf '%{VERSION}-%{RELEASE}'` once and
   confirm `rpm -U` accepts alpha→alpha and alpha→stable.

Local `bun run tauri:build` never signs update artifacts and names no
channel; only `release.ts build` and `bun run install:local` turn
`createUpdaterArtifacts` on, so plain local builds keep building without the
key.

Build jobs retain intermediate Actions artifacts for seven days. The downloads
attached to the GitHub release have no Actions-artifact expiration. A failed
platform leaves the workflow red, never silently omitted.
The iOS IPA is an intermediate artifact for Apple upload, not a GitHub release
download. Users install iOS alpha builds through TestFlight. This pipeline never
submits an App Store version for public launch.

## One-time credentials

In the repository, open **Settings → Secrets and variables → Actions**. Add
the following repository secrets and variables. Do not commit keys or paste
them into chat. No personal GitHub token is needed: the publishing job uses
the automatic `GITHUB_TOKEN` with `contents: write`.

### macOS

Use a paid Apple Developer membership. Register `dev.michiadas.tend` and export
a **Developer ID Application** certificate with its private key from Keychain
Access as a password-protected `.p12`. This is distinct from the iOS certificate.

| Name | Kind | Value |
| --- | --- | --- |
| `APPLE_CERTIFICATE` | Secret | Base64 of the Developer ID Application `.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | Secret | Password chosen when exporting the `.p12` |
| `APPLE_SIGNING_IDENTITY` | Variable | Full identity, e.g. `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_TEAM_ID` | Variable | Apple Developer team ID, shared with the iOS build |
| `APPLE_ID` | Secret | Apple account email used for notarization |
| `APPLE_PASSWORD` | Secret | An Apple **app-specific password**, not the account password |

Create the app-specific password in your Apple account's Sign-In and Security
settings. Tauri signs and notarizes the app during bundling. These credentials
are required; release automation does not fall back to an ad-hoc signature.

On macOS, copy an exported file's base64 value without printing it:

```sh
base64 -i /path/to/certificate.p12 | pbcopy
```

Reference: [Tauri macOS signing](https://v2.tauri.app/distribute/sign/macos/).

### iOS / TestFlight

Register bundle ID **`dev.michiadas.tend.mobile`** in the same Apple team. Create
an **Apple Distribution** certificate, export it and its private key as a
password-protected `.p12`, and create an **App Store Connect provisioning
profile** for that bundle ID and certificate. No device UDIDs are needed.
Create Tend's iOS app record in App Store Connect using this bundle ID; creating
the record does not launch it on the App Store.

| Name | Kind | Value |
| --- | --- | --- |
| `IOS_CERTIFICATE` | Secret | Base64 of the Apple Distribution `.p12` |
| `IOS_CERTIFICATE_PASSWORD` | Secret | Its export password |
| `IOS_MOBILE_PROVISION` | Secret | Base64 of the App Store Connect `.mobileprovision` |
| `ASC_KEY_ID` | Secret | App Store Connect **team** API key ID |
| `ASC_ISSUER_ID` | Secret | That team's API issuer ID |
| `ASC_PRIVATE_KEY` | Secret | Base64 of the API key's downloaded `AuthKey_….p8` |
| `ASC_APP_ID` | Variable | Numeric Apple ID from Tend's App Information page |
| `TESTFLIGHT_GROUP_ID` | Variable | ID of Tend's external TestFlight group |

Use `base64 -i /path/to/profile.mobileprovision | pbcopy` for the profile.
Tauri imports these credentials into its temporary signing keychain. The build
uses the `app-store-connect` export method and verifies a nonexpired App Store
profile with TestFlight entitlements, rejecting development, Ad Hoc, and
enterprise profiles.

In **App Store Connect → Users and Access → Integrations → App Store Connect
API**, create a team key with **App Manager** access. Download its `.p8` once
and use `base64 -i /path/to/AuthKey_KEYID.p8 | pbcopy`. Keep the original key
backed up. This key uploads builds and manages beta testing; the separate
`IOS_*` secrets still handle code signing.

In Tend's **TestFlight** tab:

1. Create an internal testing group first (Apple requires this before creating
   external groups), then an **external** group (e.g. `Alpha`). Copy the external
   group's ID from its page URL into `TESTFLIGHT_GROUP_ID`. It is the group ID,
   not the public join code. The job enables its public invitation link after
   adding a build. If Apple requires the first approval before enabling the
   link, wait for approval, enable the link in the group, and rerun the job.
2. Fill out Test Information: beta app description, feedback email, review
   contact, and instructions/access Apple can use to test Tend's connection
   to a daemon. Complete Apple's agreements and export-compliance questions.
   Tend uses encrypted connections; this script does not invent answers to
   Apple's encryption questions or declare the app exempt.
3. Add the secrets/variables above, then run a release. Apple may require beta
   review, especially for the first external build. Approval makes builds
   available through the group's public link without registering devices.

The TestFlight job uploads with Apple's `altool`, waits up to roughly 30 minutes
for processing, adds testing notes, attaches the build to the external group,
enables notifications on approval, and submits for **beta** review. It does not
wait for Apple's review decision or perform an App Store launch. If processing,
export compliance, agreements, or review need attention, the job reports the
problem. Fix it in App Store Connect and rerun the TestFlight job. The script
looks up the exact app + marketing version + build number before uploading,
so a retry reuses a build Apple already received instead of uploading a
duplicate. Keep tags and committed build numbers immutable. If an upload fails
after Apple received it, allow time for it to appear before retrying.

TestFlight builds expire after 90 days; publishing newer alpha builds keeps
testers supplied. Renew signing certificates/profiles before they expire.

References: [Tauri iOS signing](https://v2.tauri.app/distribute/sign/ios/),
[Apple external testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/),
[TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/),
and [Tauri Apple uploads](https://v2.tauri.app/distribute/app-store/).

### Android

Use one durable release keystore for every version. If one already exists, use
it. Otherwise, run this once on your own machine and back up the keystore and
password securely (the command prompts for passwords):

```sh
keytool -genkeypair -keystore tend-release.p12 -storetype PKCS12 \
  -alias tend -keyalg RSA -keysize 4096 -validity 10000
```

| Name | Kind | Value |
| --- | --- | --- |
| `ANDROID_KEYSTORE` | Secret | Base64 of the keystore (`base64 -i tend-release.p12 \| pbcopy`) |
| `ANDROID_KEY_ALIAS` | Secret | `tend`, or the alias in an existing keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Secret | Keystore password |
| `ANDROID_KEY_PASSWORD` | Secret | Key password; same as the store password for PKCS12 |

The script builds an unsigned release APK, aligns it, signs it with this key,
and verifies its signature. No Google Play account is needed for APK downloads.
Changing the key prevents in-place upgrades. Existing local debug-key builds
need to be uninstalled before installing the first release-key build.

## Cut a release

1. Commit the desired version consistently in `native/tend-shell/tauri.conf.json`,
   `native/tend-shell/Cargo.toml` (and its lockfile), and
   `packages/protocol/src/wire-vocabulary.ts` (`TEND_BUILD_VERSION`).
2. Set the numeric marketing version in `tauri.android.conf.json` and
   `tauri.ios.conf.json`. Increase Android `bundle.android.versionCode` and iOS
   `bundle.iOS.bundleVersion` together, above the last released counter. They are
   explicit committed values so retrying a tag does not change the build number.
3. Run the release check, then push a tag such as `v0.0.1-alpha.13` matching that
   committed version. Alternatively, publish a GitHub release for that tag.
   Tags accept `1.2.3` or `v1.2.3`, including prereleases such as `-alpha.13`.
   Other tag names fail with an explanation rather than shipping mislabeled apps.
4. Watch **Actions → Release**. Each successful platform appears with its own
   checksum as soon as its job completes. Retry a failed target without replacing
   another platform’s downloads. iOS availability still depends on beta review.

```sh
bun tooling/release/release.ts check v0.0.1-alpha.13
```

The workflow must be present in the tagged commit. Existing older tags do not
gain the build scripts retroactively. Use a new tag containing this setup.
Keep published tags fixed; use a new version for source changes. If credentials
or runner infrastructure fail, fix those and rerun the failed jobs (successful
jobs' artifacts must still be within their retention period), or use **Run
workflow** with the same tag to rebuild everything.

## Local use and verification

After dependencies and platform toolchains are already installed, the same
entry point works in a clean checkout, with the credentials exported:

```sh
bun tooling/release/release.ts build v0.0.1-alpha.13 macos-arm64
# Targets: macos-arm64, macos-x64, linux-x64, linux-arm64, android, ios
# Output: .cache/release/
```

Linux ARM64 builds use Ubuntu 24.04; older ARM64 distributions have not been
verified. Linux x64 builds use Ubuntu 22.04.

Build on the target's runner architecture: macOS ARM64 / x64 and Linux ARM64 /
x64 for their respective desktop builds, Linux x64 for Android, and macOS ARM64 for iOS. Use
Bun 1.4.2 and Rust stable. Android uses JDK 17 and NDK 27.2.12479018. `setup.sh`
installs toolchains only on disposable GitHub Actions runners. It refuses a
normal local invocation. No install, launch, or daily-driver configuration
mutation is part of the release build.
The iOS build and TestFlight jobs use `macos-26` for the current Xcode SDKs.
`bun tooling/release/testflight.ts <tag>` performs the separate Apple upload
and beta submission; it requires the iOS artifact and `ASC_*`/group configuration.

Fast checks, without signing credentials or uploads:

```sh
bun test tooling/release/ tooling/build/sidecar-artifacts.test.ts apps/mobile/test/
cd native/tend-shell && cargo test --lib updat
actionlint .github/workflows/release.yml
shellcheck -x tooling/release/*.sh apps/mobile/gen-patch.sh
```

Full signed platform builds and actual release uploads require the configured
GitHub runners and credentials; these fast checks do not establish that those
external steps succeeded.
