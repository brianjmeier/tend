ID: STORE-1
Status: needs-decision
Type: feature
Created: 2026-12-17
Project: stores

# Each tagged release reaches the App Store and Google Play from CD, with every store answer kept in the repository

**Why**: CD already signs and notarizes the Mac app, and uploads each iPhone build to TestFlight and waits for it to be processed. Everything after that was done by hand in the two consoles on 17 Dec: the encryption answer, the TestFlight group, the Play app record and its signing key. No workflow sends the signed Android bundle (`tend-play-<build>`) anywhere, and nothing prepares or submits an App Store version. The listing text, screenshots and review notes live only in the consoles, so they cannot be reviewed or versioned like code.

**Done by hand once (not repeated by CD)**:

- App Store Connect: app record `Tend – Agent Gardens` (6847770979). Internal group `Tend team` with automatic distribution. The app seals with ML-KEM-768, X25519 and AES-GCM itself, all standard algorithms. France is left out of App Store availability. App Store Connect refuses encryption documentation for that case (it requires proprietary cryptography, or standard cryptography sold in France), so no export compliance code exists. Setting `ITSAppUsesNonExemptEncryption` true made 0.0.14 fail TestFlight upload with error 90592, so `Info.ios.plist` declares it false. The yearly self-classification report to BIS is filed outside Apple.
- Play Console: app `dev.tend.window` (4973547782624761638), English (US), free. On 17 Dec its app signing key was replaced with ours (`75:79:EA:76…`), using the manual `play-signing-key.yml` workflow and an upload in Play's "Change key". Play registered the same key as the upload key, so the bundle CD already signs is the one Play accepts.
- Still by hand, since neither store offers an API for it: Apple's App Privacy answers and EU trader status, and Play's app content forms (privacy policy, data safety, content rating, target audience, ads).

**What**:

- **Shared App Store Connect client.** `tooling/release/testflight.ts` builds the JWT and calls the API inline. Move that into one module that `testflight.ts` and the new App Store step both use. No second copy of the token code.
- **Listing as files.** `native/store/ios/en-US/` holds name, subtitle, description, keywords, promotional text, what's new, and support, marketing and privacy URLs. Review notes and contact go beside them, and screenshots under `native/store/ios/screenshots/<display>/`. Android gets the same layout under `native/store/android/en-US/`. A test checks each field against the store's length limits.
- **`app-store` job** in `update.yml`, after `testflight`, in a new `deliver-app-store` environment. It uses a separate key with the App Manager role, because a Developer key cannot submit for review. Steps:
  - find or create the App Store version named after the tag (the 1.0 placeholder is renamed on the first run)
  - set the localizations, and replace screenshots only when their checksums change
  - answer each build's encryption question (standard algorithms beyond iOS, no France) so it leaves "Missing Compliance"; until this step exists, someone answers it in App Store Connect for every release
  - set review details and attach the build TestFlight just processed
  - submit for review only when the decision below allows
  - stop and report if a submission is already in review, never stacking a second one
- **`play` job** in `update.yml`, after `signed-android`, in a new `deliver-android` environment. It holds `PLAY_SERVICE_ACCOUNT_JSON`, a service account granted Release manager on this one app only. Steps:
  - download `tend-play-<build>` by artifact ID and check its digest
  - refuse if the version code already exists on any track
  - open an edit, upload the bundle, and set the internal track to this release with its notes, then commit
  - read the APKs Play generates and fail unless their certificate is `ANDROID_CERT_SHA256`, which proves Play signs with our key
  - the token is signed RS256 with `node:crypto`, the same way `testflight.ts` signs ES256, with no new dependency
- **Docs.** `docs/releasing.md` and `docs/phone-betas.md` get the new environments, keys and decisions. Their "No workflow sends it to Google Play" line goes away.

**Decisions for Brian**:

1. App Store submission: every tagged release (daily cut, daily review), or CD prepares the version and a manual `workflow_dispatch` submits it.
2. Play track: internal only from CD, with closed and production promoted by hand, or CD also promotes to closed testing once the 12-tester requirement is under way.
3. The review notes for Apple: the app does nothing until paired with a Mac or devbox running Tend. Do we give App Review a demo pairing (a devbox they can reach) or a video?

**Verify**:

- `bun test tooling/release/`, including new tests for the field limits, the version-name rule and the refusal of a reused version code.
- A rehearsal run with `workflow_dispatch` on the branch, as for every release gate (`update.yml`). It stops before submitting and before committing the Play edit.
- The next tag delivers the build to Play internal testing and to TestFlight's `Tend team` without a hand step. If decision 1 allows, the App Store version reaches "Waiting for Review".
