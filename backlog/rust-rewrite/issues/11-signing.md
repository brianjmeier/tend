# Signing and releases (2026-11-05)

Brian's answers: a new update key for the Rust app, releases on GitHub Releases in the tend repo under a `rust-` tag prefix, a free Apple team, and an Android upload key made now.

**18 November 2026:** Brian had the `keys` folder below deleted, since `dev.tend` is now the rebuild's folder. The update key and the Android upload keystore no longer exist; the two Keychain items that held their passwords were left. The rest of this note describes what was there.

## What exists

| Key | Where | Secret |
|---|---|---|
| Update key (minisign `C752471B6490421A`) | `~/Library/Application Support/dev.tend/keys/tend-release.key`, `.pub`, `public-base64.txt` | password in the login Keychain, service `dev.tend.release.minisign` |
| Android upload keystore, alias `tend-upload` | `~/Library/Application Support/dev.tend/keys/android-upload.jks` | store and key password in the Keychain, service `dev.tend.android.upload` |
| Apple Development certificate | login Keychain, team AT758H63WF (Brian Meier, free) | none |

Public update key: `RWQaQpBkG0dSx4evGblu5rOq91Lt8y1TVzhdmtlGYt73FiYVY7b+2S1/`

Back up the keys folder and both Keychain items somewhere outside this Mac: a lost update key means installed apps refuse every later update, and a lost upload keystore means a new Play listing.

## To build

- `TEND_UPDATE_KEY` is the public key above, compiled in. `cargo xtask release --key` reads the secret from the keys folder and its password from the Keychain, never from a file or the environment the build leaves behind.
- A publish step uploads a release and `latest.json` to GitHub Releases on tend, tagged `rust-v<version>`, with the feed at the `rust-latest` release. It runs only when Brian says so.
- Android release builds sign with the upload keystore, the password read from the Keychain at build time.

## Built (2026-11-05)

- `cargo xtask release --version X.Y.Z[-pre] --floor A.B.C --out <dir> --key <secret key>` compiles in `TEND_UPDATE_KEY` (the public key above, `xtask/src/release.rs` `UPDATE_KEY`) and the feed `https://github.com/brianjmeier/tend/releases/download/rust-latest/latest.json`. It reads the key's password from the Keychain (`security find-generic-password -s dev.tend.release.minisign -w`), never a file, argument or env var, and refuses a secret key whose public half is not `UPDATE_KEY`. `--base-url` is gone: artifacts are served from the `rust-v<version>` release. It says the Mac bundle is ad-hoc signed only.
- `cargo xtask publish --version X --from <release out> [--dry-run]` reads the `rust-latest` release, then creates `rust-v<version>` (archive, `.sig`, `latest.json`, at the commit the release was built from, `--latest=false`, a prerelease when the version has a `-`), then uploads `latest.json` to `rust-latest` (`--clobber`, or creates it the first time). `--dry-run` only reads and prints the uploads. Brian runs it for real.
- Limit: N3 compares `major.minor.patch` only, so `0.2.0` is not newer than `0.2.0-rc1` to an installed rc; the next release after an rc must bump the patch.

## Waiting

- Android signing waits for the relay: without it the phone is not usable, so no Android release build signs with the upload keystore yet (Brian, 2026-11-05). The keystore stays where it is. When it resumes: dx 0.7.10's `bundle --platform android --release` makes only an `.aab`; `./gradlew assembleRelease` in its generated project makes `app-release-unsigned.apk`, which `zipalign` and `apksigner sign --ks-pass stdin` can sign without writing the password into dx's `[android.signing]` (that template puts it in `build.gradle.kts` in plain text). mise's pinned rust has no `aarch64-linux-android` target yet.

## Blocked

- Mac: a free team has no Developer ID, so the app cannot be notarized. A release runs after the person opens it with a right-click the first time. Enrolling in the Apple Developer Program ($99/year) unblocks Developer ID and notarization.
- iOS: TestFlight and the App Store need the paid program too. Until then an iPhone build installs only through Xcode onto Brian's own devices, for 7 days at a time.
