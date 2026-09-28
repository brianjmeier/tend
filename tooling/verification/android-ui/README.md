# Android launcher fixture (alpha.53)

This fixture builds a separate `dev.tend.qa.r<random>` debug APK from an immutable
source snapshot. It never invokes the release build scripts or writes their
artifacts. The build has a private Cargo target, a copy-on-write Cargo registry,
and a copy-on-write Gradle cache; Cargo and Gradle run offline. No packages are
installed. Build outputs are directed under the fresh run directory. The
snapshot's `node_modules` is a symlink to the reviewed checkout's existing
dependencies; this fixture does not copy or hash their contents.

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
screenshots remain there. The host relay listens on `127.0.0.1:<allocated>`.
A separate loopback lookup door forwards only `/pair-lookup` to it and records
response status, never the code. The QA bootstrap contains the emulator's exact
`10.0.2.2:<lookup-port>` alias. The APK check verifies that the compiled native
library embeds the exact prepared launcher and that its Tauri config names the
QA bootstrap. The packaged daemon uses its own private state and Unix socket
and connects to the relay. This fixture never reads or writes `~/.config/tend/`.

The harness starts only `tend-phone` at `emulator-5580` and `tend-tablet` at
`emulator-5582`, sequentially. It refuses a serial already connected. Each AVD
starts with a private `-datadir`, read-only AVD access, and snapshot storage
disabled, so the existing AVD data is not saved over. It installs only the
unique QA package, checks the launcher's Pairing code field and Scan button,
enters a deliberately invalid code, and requires one observed 404 at the
private lookup door. It screenshots both states. It removes its temporary XML
and QA package, shuts down its owned emulator process, removes its private
emulator data directory, and stops the private daemon and relay. Before each
cleanup ADB operation it checks the owned child PID, listening console port,
explicit serial, and AVD name. Ownership loss skips that operation and fails
the fixture; cleanup failures and skips remain in `fixture.json`.
The same ownership gate runs when the serial first appears and immediately
before install, launch, code input, and UI dumps. Launcher and refusal checks
inspect only XML nodes whose `package` is the exact QA package; a foreign app's
controls cannot satisfy them. Future device reports retain each UI dump's exit
code and whether its XML passed validation.

**Proof limit:** This is native launcher and failed-code lookup QA, not full
Android pairing or Home/Settings QA. A valid typed code on a raw emulator relay
route would lead to a page at `http://10.0.2.2`, which is not a secure
WebCrypto origin. The production QR
has the host's seal fingerprint and opens a native sealed line whose page is
served from `127.0.0.1` on the device. Android has no supported incoming-URL
handoff for that QR, and the emulator cannot download the ML Kit decoder needed
by its scanner. The fixture does not patch around this trust boundary or mint
a phone key on the relay origin. A future full run needs a production supported
route that delivers the host minted sealed invitation into the Android app;
then native enrollment, Home, Settings, relaunch, and revocation can be asserted.

## Observed alpha.53 run

`/private/tmp/tend-alpha53-android-native-20260928d` passed on the Pixel 7
phone and Pixel Tablet AVDs against reviewed source
`b00a536469e6cfd76df1542a2e78d8b85577d677` and the signed Desktop
preview bundle. The QA APK SHA-256 was
`40a85986753cc370ce55cb5a595e38d2bfc241ae71b5396f5ee51fb717575211`.
Each device showed the launcher and invalid-code refusal, with one observed
private lookup 404 and two screenshots. The four screenshots were inspected.
Both QA packages were uninstalled, both owned AVDs shut down, their private
data directories were removed, and the daemon reported no leftover endpoints;
`adb devices` was empty afterward. The run did not pair a device.

Android's UIAutomator tree exposed the launcher's input as an unlabeled
`EditText` even though the HTML sets `aria-label="Pairing code"`. The fixture
identifies it using the visible instruction, EditText, and Scan button; this
native accessibility observation needs separate evaluation. On one boot,
`uiautomator dump` returned 137 after reporting the XML write. The harness
accepts only that exact completed-write marker and still verifies emulator
ownership, parses the retrieved XML, checks the QA package, and asserts the
expected UI before passing.
The retained run predates the later node-scoping and mutation-gate hardening;
its saved phone and tablet XML was rechecked with both updated assertions.

Fixture logic tests (no emulator or daemon):

```sh
bun test tooling/verification/android-ui/fixture.test.ts
bun run check-types
bun run check-deps
```
