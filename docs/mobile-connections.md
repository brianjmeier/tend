# Mobile connections

The mobile connection has three independent facts. A successful check of one
does not prove the others.

| Fact | Owner | Meaning |
| --- | --- | --- |
| Pinned installation | Native connection owner | The saved home plus its home-authored machine catalog, mounted together. |
| Pairing authority | Trusted installation gateway | The endpoint that mints the QR and accepts its short-lived, one-use secret to enrol a device. |
| Device grant | Home authority and each authenticating daemon | The home-issued public-key revision that a machine has durably acknowledged. |

`/r/<route>/pipe` is the sealed route to one endpoint, HOME or a machine. The
QR from the installed Mac or Linux computer names and pins the HOME route; the
relay does not look up typed codes. Each machine reports its own route, which
the Mac records; a machine route is not an obsolete spelling of HOME's. The
native app opens HOME and the enrolled machine routes together: the shared
installation view merges their owned snapshots, and the same shared ownership
rules used by daemon routing address reads and writes to the owning daemon. The
Mac remains the pairing authority; mobile machine reads do not pass through it.
Relay page URLs return install-the-app guidance only; they cannot carry app or
API requests. A route without a seal key refuses a pipe rather than falling back
to plaintext.

[D038](decisions.md#d038--the-maintenance-machine-serves-a-phone-door-but-never-pairing-authority)
keeps pairing authority with the trusted installation: a machine route serves
API data only and refuses pairing. Managed setup enrolls only after a committed
station activation, synchronizes the home's public device grants, proves the
machine's own route key hashes to the route the Mac recorded, and publishes the
pinned route only after the exact durable grant acknowledgment. Revocation
remains pending for an unreachable machine until it acknowledges the replacement
revision. [D050](decisions.md#d050--one-door-the-sealed-channel-through-a-route-relay)
replaces D037's maintenance bootstrap: machines re-enroll through the ordinary
SSH activation.

On every native HOME and machine line, the local door serves the mobile shell
and its static assets from the native build. The mobile release builds those
assets before packaging Android and iOS; a native build without them refuses
the page. Only plain `/v1/` API paths go to the selected machine. An exact
`/v1/views/<station>/<fingerprint>` response is retyped as inert text at the
native door and imported only in a sandboxed, opaque-origin frame. The trusted
frame carries its own React, kit runtime and design-system sheet. It imports a
bundle once per href and updates draw/session props without remounting the
component. Its only parent message is a bounded action on that same station.
The bundle is bounded at 4 MiB; the draw and session props are not, because
they are data the parent already accepted and the view may read, and a
station's draw and boards have no smaller cap. A bundle over the bound says
how large it is and offers no retry, since only a smaller view helps.
D038's release gate requires integrated normal enrollment, sync/revoke, Mac-off
behavior, authored isolation, and review with the actual signed mobile packages;
local proofs alone do not lift it.

The app and its one device-key vault keep one stable native origin. Every owner
has an independent API-only loopback listener, addressed by a destination hash
and restricted to the exact trusted app origin. These listeners serve no app
code or key storage. Separate HTTP pools prevent persistent board/conversation
streams from starving reads and actions; adding a peer preserves existing
listeners, streams and native cookie jars. Opaque frames cannot read these API
answers. The native boundary also drops gateway headers that could clear
browser cookies/storage or install origin-wide browser policy.

Android's locked Wry adapter previously discarded the existing main-frame-only
flag while registering document-start scripts and in its HTML fallback. The
reviewed source preparation now preserves that flag: Tauri's standard bridge
and invoke key are installed only in the top frame, while scripts explicitly
meant for all frames keep their original behavior. This keeps the one existing
Tauri authority mechanism. Browser script tests are accompanied by a required
signed Android test of opaque-frame native-command refusal before release.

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
- `apps/mobile/bootstrap/connection-model.js` distinguishes the pairing
  authority from the sealed destinations. It owns the launcher's `tend.address`
  and `tend.line` keys; pairing fragments are transient. The native connection
  store owns the pinned HOME route and verified machine catalog.
- `apps/mobile/bootstrap/launcher.js` owns QR scanning, opening, retry and
  camera lifecycle. Ordinary startup resumes the saved home even when offline;
  the bundled reader then mounts its verified peer catalog.
  Scanning selects the pinned home named by that full QR. An incoming machine
  URL selects that exact machine without performing pairing.
- `apps/mobile/web/src/native-pairing.ts` adapts QR scanning to the bundled
  launcher. The bundled form does not ask a relay page or machine route to look
  up a typed code.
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
Unbridged authored Desk, present and conversation exports remain outside that
proof and use the generic fallback. D038 requires signed-package review before
automatic machine doors ship: Mac-off reading, grant revocation, and every
executed authored surface must pass the integrated security checks.

Lookup has an eight-second deadline spanning response headers and body;
page probing has a three-second deadline; native handoff preparation has an
eight-second deadline. Navigation reports an error after fifteen seconds if
the launcher has not departed. Retry remains available after these failures.

## Admission and flow control on a pipe

A pipe earns its place twice. The sealed door closes a pipe that has not
sealed within ten seconds (`SEAL_OPEN_DEADLINE_MS`), and a sealed pipe that
has not opened an authenticated device session within thirty seconds of its
seal (`SEAL_ADMISSION_DEADLINE_MS`); both close `4408`. An authenticated
session is a `/v1/session` the gateway opens or a request it accepts under a
live session cookie; health, a nonce or a refused proof do not count. At that
first session the endpoint tells the relay `pipe-admitted`. The relay keeps at
most eight pipes per route that are not admitted (`ROUTE_UNADMITTED_PIPES`) —
a newer one makes the oldest give way (`4429`) and an admitted pipe never
does — so sockets that seal and never sign in cannot lock a paired phone out.

The relay bounds each pipe's backlog in bytes, both ways, because a Worker's
socket reports none. The phone's line acknowledges every 64 KiB it reads
(`ROUTE_PIPE_ACK_BYTES`) with an `{"t":"ack","bytes":n}` text frame on its
pipe, which the relay forwards to the endpoint as `pipe-ack`; the endpoint
acknowledges what it reads from the phone with its own `pipe-ack`. A pipe
whose unacknowledged bytes either way pass `ROUTE_PIPE_BACKLOG_BOUND` (two
request frames) is closed `4413`. The endpoint counts what the phone has not
acknowledged as held, so its answers pause at the sealed door's 4 MiB ceiling
long before the relay's bound. A relay that predates these controls refuses
them as malformed, so the relay cannot be rolled back past them.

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
for the parked `sessions.await`; for `machines.upload.append`, thirty plus sixty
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
