# Preparing an update

The [update workflow](../.github/workflows/update.yml) prepares a draft
for Apple silicon Macs. Only an explicit dispatch on main can reach signing.
Opening a pull request runs [CI](../.github/workflows/ci.yml) with a
read-only token. Keeping this repository private still allows hosted
runners, subject to the account's [included minutes and billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Configure the channel once

- Set the repository variable `TEND_RELEASE_REPOSITORY` to the public
  `owner/name` for downloads. It must be under the same GitHub owner and
  have a default branch. A separate repository can carry the downloads
  without exposing the source repository's history. Review the app itself
  for disclosure before distributing it. The bundle contains readable
  SDK, role and toolkit files and a compiled daemon.
- Restrict the `release` environment to main, require a release reviewer
  and limit who can change the workflows or signing configuration.
  Put release credentials in that environment. Check which protections
  the account supports before enabling the first run.
- Set `APPLE_SIGNING_IDENTITY` to the full Developer ID Application
  identity. Set `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` for the App Store
  Connect team key. Store the base64-encoded PKCS#12 identity in
  `APPLE_CERTIFICATE`, its password in `APPLE_CERTIFICATE_PASSWORD` and
  the key's PEM text in `APPLE_API_PRIVATE_KEY`.
- `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  must match the public key already trusted by the app. Keep a secure
  backup. The [Tauri update signature](https://v2.tauri.app/plugin/updater/)
  and [Apple distribution signature](https://developer.apple.com/macos/distribution/)
  protect different parts of the delivery.
- Give `TEND_RELEASE_TOKEN` contents write access only to the distribution
  repository. The app never receives a GitHub credential.

## Prepare one version

Pick a reviewed main commit whose three [version pins](../apps/channel/src/pins.ts)
agree on a new version. Dispatch **Prepare a signed update** on main with
that version. The workflow verifies the exact commit, builds the app on a
fresh runner, then transfers the package and its SHA-256 to the signing
job. The signing job verifies the archive, signs the daemon and window,
notarizes the app, staples the ticket and checks the daemon starts on an
empty profile. It signs the final tarball and verifies the result with
the embedded updater key.

The draft holds the versioned app archive, its detached signature and
`latest.json`. A successful job downloaded and compared all three.
A failed job may leave a partial draft. Never promote a partial draft or
overwrite a version already released.

## Check before promotion

Check the recorded SHA, version, previous public version and the draft
contents. Verify a fresh install and update from the previous release on
a disposable profile. Cover a locally edited toolkit, a rejected upgrade,
a linked computer, a paired phone and rollback. A draft for updating
existing installs alone does not establish a fresh install path.

After review, publishing the draft as the latest stable release moves
[the public download link](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)
to its manifest. Check the manifest and the versioned asset anonymously.
Check a second disposable profile can take that update. Existing builds
that only check the loopback channel need a one-time transition to a
build configured for this feed. Refresh remains the person's choice.

If a candidate fails, leave the previous release current. If a public
build is bad, withdraw its offer and prepare a higher fixed version.
Changing the offer helps people who have yet to install. A machine that
already switched needs its matching local backup or a tested forward fix.
