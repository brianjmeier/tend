# Android launcher fixture (alpha.53)

This fixture builds a separate `dev.tend.qa.r<random>` debug APK from an immutable
source snapshot. It never invokes the release build scripts or writes their
artifacts. The build has a private Cargo target, a copy-on-write Cargo registry,
and a copy-on-write Gradle cache; Cargo and Gradle run offline. No packages are
installed. All files produced by the build stay under the fresh run directory.

After a signed Desktop bundle and source checkout have been reviewed together:

```sh
bun tooling/verification/android-ui/fixture.ts \
  --run /private/tmp/tend-android-qa-unique-run \
  --source /absolute/path/to/reviewed-checkout \
  --bundle /absolute/path/to/signed/Tend.app
```

The run directory must not exist. `fixture.json` binds the source hashes, QA
package, APK SHA-256, private relay endpoints, signed private-daemon report,
per-device assertions, and cleanup outcome. Stage logs, accessibility XML, and
screenshots remain there. The host relay listens on `127.0.0.1:<allocated>`;
the QA bootstrap contains the emulator's exact `10.0.2.2:<same-port>` alias.
The packaged daemon uses its own private state and Unix socket and connects to
that relay. This fixture never reads or writes `~/.config/tend/`.

The harness starts only `tend-phone` at `emulator-5580` and `tend-tablet` at
`emulator-5582`, sequentially. It refuses a serial already connected. Each AVD
starts with a private `-datadir`, read-only AVD access, and snapshot storage
disabled, so the existing AVD data is not saved over. It installs only the unique QA package, checks the launcher’s
Pairing code field and Scan button, enters a deliberately invalid code, and
checks the relay lookup refusal. It screenshots both states. It removes its
temporary XML and QA package, shuts down its owned emulator process, removes
its private emulator data directory, and stops
the private daemon and relay. Cleanup failures make the fixture fail.

**Proof limit:** This is native launcher and failed-code lookup QA, not full
Android pairing or Home/Settings QA. A typed code leads to a relay page at
`http://10.0.2.2`, which is not a secure WebCrypto origin. The production QR
has the host's seal fingerprint and opens a native sealed line whose page is
served from `127.0.0.1` on the device. Android has no supported incoming-URL
handoff for that QR, and the emulator cannot download the ML Kit decoder needed
by its scanner. The fixture does not patch around this trust boundary or mint
a phone key on the relay origin. A future full run needs a production supported
route that delivers the host minted sealed invitation into the Android app;
then native enrollment, Home, Settings, relaunch, and revocation can be asserted.

Fixture logic tests (no emulator or daemon):

```sh
bun test tooling/verification/android-ui/fixture.test.ts
bun run check-types
bun run check-deps
```
