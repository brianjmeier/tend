# Signing and releases (2026-11-05)

Brian's answers: a new update key for the Rust app, releases on GitHub Releases in the tend repo under a `rust-` tag prefix, a free Apple team, and an Android upload key made now.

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

## Blocked

- Mac: a free team has no Developer ID, so the app cannot be notarized. A release runs after the person opens it with a right-click the first time. Enrolling in the Apple Developer Program ($99/year) unblocks Developer ID and notarization.
- iOS: TestFlight and the App Store need the paid program too. Until then an iPhone build installs only through Xcode onto Brian's own devices, for 7 days at a time.
