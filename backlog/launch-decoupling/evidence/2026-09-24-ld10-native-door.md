# LD-10 native-door Mac-off proof (local, 2026-09-24)

This proof belongs to the local `codex/ld10-trusted-native-shell` stack on
`ae520881`. It does not publish a machine door or lift D038's automatic setup
gate.

The opt-in fixture in `native/tend-shell/tests/home.ts --browser-acceptance`
uses real gateway and relay code, the production native `Held` and loopback
proxy, and Chromium. It pairs one nonextractable P-256 key at home, selects a
machine route on the same native origin, **stops the home**, reloads the
native-bundled shell, and opens the machine API with that key. The machine's
authored view arrives as `text/plain`; direct import in the key origin fails.
The view is imported in the trusted opaque frame, where its attempt to open
the phone's IndexedDB vault or the parent vault gets `SecurityError`. The
fixture then switches to another installation, returns to the machine,
reopens the native origin in a fresh browser, and reconnects after a machine
restart. The forged unauthenticated local API call returns 401.

To reproduce in an isolated checkout with the packages already in bun.lock:

```sh
bun install --frozen-lockfile --offline
bun run build:mobile
TEND_EMBED_MOBILE_APP_FOR_TESTS=1 CARGO_TARGET_DIR=<writable-cache> cargo test --manifest-path native/tend-shell/Cargo.toml --test interop --no-run
TEND_NATIVE_INTEROP_BINARY=<built-interop-test-binary> bun native/tend-shell/tests/home.ts --browser-acceptance
```

The run completed with `pairedOnce`, `nonextractable`, `cachedColdReopen`,
`machineRestart`, and `unrelatedInstallationIsolated` all true, and
`forgedLocalRequestStatus` 401. The native interop regression for the
machine's nonce audience, trusted asset boundary, and inert uppercase view
path passed with the same embedded app.

This is a local Chromium/native interop proof, not a signed APK or IPA and not
an automatic ordinary-machine enrollment test. Android and iOS Cargo checks
passed; full mobile packaging, the direct-browser D037 exception, and the
unbridged Desk/present/conversation exports remain release review work. The
automatic-door gate stays closed.
