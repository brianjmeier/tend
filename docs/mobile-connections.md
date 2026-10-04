# Mobile connections

The mobile connection has three independent facts. A successful check of one
does not prove the others.

| Fact | Owner | Meaning |
| --- | --- | --- |
| Selected destination | Bundled launcher | The exact daemon page or sealed connection to reopen. |
| Pairing authority | Installation gateway | The endpoint that accepts a pairing code and enrols a device. |
| Device grant | Authenticating daemon | The public key this daemon accepts when the phone proves possession of its private key. |

`/h/<home>/pipe` is the sealed route to the installation gateway. A code lookup
names this pairing authority. `/i/<installation>/m/<machine>/pipe` addresses one
machine route; it is
not an obsolete spelling of `/h/`. Changing between them changes which daemon
serves the phone and therefore which stations it sees. Relay page URLs return
installation guidance only; they cannot carry plaintext app or API requests.
A machine route without a seal key refuses a pipe rather than falling back to
plaintext. Direct LAN pages and the bundled launcher remain separate paths.

Under [D037 and D038](decisions.md#d037--the-sole-pre-product-install-may-use-a-maintenance-bootstrap),
the existing maintenance devbox serves its own phone app and authenticates
existing public device grants. It refuses pairing. Pairing a new key with the
installation does not automatically add that key to this devbox. Automatic
grant synchronization and an installation-wide phone surface remain outside
this maintenance path.

On a native phone selecting a sealed machine line, the local door now serves
the mobile shell and its static assets from the native build. The mobile
release builds those assets before packaging Android and iOS; a native build
without them refuses the page. Only plain `/v1/` API paths go to the selected
machine. An exact `/v1/views/<station>/<fingerprint>` response is retyped as
inert text at the native door and imported only in a sandboxed, opaque-origin
frame. The trusted frame carries its own React, kit runtime and design-system
sheet. It imports a bundle once per href and updates draw/session props without
remounting the component. Its only parent message is a bounded action on that
same station. Direct browser access to the maintenance machine remains the
D037 exception described above. This native
shell step does not lift D038's automatic multi-machine gate.

The bridge boundary is in `packages/renderer/src/stations/isolated-view-bridge.ts`:
an iframe with exactly `sandbox="allow-scripts"` gets a private `MessagePort`
whose parent accepts only bounded actions for the current station. A browser
proof (`TEND_LD10_BROWSER_PROOF=1 bun test
tooling/verification/ld10-opaque-view.browser.test.ts`) shows that such a
frame has an opaque origin and cannot open the phone's IndexedDB key or reach
the parent's vault. The browser proof also imports a malicious authored module
through the built frame runtime and observes the same isolation. The protocol
test proves that a request to sign for the home or a peer is not a message the
parent accepts. `RegionView` uses this frame for native machine selection;
its parent loader refuses a bundle import. Authored `Desk`, `present`, and
conversation exports remain on the generic fallback: those surfaces need
separate bounded projections before their code may run. No compiled view source
is imported in the key origin.
If an isolated region fails while the machine is away, its fallback offers
**Retry view**. A person can use it after reconnecting even when the last
snapshot revision is unchanged; a newer snapshot also retries once. Neither
path polls or starts a timed retry loop.

## Code ownership

- `apps/mobile/bootstrap/pair-url.js` parses addresses, invitations and native
  incoming URLs. It does not select or persist a connection.
- `apps/mobile/bootstrap/connection-model.js` distinguishes machine, pairing
  authority, direct gateway and sealed destinations. Its store is the sole
  owner of the existing `tend.address` and `tend.line` keys. Remembering one
  replaces the other; pairing fragments are transient.
- `apps/mobile/bootstrap/launcher.js` owns the form, lookup, opening, retry and
  camera lifecycle. Ordinary startup reopens the exact saved destination.
  New pairing scans a QR with a trusted seal fingerprint; typed-code entry is
  absent. Old native code handoffs open the QR camera instead of lookup. An
  incoming trusted machine URL selects that exact machine without pairing.
- `apps/mobile/web/src/native-pairing.ts` adapts code entry and scanning to the
  bundled launcher. The served React form does not send a code to its current
  machine route when running in the native shell.
- `native/tend-shell/src/mobile.rs` owns the temporary `PairingHandoff`:
  the return URL and `PairingDraft`. The launcher alone can grant a selected
  origin permission to request this handoff. That native IPC permission is
  unrelated to a daemon's device grant.

The launcher and native `pairing_draft` command ship together. The served phone
UI is a separate daemon artifact and must also be updated to use native code
handoff; installing a shell alone does not update that UI.

## Failure diagnosis

Read the saved destination before changing it. A responsive pairing authority
does not prove that the intended machine is selected. A responsive machine
does not prove that it accepts this device's current key. A machine session
refusal calls for checking its public grant, not rewriting its destination or
trying `/v1/pair` there.

A key-holding phone's session proof names its audience: the route the native
door pinned (`home` or the machine route id) and that route's seal, which the
door stamps as `tend-line-audience` on the session nonce's answer (D038,
amended by LD-10a). A gateway refuses a proof naming another route or seal
with `session-refused`, and a machine route refuses a device secret the same
way. `session-proof-outdated` means the phone's Tend app predates the
audience: update the app; the key and the pairing stand. Nothing a machine
route serves stays in the webview's HTTP cache. Audience binding alone did
not isolate a compromised machine; the native trusted shell and opaque region
frame now close its executable page and region paths for native selection.
The direct-browser maintenance route and unbridged authored Desk, present and
conversation exports remain outside that proof. D038 still forbids automatic
setup from installing a machine phone door until the Mac-off native-door path
and those remaining surfaces pass end-to-end security review.

Lookup has an eight-second deadline spanning response headers and body;
page probing has a three-second deadline; native handoff preparation has an
eight-second deadline. Navigation reports an error after fifteen seconds if
the launcher has not departed. Retry remains available after these failures.

## Connection states and heartbeats

Every line a phone or a home keeps reports one of the named states in
`packages/protocol/src/connection-state.ts` (mirrored in
`native/tend-shell/src/connection/state.rs`): `connected`,
`heartbeat-missed{missed, of}`, `reconnecting{attempt}`,
`reconnect-failed{attempt, reason}`, `exhausted{attempts}` and
`daemon-not-running`. The sealed line's `line_state` command answers it to
the launcher; the home link's `connection` rides `HomeLinkStatus` to the
desk; a remote machine's rides the `reconnecting` frame's detail.

The heartbeat numbers are one policy: a probe every 5 s, dead at 4 misses,
never one. The sealed line's writer task pings on that cadence and ends the
line (`4408`) at the fourth unanswered ping — once the home has answered a
ping at least once, or once a request on the line has timed out since the
home last spoke, so a hop that swallows pings but answers requests is left
alone and a roam inside the first interval still redials; an SSH master carries
`ServerAliveInterval=5` and `ServerAliveCountMax=4`. The home link keeps its
thirty-second probe (the relay bills each wake) but tolerates the same count
of late pongs, and the relay's own silence bound is a minute. The desktop's
`settings.json` may name `heartbeat: { intervalMs, missesBeforeDead }`
(1–60 s, 2–20 misses); it rides the daemon's argv and is kept across saves
from the settings form.

Every wait on a peer has a deadline: a request's response head is given
thirty seconds by the relay and by the sealed line (two hours and a minute
for the parked `sessions.await`; for `machines.upload`, thirty plus sixty
seconds and two per MiB of the body, the budget the home itself forwards the
upload under), after which the phone hears `504` and the
home is told to stop; a body silent for five minutes is ended; a socket that
opens and never greets is refused after fifteen seconds. A `502` still means
the home is not on the line at all.

A reconnect restarts a stream from a whole snapshot: the board stream and
the conversation stream open again with a new `hello` and one complete
snapshot, and nothing that was missed while the line was down is replayed.
Redial ladders start over — from the first rung, at once — when the desktop
shell reports a wake from sleep (the wall clock outrunning the monotonic one,
which stops while the machine sleeps) or a network-path change
(`connections.rearm`).
