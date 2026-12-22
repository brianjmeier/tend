ID: STORE-1
Status: in-review
Type: feature
Created: 2026-12-17
Project: stores

# Each tagged release reaches the App Store and Google Play from CD, with every store answer kept in the repository

**Why**: CD already signs and notarizes the Mac app, and uploads each iPhone build to TestFlight and waits for it to be processed. Everything after that was done by hand in the two consoles on 17 Dec: the encryption answer, the TestFlight group, the Play app record and its signing key. At that point no workflow sent the signed Android bundle (`tend-play-<build>`) anywhere, nothing prepared or submitted an App Store version, and the listing text, screenshots and review notes lived only in the consoles, where they cannot be reviewed or versioned like code.

**Done by hand once (not repeated by CD)**:

- App Store Connect: app record `Tend – Agent Gardens` (6847770979). Internal group `Tend team` with automatic distribution. The app seals with ML-KEM-768, X25519 and AES-GCM itself, all standard algorithms. France is left out of App Store availability. App Store Connect refuses encryption documentation for that case (it requires proprietary cryptography, or standard cryptography sold in France), so no export compliance code exists. Setting `ITSAppUsesNonExemptEncryption` true made 0.0.14 fail TestFlight upload with error 90592, so `Info.ios.plist` declares it false. The yearly self-classification report to BIS is filed outside Apple.
- Play Console: app `dev.tend.window` (4973547782624761638), English (US), free. On 17 Dec its app signing key was replaced with ours (`75:79:EA:76…`), using the manual `play-signing-key.yml` workflow and an upload in Play's "Change key". Play registered the same key as the upload key, so the bundle CD already signs is the one Play accepts.
- Still by hand, since neither store offers an API for it: Apple's App Privacy answers and EU trader status, and Play's app content forms (privacy policy, data safety, content rating, target audience, ads).

**Ruled on 22 December**:

1. Every signed release goes to App Review by itself, one at a time.
2. CD sends each Play build to the internal track, then to Alpha. Production is promoted by hand.
3. App Review gets the existing video, <https://tend.brianmeier.dev/phone/review.mp4>, not a demo pairing. The review contact stays out of the repository.

**On main**: the shared App Store Connect client, and `app-store.yml`, which takes one release at a time to App Review every three hours. The encryption answer needs no step (see `Info.ios.plist` above), and there was no 1.0 placeholder to rename.

**Built, waiting for review**:

- **Screenshot placement.** CD waits up to four minutes for Apple to confirm where the screenshots stand, then stops with every state Apple returned and its count. The run of 0.0.19 (50957590900) stopped here without saying what Apple answered.
- **Screenshots by checksum.** They live in `native/store/ios/screenshots/<display>/` and are sent only when their checksums change.
- **Listing as files.** `native/store/ios/en-US/` and `native/store/android/en-US/`, each field held to the store's limit. A missing file sends nothing. CD sets the App Store's fields that differ; it does not send Play's texts. Release notes stay in `tooling/release/app-store-notes.json`, shared by both stores and held to Play's 500 characters.
- **Review notes** come from `native/store/ios/review-notes.txt`. CD never reads or sends the contact, and stops when a version has no App Review details.
- **The `play` job** in `mobile-release.yml`, after `signed-android`, in the `deliver-android` environment. It stays off until the variable `TEND_PLAY_DELIVERY` is `check` or `on`. It refuses a version code Play already holds, commits to the internal track, checks that Play's own APKs carry `ANDROID_CERT_SHA256`, then commits to Alpha. It never cancels a review that is under way. The service account needs two permissions, View app information and Release apps to testing tracks, so production cannot be promoted with it.
- **Docs.** `docs/releasing.md` and `docs/phone-betas.md`.

**Left for the person**:

1. Read the first `app-store.yml` run on main after this lands. Either the newest release that reached TestFlight is submitted, or the error names the state Apple returned. A state Apple does not document needs a decision, then a line in `placementStates` (`tooling/app-store/screenshots.ts`).
2. Copy the approved listing text and review notes, with the video's link, from the consoles into the files named in `docs/releasing.md`.
3. Set up Play as `docs/phone-betas.md` says: the service account, the environment and its secret, then `TEND_PLAY_DELIVERY` as `check` for one tag, then `on`.

**Landing**: a tag cut before this lands can no longer be released from main, so land it between cuts and cut a new version. Pull request #190 also edits `phone-beta.yml`, and in its Candidate mode encrypts the bundle, which the `play` job could not read.

**Verify**: one tag reaches Play's internal track and Alpha, and TestFlight's `Tend team`, with no hand step, and its App Store version reaches "Waiting for Review". `bun test tooling/release tooling/app-store` covers the rest against invented stores.
