# Tend architecture and product decisions

This is the living decision record for the direct phone-to-devbox arc. A
decision lands here before the code that depends on it. Each entry records the
observable product consequence, alternatives, and the tests that prove the
decision was implemented.

## System boundary

### Before

```mermaid
flowchart LR
  Phone -->|HTTPS| Relay
  Relay -->|outbound home link| Mac[Mac reading daemon]
  Mac -->|SSH-forwarded Tend wire| Devbox[Devbox hosting daemon]
  Devbox --> Contexts[Devbox-owned contexts]
```

The phone loses every devbox context when the Mac is unavailable because the
Mac is the relay home and the only reading daemon.

### Target

```mermaid
flowchart LR
  Phone -->|HTTPS| Relay
  Relay -->|machine link| Mac[Mac daemon]
  Relay -->|machine link| DevboxA[Devbox A daemon]
  Relay -->|machine link| DevboxB[Devbox B daemon]
  Mac --> Local[Mac-owned contexts]
  DevboxA --> RemoteA[Devbox A contexts]
  DevboxB --> RemoteB[Devbox B contexts]
```

Context placement determines routing. A local context is served directly by
the Mac; a remote context is served directly by its devbox. The phone
federates those independently available machine sources into one installation
view. The phone-to-devbox path contains no Mac hop, and adding a remote context
does not move or disable the Mac endpoint.

### Local-only compatibility

```mermaid
flowchart LR
  Phone -->|HTTPS| Relay
  Relay -->|outbound home link| Mac[Mac reading daemon + phone home]
  Mac --> Local[Mac-owned contexts]
```

With no remote contexts, the installation has one machine endpoint and is
observationally the existing A path. No remote enrollment, account, machine
switcher, or additional relay connection appears.

## D001 — Extend the existing hosting daemon; do not create a second reader

**Status:** Accepted on 2026-08-31; refined by D021 on 2026-09-01.

**Decision:** A selected remote hosting daemon gains an explicit `phone home`
capability. It serves its own writer snapshot, local procedures, views, and
conversations through the existing phone gateway and outbound relay link. It
does not become a second discovery/merge coordinator.

**Product consequence:** While the Mac is unavailable, the phone can read and
operate contexts owned by the selected devbox. Mac-local contexts are honestly
unavailable and are not synthesized or queued.

**Why:** The remote daemon already owns those contexts, sessions, procedures,
and durable invocation answers. Adding another full reading daemon would give
two coordinators authority over the same hosting state and create split-brain
risk.

**Alternatives rejected:**

- Keep the Mac as proxy: fails the asleep/offline constraint.
- Start an independent reading daemon on the devbox: duplicates discovery and
  ownership.
- Move all Tend state to a new cloud runtime now: much wider than the critical
  reach.

**Behavioral proof required:** A real remote daemon with an activated context
must answer a paired phone's board stream and a context/session operation when
no local reading daemon exists.

## D002 — Zero inbound networking on the devbox

**Status:** Accepted on 2026-08-31.

**Decision:** The devbox dials the hosted relay over outbound WSS. The phone
uses HTTPS to the relay. Tend opens no public devbox listener and does not
require Tailscale for steady-state phone access.

**Product consequence:** Tailscale, SSH, or a cloud console may be used for
initial installation and recovery, but is not in the phone's runtime path.

**Alternatives rejected:** A public inbound port and a required tailnet both
add setup and network custody that the existing relay already avoids.

**Behavioral proof required:** The relay integration test must carry a phone
request over the devbox's outbound home socket; a direct public listener is not
part of the fixture.

## D003 — One active phone home owns one home identity

**Status:** Superseded by D021 on 2026-09-01.

**Decision:** Activating a devbox as phone home moves the existing home
identity and paired-device ledger to it and disables the Mac's home link before
the devbox link becomes authoritative. The identity is never copied into two
simultaneously active homes.

**Product consequence:** Existing paired phones silently prove the same device
key after cutover; no rescan or account login is required. Explicit revocation
continues to unpair the device.

**Why:** Reusing the identity preserves the stable relay URL and device public
keys. Single active ownership prevents two daemons from replacing each other on
the relay or accepting divergent revocations.

**Unsafe shortcut rejected:** Letting both daemons race with the same home id
and secret.

**Behavioral proof required:** Cutover preserves an enrolled device, the old
home stops answering, the new home accepts a fresh session proof, and rollback
never leaves two active links.

## D004 — Device keys, not an account login

**Status:** Accepted on 2026-08-31.

**Decision:** The existing non-extractable P-256 phone key remains the user
credential. The selected devbox stores the public key/device record and the
relay-home secret in its private Tend state.

**Product consequence:** Pair once remains the normal experience. Login can be
added later for account recovery or multi-user sharing, but is not required for
this reachability path.

**Behavioral proof required:** The migrated device can renew after daemon
restart; an unknown, revoked, or wrongly signed device cannot.

## D005 — Offline is stale/read-only, never fake success

**Status:** Accepted on 2026-08-31.

**Decision:** If the selected devbox is unavailable, the phone keeps the last
rendered snapshot marked unavailable and retries. Mutating verbs are not
reported successful or silently queued while no owning daemon can durably
commit their invocation answer.

**Behavioral proof required:** A dropped home preserves the rendered snapshot,
shows reconnecting state, and resumes without pairing when the same home
returns.

## D006 — A remains the default; B is an additive opt-in

**Status:** Superseded by D021 on 2026-09-01.

**Decision:** Absence of an explicit remote phone-home selection preserves the
current Mac-owned gateway, relay identity, pairing, board, and procedure
behavior. Selecting a remote phone home changes only that configured Tend
installation. The implementation must not infer a phone home merely because a
remote context exists.

**Product consequence:** Tend Mobile continues to work for users who never use
a remote desktop. They receive A: persistent Mac daemon lifecycle, remembered
pairing, stale/read-only reconnect state, and automatic recovery. B adds the
zero-Mac devbox path only after an explicit selection.

**Alternatives rejected:** Automatically promoting the first or only remote
machine; making remote hosting a prerequisite; changing the default home during
upgrade.

**Behavioral proof required:** Existing local-daemon phone integration tests
remain unchanged and green, plus a real sidecar regression proves that omitting
the new selection creates the same local gateway behavior and no remote gateway
behavior as before.

## D007 — Phone-home placement is an explicit capability

**Status:** Superseded by D021 on 2026-09-01.

**Decision:** Daemon identity and phone-home placement are separate concerns.
The placement has three values: `local-and-relay`, `relay-only`, and `off`.
With no explicit selection, a local reading daemon remains
`local-and-relay` and every remote hosting daemon remains `off`. Selecting a
remote home makes that hosting daemon `relay-only` and makes the Mac reader
`off` only as part of the fenced cutover in D011.

| Daemon | No remote selected | This devbox selected |
| --- | --- | --- |
| Mac reading daemon | `local-and-relay` | `off` after cutover commits |
| Remote hosting daemon | `off` | `relay-only` |

`relay-only` answers the existing daemon arm in process and dials the relay.
It does not call the listener boundary, including on loopback.
It also refuses to start without the identity staged by D011; only the
default Mac placement may mint a first-run home identity.

**Why:** `machineId === "local"` currently conflates reading/merge authority,
discovery ownership, and phone reachability. Only reachability moves; the
devbox remains a hosting daemon with its canonical machine id.

**Behavioral proof required:** The default real-process relay
characterization stays green, and a relay-only gateway test proves outbound
requests work while a listener that would fail the test is never called.

## D008 — Remote deployment procedures remain desktop-only

**Status:** Accepted on 2026-09-01.

**Decision:** `host.sync` and `host.activate` are private control-plane
procedures. A paired phone cannot call them even when the hosting daemon also
owns the phone home. The Mac's authenticated SSH-forwarded Unix-socket path can
continue to call them.

**Why:** Paired phones are users for ordinary verbs, but these procedures can
replace and activate executable context bytes. Exposing them through the
phone gateway would turn a mobile credential into deployment authority.

**Behavioral proof required:** The same real hosting daemon refuses both
procedures through a paired gateway request and accepts them through its Unix
socket.

## D009 — A selected devbox home is durable beyond SSH and reboot

**Status:** Accepted on 2026-09-01.

**Decision:** Before B can activate, its gateway, hosted-context, writer, and
supervision state move out of `/tmp` into a private persistent directory. A
platform-native user service owns the daemon and starts without a Mac SSH
session; on Linux this is a user systemd service whose ability to run without
an interactive login is verified before cutover. Selection fails safely when
the host cannot provide that lifecycle.

**Why:** The current `nohup` process survives an SSH disconnect but not a
devbox reboot, process crash, or loss of `/tmp`. That does not satisfy the
no-Mac runtime contract.

**Behavioral proof required:** Killing and restarting the service, then
reboot-level service re-entry in a disposable integration environment, keeps
the same home URL, device enrollment, and hosted state without a Mac
connection.

## D010 — The relay durably fences home ownership

**Status:** Accepted on 2026-09-01.

**Decision:** B does not rely on WebSocket replacement as an ownership
protocol. The relay durably binds a home id to a secret digest and ownership
generation. Registration or rotation occurs while the current owner is
authenticated; a stale generation or secret remains refused after disconnect,
hibernation, and relay restart.

**Why:** Today the relay forgets the secret when a socket disconnects, so any
secret can claim that known id later. Copying one identity to a devbox without
a durable fence would let a waking Mac displace it and would make revocation
state ambiguous.

**Behavioral proof required:** A wrong or superseded owner cannot claim the
home after each relay lifecycle boundary, while the rotated owner can.

## D011 — Home transfer is a recoverable fenced transaction

**Status:** Superseded by D021 on 2026-09-01.

**Decision:** Remote selection stages the private identity/device bundle on
the devbox while disabled, records transfer-pending on the Mac, fences and
disconnects the Mac owner, activates and verifies the devbox through the
public relay, then commits the Mac as delegated. Every phase is durable and
idempotent. Rollback performs the inverse with the same identity and device
records.

**Product consequence:** Existing paired phones keep their URL and device key,
but there is never a deliberate interval with two authoritative homes. A
failed staging or readiness check leaves A operating on the Mac.

**Behavioral proof required:** Interrupt and restart after every phase; each
recovery and rollback exposes exactly one relay owner and preserves a paired
device.

## D012 — Stale phone state is memory-only and interaction-inert

**Status:** Accepted on 2026-09-01.

**Decision:** A keeps the last good snapshot in memory across transient stream
loss, renders it behind an explicit reconnecting/unavailable state, and
disables every mutation until a live snapshot returns. It does not persist
board contents on the phone in this arc.

**Why:** Retention without disabling controls invites actions that cannot be
committed; persistence would introduce a separate at-rest data decision.

**Behavioral proof required:** A user sees the last board and reconnect state,
cannot dispatch an action while stale, and can act again after automatic
recovery without pairing.

## D013 — The installed Mac daemon, not the app shell, owns continuity

**Status:** Accepted on 2026-09-01.

**Decision:** Once the LaunchAgent is installed and loaded, quitting the Tend
desktop shell does not shut its daemon down. The service is kept alive and
restarted after failure; installation loads it immediately rather than waiting
for a later login. Daemon ownership begins `unknown` and becomes
`launch-agent` only after launchd reports the job loaded. A new job must first
be installed and bootstrapped; an already-loaded job remains `launch-agent`
owned if refreshing its on-disk definition fails. The failed refresh is not
allowed to relabel a live launchd-owned process as shell-owned. When no loaded
job is verified, ownership becomes `shell`. `unknown` and `launch-agent` are
preserved during shell exit; only a `shell` daemon is retired. Direct
development children remain explicitly supervised and shut down with their
parent.

The desired plist and the last definition Tend proved loaded are separate
durable facts. An unchanged desired plist skips a restart only when its applied
marker also matches. If an existing job cannot be booted out, Tend preserves
its launchd ownership but leaves the marker stale so a later bootstrap retries
the update.

Settings persistence, LaunchAgent refresh, coordinator ownership selection,
and shell exit run under one process-local lifecycle transaction. Exit marks
the gate closed before waiting for an in-flight transaction, then shuts down
against its final owner. Bootstrap or settings work queued after exit is
rejected. Concurrent commands cannot interleave those phases, let an older
configuration overwrite the newer owner decision, or retire a service in the
activation-to-adoption gap.

**Fallback:** A failed LaunchAgent activation preserves today's direct-spawn
behavior for that app run. Writing a plist alone is not evidence that macOS
owns the daemon.

**Behavioral proof required:** A lifecycle test proves shell exit preserves a
service-owned daemon, and a gated disposable macOS integration proves initial
load plus restart after process death.

## D014 — A settings save distinguishes durable intent from service application

**Status:** Accepted on 2026-09-01.

**Decision:** `native_settings_update` writes the desired settings durably, then
refreshes the selected daemon owner inside the same lifecycle transaction. It
returns success only when that owner is available and a LaunchAgent definition,
when used, is the definition Tend proved applied. A failed application returns
an error but leaves the desired settings durable so the next serialized
bootstrap or save can retry it.

**Why:** Reporting a settings save as successful while launchd is known to be
running stale arguments makes the UI and daemon disagree. Rolling ownership
back to the shell would be worse because it can create or retire the wrong
process.

**Behavioral proof required:** A refused reload reports `active-stale`, keeps
launchd ownership, and a later identical attempt reloads the desired definition
instead of treating the written plist as already applied.

## D015 — Legacy A enrolls generation zero without an account

**Status:** Accepted on 2026-09-01.

**Decision:** A generation-less home authentication frame remains valid for an
unfenced home. The relay atomically binds that first accepted secret digest as
generation zero. Once bound, the same legacy client may reconnect only with the
same secret; a different secret remains refused after the owner disconnects or
the relay restarts. B is not allowed to cut over until the authenticated owner
has rotated the fence to a non-legacy generation.

**Why:** Existing home ids and secrets were minted independently, so an empty
relay has no cryptographic fact with which to distinguish their historical
owner. Preserving A without forcing every existing user through an account or a
new QR scan therefore requires one bounded trust-on-first-use enrollment. The
home id is a random, non-enumerable routing id, but anyone who already learned
an unfenced URL could still race that first claim.

**Rollout consequence:** This bootstrap is a migration mechanism, not permission
for unbounded anonymous durable registrations. Before enforcing fences on the
shared hosted relay, rollout must seed connected A homes and provide bounded
admission plus an explicit recovery path for an offline legacy home. If an
accountless recovery cannot authenticate the historical owner, that recovery
may require login rather than silently resetting the fence.

**Compatibility consequence:** The current A auth frame and first connection
remain unchanged. Remote contexts and B selection have no role in enrollment.

**Behavioral proof required:** An unchanged legacy A authenticates and serves a
phone request, disconnects, then rejects a different secret and accepts its
original secret. The same result must survive a relay restart before D010 is
complete; concurrent first claims must produce exactly one durable owner.

## D016 — Bun persists relay fences in an explicit private SQLite registry

**Status:** Accepted on 2026-09-01.

**Decision:** The Bun relay's durable fence adapter uses one SQLite database at
an explicitly configured path. Opening a new registry creates an owner-only
regular file and a versioned schema. `authenticateOrRegister` arbitrates the
first claim in one immediate transaction. An existing corrupt, unreadable,
unsafe, or unknown-version registry fails closed and is never deleted,
truncated, or replaced with an empty authority.

A version-matching registry is still untrusted input: it is accepted only when
SQLite's integrity check passes and the objects targeting `home_fences` are
exactly Tend's canonical table plus SQLite's implicit primary-key index.
Triggers, explicit indexes, and structurally compatible substitute tables fail
closed. This keeps the persisted authority's actual write behavior inside the
reviewed contract; unrelated registry objects are outside that lookup and write
path.

The adapter is opt-in until D015's bounded hosted admission and recovery gate
is resolved. Omitting the path retains the current live-socket-only relay. A
configured deployment owns the adapter's lifecycle and closes it only after the
relay has stopped.

The registry uses rollback-journal `DELETE` mode with `synchronous=EXTRA`.
`EXTRA` is required here because the fence's last committed first-owner claim
must survive power loss; in rollback mode, `FULL` can lose that transaction
when the journal unlink's directory entry has not reached durable storage.

**Deployment constraint:** The first hosted deployment runs exactly one active
Bun relay core/process with one private mounted volume. Merely placing multiple
relay processes on the same machine is not supported: SQLite serializes fence
writes, but an already-routed socket in another process would need shared
invalidation or per-route fence revalidation before it could be made stale.
Scaling to multiple active processes or machines therefore requires that extra
coordination plus a suitable transactional authority; copying or independently
mounting registry files is not supported.

**Why:** A JSON rewrite needs a separate inter-process lock, crash-safe replace,
directory sync, corruption policy, and schema protocol. SQLite already provides
the atomic uniqueness and durable commit boundary this security state needs.

**Behavioral proof required:** A legacy owner serves a phone request, the relay
and registry close, and a fresh relay on the same path refuses a different
secret while the original secret serves the unchanged URL. Two live relay
instances sharing the path accept exactly one different-secret first claimant.
A corrupt existing registry produces no greeting or live route and remains
corrupt rather than becoming a new registry.

## D017 — A successful rotation retires its authenticated socket

**Status:** Accepted on 2026-09-01.

**Decision:** The home authentication frame gains an optional non-negative safe
integer `generation`; omitting it preserves the existing A frame and means
generation zero. A fresh durable fence may be registered only at generation
zero, and a relay without durable authority refuses nonzero-generation
authentication. Once a fence exists, an authenticated generation `n` socket,
where `n < Number.MAX_SAFE_INTEGER`, may request exactly generation `n + 1`
with a different secret. The authority atomically compares the standing fence
and advances it; finding the exact successor already committed is an idempotent
accepted result, while every other standing value is refused.

The relay claims that home's transition marker, increments its epoch, removes
the generation `n` home from routing, and fails its pending phone requests
before waiting on the authority. Only the retiring transport remains open for
the outcome receipt and close; no new phone work enters a control queue blocked
on the transition. Authentication attempts for the home fail closed while the
transition is unresolved, and an authentication that began against an older
epoch cannot become live afterward. Every accepted result, including "exact
successor already standing," sends a best-effort `rotated` receipt without
echoing the secret and closes the socket. An authority refusal or error also
closes it because the requester is stale or the commit result is ambiguous.
The relay never relabels the retiring Mac socket as generation `n + 1`.

**Lost-receipt recovery:** The transfer coordinator already holds the staged
successor credential. Authenticating it at generation `n + 1` and receiving the
normal `hello` proves the commit. The coordinator retries from generation `n`
only after that old credential itself durably authenticates. If both
credentials are refused or the authority is unavailable, it stops and retries
later; it never resets ownership. Recovery does not need an account or a second
QR scan.

**Compatibility consequence:** A generation-less home continues to
authenticate and serve exactly as before. A relay without a durable fence
authority does not offer rotation, and remote contexts never add a generation
or select B implicitly. The phone home id and public URL do not change across a
successful rotation.

**Behavioral proof required:** The old socket leaves routing and its pending
phone work fails at transition start, before the authority wait; only the
successor authenticates after process restart; a lost receipt is resolved by
successor authentication; concurrent different successors yield one durable
winner; and an authentication delayed across the transition cannot resurrect
the old generation.

## D018 — Worker fencing is explicit, sticky, and reconstructs from authority

**Status:** Accepted on 2026-09-01.

**Decision:** The Cloudflare Worker keeps its current unfenced behavior unless
`TEND_RELAY_HOME_FENCES` is exactly `durable-object-v1`. The variable being
absent while no durable mode marker exists means "off"; any other defined value
is a configuration error. Enabling the gate writes a versioned mode marker in
the Durable Object's transactional storage before accepting fenced work. Once
that marker exists, omitting the gate, changing its value, or finding an
unknown/corrupt marker fails closed. Fenced mode is therefore sticky for that
Durable Object namespace and cannot silently downgrade to the legacy relay.

The Worker stores one versioned fence envelope per home. Home ids, generations,
secret digests, versions, and exact envelope shape are validated with the same
rules as the Bun adapter. Invalid or corrupt authority is never deleted, reset,
or interpreted as an empty registry. First-owner arbitration and rotation run
entirely inside `transactionSync`: registration is generation zero, rotation is
exactly `n` to `n + 1` with a different digest, and replay of the exact
successor is idempotent. The transaction callback performs no socket writes,
logging, or other effects. Tend does not bypass Cloudflare's storage output
gate. A separate read-only `authenticateExisting` operation accepts only an
exact standing fence; absence or mismatch refuses and corruption throws. A
restored socket may never create authority.

In fenced mode, hibernation attachments are untrusted, versioned caches that
carry the authenticated home id, generation, digest, and optional pairing-code
state. Reconstruction validates their exact shape and revalidates each one
against `authenticateExisting` before adding a route. Missing, malformed,
unknown-version, stale, or superseded attachments close before routing. A
legacy attachment may be interpreted as generation zero only when an exact
generation-zero fence already exists, after which Tend rewrites it in the
versioned shape. It cannot seed that fence. If several restored sockets claim
the same standing fence, one route survives and the superseded sockets close.
Adoption preserves the authenticated generation rather than assuming zero.

With the gate absent and no sticky marker, Tend retains the legacy attachment
shape, generation-less A wire, disconnected-home reclaim behavior, and phone
request flow byte-for-byte. Merely configuring or connecting remote contexts
does not set the Worker gate, mint a generation, or select B. B remains an
explicit product choice, and A remains the path for users who never configure a
remote desktop.

The fixed `the-door` object is a singleton authority only inside its exact
Durable Object namespace. Preview namespaces, copied deployments, other
environments, and Bun relays remain separate authorities. Shared-production
enablement is prohibited until D015's bounded legacy admission and recovery
choice is resolved in slice 8. Until then, fenced mode is restricted to
disposable or isolated test namespaces because enabling it is intentionally
non-reversible.

**Why:** A hibernated WebSocket attachment is a cached transport snapshot, not
the ownership source of truth. Revalidating it prevents a pre-rotation socket
from regaining the stable phone URL after Durable Object reconstruction. The
explicit, sticky gate protects current A users while also preventing an
operator mistake from reopening a namespace that has already enforced fences.

**Behavioral proof required:** With the gate genuinely absent, a generation-less
A disconnects, a new generation-less secret reclaims the same URL, and a real
phone request still completes. In an isolated gated namespace, a departed
owner remains fenced and its original credential reconnects. Deterministic
reconstruction captures attachments through the production serializer, commits
a rotation while retaining the old attachment, rejects that stale socket,
accepts and serializes the successor, reconstructs again, and serves the same
phone URL only through the successor. Corrupt authority and invalid sticky-mode
states remain unchanged and fail closed.

## D019 — Hosted fencing is per home; absence remains legacy A

**Status:** Superseded by D021 on 2026-09-01.

**Decision:** Enabling durable-home capability on a shared relay does not
globally migrate its homes. A home with no durable fence, enrollment grant, or
managed tombstone remains an unmanaged legacy A home: generation-less
authentication uses the existing live-socket arbitration and performs no
durable ownership write. This is the compatibility path for installations that
never select a remote phone home.

An A home becomes managed only by atomically consuming a one-use hosted
enrollment grant bound to its exact current home id and secret digest. The grant
has an explicit expiry and may be issued only from a bounded, pre-observed
connected-owner cohort or a separately authorized recovery path. A raw home
socket cannot mint its own grant, and a pairing code or paired-phone credential
cannot authorize home ownership. Consuming the exact grant creates generation
zero; the existing authenticated owner may then rotate `0` to `1` to activate
B.

Once a grant, fence, or managed tombstone exists for a home id, that id never
falls back to unmanaged A. Missing, expired, replayed, mismatched, corrupt, or
unknown managed state refuses without routing or mutation. An exact lost-receipt
replay may recover only the already-committed result.

This decision narrows D018's shared-rollout semantics. The Worker capability
gate remains exact and sticky, but missing per-home authority is not permission
to register an arbitrary generation-zero claimant. D018's open first
registration remains restricted to isolated tests until this admission contract
replaces it. Remote-context discovery still cannot issue a grant, enroll a
home, add a generation, or select B.

**Why:** A global first-claim migration would either break offline A homes or
let someone who learned an unfenced home URL permanently bind their own secret.
Per-home enrollment gives B durable ownership without changing A for users who
never choose it.

**Behavioral proof required:** With shared durable capability enabled, an
unmanaged generation-less A routes and reconnects without creating durable
state. A connected pre-observed owner consumes its exact grant once, survives a
relay reconstruction at the same URL, and alone may rotate into B. Wrong-home,
wrong-secret, expired, concurrent, and replayed grants cannot claim ownership.
An unrelated remote context remains dark throughout.

## D020 — Offline legacy recovery needs an external ownership proof

**Status:** Superseded by D021 on 2026-09-01 before implementation.

**Decision to make:** A legacy A home that was offline during the bounded
connected-owner enrollment cohort has no historical verifier at the hosted
relay. Tend currently has no account, recovery key, or server-held device-key
commitment that can distinguish its real secret from an attacker's first claim.
The home must remain on unchanged A until a secure recovery authority exists;
shared fencing must not silently reset it or block its ordinary A reconnect.

The recommended recovery preserves the existing URL and paired phones through
a rare authenticated account/operator flow, or through a high-entropy recovery
capability registered before the home goes offline. The secure accountless
fallback is a fresh home identity followed by re-pairing. Anonymous TOFU,
pairing-code recovery, and a raw socket claiming that it represents a local Mac
are rejected because the relay cannot verify those assertions.

**Product choice required:** Prefer rare login/operator recovery to retain the
URL and pairing, or prefer a new home URL plus re-pairing without an account.
Neither choice changes default A; it affects only an unobserved legacy home that
later asks to opt into B.

**Behavioral proof required after selection:** An unobserved legacy home keeps
working as A but cannot create durable ownership. Recovery is scoped to one home,
one use, and one deadline; wrong-home, wrong-token, expiry, replay, restart, and
concurrent-claim cases all refuse. The accepted path preserves either the
existing URL and device proof or intentionally replaces both, according to the
selected product contract.

## D021 — Context placement determines a direct machine endpoint

**Status:** Accepted on 2026-09-01.

**Decision:** A and B are not installation-wide modes and B has no explicit
selection. Every context is served to the phone by the daemon that owns it:
local contexts through the Mac endpoint and remote contexts through their
devbox endpoint. Every steady-state request follows the same topology,
`Phone → Relay → owning machine`. Declaring and successfully activating a
remote context therefore provisions its devbox endpoint automatically. Mere
discovery or an uncommitted declaration does not enroll a machine.

One stable Tend installation namespace contains independently authenticated
machine endpoints. The Mac and each devbox receive distinct, scoped relay
credentials and ownership generations; they never share one home secret or
race as simultaneous owners of one route. The installation issues a bounded,
one-machine enrollment grant through the authenticated desktop deployment path.
The relay remains an opaque carrier and durable machine directory; it does not
learn Tend procedures or merge board state.

The phone keeps the existing single-board product. A runtime-neutral
installation-view module federates one authenticated source per enrolled
machine, merges snapshots, owns context/session-to-machine resolution, refuses
ambiguous identities, and routes each mutation directly to its owner. The Mac
desktop may continue using the same module over its local source and
SSH-forwarded remote sources. Its phone endpoint exposes only Mac-owned
contexts, so a remote context never travels `Phone → Mac → Devbox` or appears
twice.

Pairing belongs to the installation, not an individual machine. Normal
machine enrollment and phone reconnect remain login-free: an installation
root authorizes machine-scoped credentials and phone-device grants. A devbox
cannot mutate the global device ledger or serve trusted shell code with
installation-wide authority. Machine sessions and proofs are audience-scoped,
so compromising one devbox does not authenticate another. Losing the
installation root and every already-authorized device is a separate recovery
problem that may require a recovery capability or account; it is not on the
ordinary direct-connect path.

Machine availability is independent. If the Mac is offline, its contexts keep
their last snapshot marked stale and inert while live devbox contexts remain
usable. If one devbox is offline, other machines remain live. Moving a context
between machines requires a committed route generation so source and
destination cannot both accept writes.

**Why:** A single active phone home made an installation choose between local
and remote reachability and required a fragile identity/device-ledger transfer.
Machine endpoints match context ownership directly, support multiple devboxes,
and make the runtime invariant uniform without breaking the one-machine A
experience.

**Tradeoff accepted:** The deleted home-transfer transaction is replaced by a
machine directory, installation-scoped enrollment, multiple phone connections,
client-side federation, partial-availability semantics, and audience-scoped
credentials. A per-machine switcher would be smaller, but would replace Tend's
single board with separate products; the shared installation-view module keeps
that complexity behind one deep interface and reuses Tend's existing snapshot
merge and remote-routing behavior.

**Supersedes and refines:** D003, D006, D007, D011, D019, and D020 are
superseded. D001 remains the direct hosting-daemon boundary. D004 becomes
installation-scoped device authorization; D005 and D012 apply per machine;
D010 and D017 fence machine routes rather than transferring one global home.
D008, D009, D013, and D014 remain valid.

**Behavioral proof required:** One Mac source is observationally identical to
current A. A mixed Mac/devbox installation shows one combined board and sends
each read, mutation, view, and conversation only to its owning machine. Turning
off the Mac leaves devbox contexts live; turning off one devbox leaves every
other machine live. Two devboxes remain independently usable. Duplicate
context/session ownership never routes a mutation. A remote declaration cannot
enroll a machine before authenticated activation, and one machine credential
cannot claim another route.

## D022 — Machine relay routes are additive, opaque, and pre-enrolled

**Status:** Accepted on 2026-09-01.

The application/static/session restriction below is superseded by D038. The
tagged route, pre-enrollment, transport credential, and pairing restrictions
remain in force.

**Decision:** The direct-machine wire is additive; it does not overload or
reinterpret legacy A. A legacy home continues to authenticate byte-for-byte
with `{ t: "auth", hostId, secret, generation? }` and remains reachable at
`/h/<homeId>/…`.

A machine endpoint authenticates with a distinct control frame:
`{ t: "machine-auth", installationId, machineRouteId, generation, secret }`.
`generation` is required. `installationId` and `machineRouteId` are independent,
opaque 26-character base32 identifiers. `machineRouteId` is not the human or
canonical SSH `user@host` identity; Tend keeps that name end-to-end inside its
own snapshots. The canonical relay key is the tagged tuple
`machine:<installationId>:<machineRouteId>`. A legacy key is separately tagged
`home:<homeId>`; neither kind is concatenated or hashed into the other's
26-character identity.

Phone API traffic for one endpoint uses
`/i/<installationId>/m/<machineRouteId>/<daemon-path>`. The machine greeting
names that exact route and base. `/i/<installationId>/` is reserved for the
trusted installation shell and directory; a machine endpoint is an opaque API
carrier and cannot serve installation-wide executable application code, pair a
device, or mutate the installation device ledger.

Machine authentication accepts only an already-authorized exact tuple fence.
It never uses anonymous first-claim or `authenticateOrRegister`. Authenticated
activation will create the initial fence in D021 slice 13; until then an absent
machine fence refuses. Rotation preserves both tuple fields, advances exactly
one generation, and changes only that endpoint's secret. One machine secret
cannot authenticate, claim, or rotate any peer route, including a peer that is
currently offline.

The relay persists only the opaque tuple, generation, and secret digest needed
for directory and transport authority. It does not persist machine names, Tend
procedures, snapshots, context placement, or device-wide authority.

**Why:** Reusing `auth` or the legacy `home_id` would make an old relay capable
of silently interpreting a machine as a home and would collapse installation
and endpoint authority. A tagged tuple and separate discriminant preserve A
exactly while making credential audience and route ownership unambiguous.
Pre-enrollment closes the offline first-claim hole.

**Behavioral proof required:** Seed two generation-zero machine fences under
one installation. Connect A, then while B is offline try B's tuple with A's
secret: the relay refuses and closes with `4403`, sends no greeting, keeps A
routable, and leaves B offline. B's own secret then connects and the two machine
paths answer from distinct owners. The same result survives Bun relay restart
and Worker reconstruction. Legacy `/h` behavior and bytes remain unchanged.

## D023 — Machine relay endpoints carry daemon APIs, not installation authority

**Status:** Superseded by D038 on 2026-09-02.

**Decision:** The relay enforces the D022 machine boundary before forwarding a
request. A machine route carries `/v1/` daemon APIs, including context-scoped
views and plural `/v1/sessions/…` conversation streams. It does not carry the
application root or static assets, `/v1/pair`, the singular `/v1/session`, or
any `/v1/session/…` device-session route. Blocked paths answer `404` without
reaching the machine. Legacy `/h/<homeId>/…` routing is unchanged.

Pairing-code advertisement is also legacy-home authority. If an authenticated
machine emits a `code` control frame, the relay removes its route and closes
the socket with `4403`; the digest is never published to lookup and no
installation device state changes.

**Why:** A devbox is allowed to serve the contexts it owns, including their
context-specific view modules, but it is not a trusted installation shell and
cannot enroll or refresh phone devices. Enforcing the distinction at the relay
keeps a misconfigured or older machine gateway from accidentally acquiring
installation-wide authority. The singular/plural route distinction preserves
remote conversation streams while reserving device-session lifecycle for the
installation shell.

**Behavioral proof required:** With a legitimate machine connected, health and
other daemon API traffic reaches it. Root, asset, pairing, and singular-session
requests return `404` and produce no machine request frame. A legacy `code`
frame closes the machine route with `4403`, lookup cannot resolve the advertised
code, and a legacy home continues to pair exactly as before.

## D024 — Authentication expiry is a terminal session transition

**Status:** Accepted on 2026-09-01.

**Decision:** The relay session, not a delayed socket-close callback, owns the
authentication deadline. When the deadline expires before an endpoint is
authenticated, the session becomes terminal synchronously and then closes the
socket with `4401`. Any in-flight digest or ownership-authority result that
settles afterward is ignored: it cannot register a route or send a greeting.

The Bun runtime keeps the existing five-second default and accepts an internal
deadline-duration option for deterministic tests and embedding. Changing the
duration does not change frame, route, or credential semantics.

**Why:** Closing a WebSocket and observing its close callback are separate
events. If session state remained live between them, a slow successful
authority result could briefly publish a socket that had already exceeded its
deadline. Making expiry an atomic core transition removes that timing window
and gives every runtime the same terminal-state rule.

**Behavioral proof required:** Delay an otherwise valid pre-enrolled machine
authentication beyond a short configured deadline. The socket closes `4401`,
receives no greeting, and never becomes routable even after the authority
eventually accepts it. An authentication that completes before the deadline
continues to remain connected and routable after the timer fires.

## D025 — Bun stores legacy-home and machine fences in separate registries

**Status:** Accepted on 2026-09-01.

**Decision:** The Bun relay uses two owner-only SQLite registry files: the
existing version-one `home_fences` registry remains byte-for-byte unchanged,
and machine tuples use a new registry with a tuple-native `machine_fences`
table. One relay process owns both registries. Shared file hardening,
canonical-schema validation, enrollment, exact authentication, and atomic
rotation live in the common ownership-fence SQLite module; each adapter owns
its exact schema and prepared statements.

The machine table stores `installation_id`, `machine_route_id`, `generation`,
and `secret_digest`, with a composite primary key over the two opaque IDs. It
does not store the tagged in-memory key, machine names, contexts, procedures,
snapshots, or device authority.

**Why:** Adding a second table to the existing home file would require a
version-two catalog, a production v1→v2 migration, canonical validation of both
tables, and one shared lifecycle owner. Separate registries preserve the
existing compatibility and corruption guarantees while still sharing the deep
transaction implementation. Cloudflare Durable Object storage is a different
adapter and may use separate tables in its one storage namespace.

**Tradeoff accepted:** Bun opens two small private SQLite files instead of one.
This is operationally simpler and safer than migrating the legacy registry;
combining them later requires an explicit migration decision and tests.

**Behavioral proof required:** A machine tuple and its rotation survive registry
close/reopen and a real Bun relay restart; A's changes never alter B. Unknown
tuples cannot enroll during authentication. Concurrent conflicting enrollment
has one durable winner, and noncanonical or corrupt machine storage fails
closed without reset. All existing home registry tests remain green.

## D026 — Worker machine authority is always present and empty by default

**Status:** Accepted on 2026-09-01.

**Decision:** Every `TendRelayDoor` constructs the machine-fence authority over
a distinct versioned KV prefix in its existing Durable Object storage. There is
no environment mode, seed list, first socket claim, or implicit enrollment.
Constructing the authority performs no write. With zero rows, every
`machine-auth` request fails closed; authenticated remote activation in D021
slice 13 is the only normal operation that creates a tuple.

`TEND_RELAY_HOME_FENCES` remains exclusively the legacy-home migration gate.
It neither enables nor disables machine routing. Local-only A keeps its current
wire, attachment, storage mode, and pairing behavior while the unused machine
authority stays inert.

**Why:** A Worker seed or B-mode environment variable would create a second
enrollment product, complicate credential rotation, and make remote behavior an
operator setting instead of an automatic consequence of activating a remote
context. An always-present exact-existing authority gives activation one stable
target and preserves the no-TOFU rule.

**Behavioral proof required:** Creating the authority over empty storage writes
nothing and refuses an unknown tuple. After an explicit test enrollment, a
machine attachment survives reconstruction only while its exact tuple fence
stands; a rotated predecessor is closed and its successor restores. Existing
default and fenced Worker A suites remain unchanged.

## D027 — One remote-daemon plan owns layout and process identity

**Status:** Accepted on 2026-09-01.

**Decision:** A pure remote-daemon plan is the single source of truth for one
machine's private root, socket and lock, contexts directory, transaction gate
and lock, active runtime/bundle/manifest paths, daemon argv, and login-shell
launcher argv. Provisioning, health checks, tunnel setup, normal replacement,
damaged-active recovery, and failed-start retirement consume that plan instead
of rebuilding overlapping strings at each call site.

This slice preserves the current validated `/tmp/tend-daemon-<uid>` product
layout and the bounded `/tmp/tend-*` test override. Moving the daemon into a
persistent user-service layout belongs to D021 slice 12 and must change the
plan once rather than add a second path model. Artifact cache generations and
transaction-specific incoming/previous suffixes remain transaction values;
they derive beneath the plan's fixed roots but are not stable daemon identity.

This refactor does not add installation identity to the existing remote daemon:
the current runtime remains one daemon for one canonical SSH identity and uid.
Authenticated installation binding belongs to activation slice 13, where its
credential lifecycle and multi-installation semantics can be decided with the
relay boundary present rather than implied by a filesystem-path refactor.

The exact process identity stays the active runtime executable plus the full
daemon argv. Every retirement path receives the same daemon argv that launch
used; failed-start cleanup additionally receives the exact login-shell launcher
argv because either process may still own the captured pid. A malformed uid,
machine id, or root is refused before any remote mutation.

**Why:** Independently reconstructed paths can drift so launch starts one
process while cleanup validates or signals another. A deep immutable plan
makes lifecycle changes local, lets the future user service reuse the exact
identity, and keeps destructive retirement bounded to the validated machine
root.

**Behavioral proof required:** The default and bounded-override plans produce
one canonical layout and exact daemon/login-launch argv, rejecting malformed
inputs. A real provisioner trace launches, replaces, recovers, cleans a failed
start, probes, and forwards using that same identity. Existing adversarial
tests must continue proving that near-match or changed argv processes are not
signalled.

## D028 — systemd-user is the sole steady-state owner of a remote daemon

**Status:** Accepted on 2026-09-01.

**Decision:** An activated Linux devbox runs one canonical
`dev.michiadas.tend.daemon.service` in its user systemd manager. Production
installation and durable state move beneath the validated login user's
`$HOME/.local/share/dev.michiadas.tend`; explicit bounded `/tmp/tend-*` roots
remain test/smoke overrides only. The runtime socket keeps its existing
`/tmp/tend-daemon-<uid>/tend.sock` address so already-running terminal children
retain a valid injected `TEND_SOCKET`. The service recreates and revalidates
that private runtime directory when `/tmp` is empty after reboot. The unit
lives at the exact private path
`$HOME/.config/systemd/user/dev.michiadas.tend.daemon.service`, launches the
remote-daemon plan through its existing login-shell argv, uses `UMask=0077`,
and restarts after every unexpected daemon exit.

Before remote mutation, Tend proves an exact bounded absolute login home,
`systemctl --user` availability, and `loginctl` reporting `Linger=yes` for the
numeric uid. Tend does not silently enable lingering: that operation crosses
the host's PolicyKit/administrator boundary. A target without already-enabled
lingering is refused with actionable copy before cutover. The local Mac launch
agent and all local-context behavior remain unchanged.

The unit is installed atomically and accepted only when absent or byte-exact;
a foreign fragment, symlink, owner, mode, or body is refused and never stopped.
Unit evolution is a maintenance-only, byte-enumerated transition rather than a
general relaxation of that rule. While the Mac client is closed, the existing
provision gate may replace one named exact predecessor with staged, durable
desired bytes and reload the user manager under the same lock. Retry accepts
exact desired bytes on either side of that reload boundary. Before and after,
Tend proves one unchanged service pid, active generation, and health identity;
an arbitrary older unit remains inert. Once installed, systemd is the only
normal start/stop/restart authority. Direct exact-PID retirement remains solely
for migrating the validated legacy `nohup` daemon and for cleanup before
service ownership is established.

Artifact cutover retains the previous valid active generation until the
systemd-owned candidate passes daemon health. Candidate failure stops the
exact unit, restores the prior generation, restarts and health-checks it, then
reports the original failure (plus any rollback failure). A valid previous
generation is never discarded merely because a candidate directory is
structurally valid.

`KillMode=process` intentionally preserves Tend's detached zellij/tmux session
servers across daemon upgrade or restart, matching existing replacement
behavior. The tradeoff is that an arbitrary leaked child is not swept with the
daemon; Tend's terminal adapters and exact session reconciliation remain their
owners. `OOMPolicy=continue` prevents an OOM-killed descendant from stopping the
shared daemon, while `Restart=always` still restarts the daemon after its own
exit. The unit has no network-online ordering: relay reconnect already
retries, including when networking appears after user-manager boot.

**Why:** A shell-owned `nohup` process may survive SSH loss but cannot satisfy
Mac-independent crash and reboot recovery. Letting systemd and the provisioner
both supervise the same pid creates signal/restart races; deleting the previous
generation before service health can strand a formerly healthy devbox.

**Behavioral proof required:** Failed unit installation or enablement leaves a
healthy predecessor running with no retirement, promotion, service start, or
forward. Exact unit cutover survives SSH loss, restarts with a different pid
after daemon death, and rolls back a failed candidate. Wrong fragments and
near-match process identities remain inert. A named unit evolution replaces
only its byte-exact predecessor, recovers an interrupted manager reload, and
does not restart or change the standing daemon. A disposable Linux integration
environment proves enabled lingering re-enters the unit without a Mac session;
the existing local Mac relay and context suites remain unchanged.

## D029 — remote installation, durable state, and runtime endpoints are separate roots

**Status:** Accepted on 2026-09-01.

**Decision:** A production remote daemon plan names three distinct ownership
domains instead of deriving all state from the socket's parent:

- the persistent installation root owns active runtime/bundle generations,
  artifacts, and provision transactions;
- its private `state` child owns `state-document.json`, `gateway.json`,
  `relay.url`, conversations, context pins, hosted contexts, and hosted staging;
- the uid-scoped `/tmp/tend-daemon-<uid>` runtime root owns only the Unix socket,
  socket lock, and restart-recreated runtime entries.

The daemon accepts an explicit `--state-directory` for the remote plan. Its
absence continues to mean `dirname(--socket-path)`, preserving every local Mac,
direct-launch, and bounded-smoke caller. Contexts are addressed beneath the
durable state root. A remote CLI and all injected terminal credentials keep
dialling the stable uid-scoped runtime socket.

Legacy migration first converges the current packaged bundle in place under the
legacy layout and proves it healthy. That bridge understands the explicit state
directory even if the installed predecessor did not. The new unit is then
installed, enabled, and statically fenced while the bridge remains live, but a
versioned migration receipt keeps systemd inert until publication. Only then
does Tend gracefully stop the exact bridge, using the daemon's full owner-drain
bound rather than the normal three-second replacement retirement.

A trusted migration module copies the complete durable set into an unpublished
private state generation, preserving `contexts` and `hosted-staging` together
for crash recovery. It decodes the state document and rewrites only typed
conversation `run.sessionFile` fields and their exactly corresponding recorded
launch argument from the legacy conversation root to the new one. Opaque cwd,
env, draw, mail, transcript, and invocation strings are never searched or
replaced. Derived context builds and program adapters are rebuilt; sockets,
locks, provision files, active binaries, and artifact caches are not migrated.
The module fsyncs and verifies the generation, publishes it atomically, and
writes the exact versioned receipt last. Retry adopts a matching receipt and
refuses a conflict; it never remigrates standing authoritative state.

The existing private persistent-root provision transaction is the only
migration serializer; migration does not introduce a second lock protocol.
Its exact 32-hex transaction token names the unpublished state generation and
receipt temporary. While holding that Linux `flock`, retry validates and
discards only bounded, exact `state.incoming-<token>` generations left before
publication. Cleanup re-proves the private parent and captured generation
device/inode before recursive removal. A mismatched or unsafe reserved entry is
preserved and refused. Tend observes a conflicting target before cleanup and,
while the target is absent, observes a conflicting receipt before cleanup.
Once an exact target marker proves persistent authority, abandoned stages may
be cleaned before a later foreign-receipt refusal.
No per-stage owner journal is added: after the exclusive transaction lock has
drained admitted commands, every matching generation is necessarily abandoned;
a journal would duplicate the already proven lock-holder protocol without
adding another ownership fact.

The packaged sidecar exposes one internal migration mode so the exact uploaded
bundle performs this trusted operation on the devbox without a second script
implementation. It enters before daemon startup, derives the receipt from the
validated uid and persistent state path, and reports legacy, persistent, and
conflict failures with distinct internal exit codes. The provisioner invokes
that mode only through a command admitted beneath the exclusive persistent
provision lock; it is not a user-visible A/B or context-placement control.

Immediately after verifying the unpublished payload and before publishing it,
the module writes and fsyncs one byte-exact private
`.tend-state-migration-v1.json` authority marker inside the generation. It
names only the migration version, uid, legacy source, and persistent target.
The marker is not a historical content hash: once published, a fallback bridge
or daemon may legitimately update state and rebuild derived caches. A final
`state` directory with that exact marker proves that authority already crossed
the rename/outer-receipt crash gap; retry validates current private structural
safety and typed conversation paths, then repairs only the outer receipt even
when the legacy `/tmp` root no longer exists. A final directory without the
exact marker is a conflict and is never adopted or overwritten.

Every published generation contains a private, decodable
`state-document.json`. If the legacy bridge has not written one yet, migration
publishes the canonical empty document rather than making absence meaningful.
After the marker-bearing generation is renamed, a missing or corrupt document
is a persistent-authority failure: it cannot repair admission, but it can never
authorize rollback to stale legacy bytes.

The outer receipt is published without replacement: Tend fsyncs an exclusive
same-directory temporary, hard-links it to the absent final name, fsyncs the
parent, removes the temporary link, fsyncs again, and requires the final file
to have exactly one link. A standing final wins the race and is only adopted
when byte-exact. Retry recognizes the precise crash state where final and
temporary are the same private two-link inode, removes only the temporary
link, and revalidates the final receipt. It never overwrites foreign bytes.
One pure authority-contract module constructs the exact marker and receipt
paths and bytes for both the migration engine and systemd admission plan; the
service does not import or duplicate the filesystem migration engine.

Compatibility validation distinguishes the old and new mode contracts. The
legacy root itself must still be the exact owner-held private root, but files
and directories beneath it may carry `0644`/`0755` from the old login umask;
they must be owner-held, nonsymlink, and of the expected regular/directory
type. The unpublished target normalizes them to `0600`/`0700`. Every
current-package bridge that can write persistent state runs with umask `077`,
so post-publication writes remain admissible on retry.

Authority changes at persistent-state publication. Before publication, failure
restarts the proven bridge against untouched legacy state. After publication,
persistent state is authoritative: service failure stops only the exactly
fenced candidate and runs the proven bridge against persistent state plus the
stable socket. Tend never copies target state backward or restarts against the
now-stale legacy document, because terminal agents or a phone may write as soon
as that socket reopens. A retry after lost SSH adopts the exact service and
receipt rather than replaying migration.

Failures are classified from a fresh filesystem observation, never an
in-memory `published` flag: exact target marker means persistent authority;
absent target and receipt with a valid legacy root means legacy authority;
receipt without target, target without the exact marker, or an unsafe root is
a conflict. Operation and cleanup failures are preserved together.

The systemd unit admits the daemon only when the persistent root and state
directory are exact private directories, the marker and receipt have their
byte-exact digests, and marker, receipt, and required state document are
owner-held `0600` single-link regular files. Unit bytes and their parent
directory are explicitly synced before installation can report success. These
receipt, migration, and systemd contracts exist only for remote-context
devboxes. A local context retains its existing `Phone → Relay → Mac` owner path
without acquiring a remote state directory or user-service dependency.

**Why:** The old `/tmp` root mixed lifecycle files with product data. A raw copy
would leave absolute conversation paths pointing at data that disappears on
reboot; moving the socket would leave preserved terminal processes pointing at
an address no daemon serves. Separating the three roots makes persistence and
runtime compatibility explicit without changing local-context behavior.

**Behavioral proof required:** Migration preserves boards, paired-phone/home
identity, hosted-context crash recovery, archived and active conversation
transcripts, and exact opaque strings that merely contain the old path. A
preserved terminal can call Tend through its pre-migration `TEND_SOCKET` after
cutover. Failed migration or candidate health restores the old daemon and old
bytes according to the publication authority boundary. A reboot-empty runtime
root is recreated privately before the service becomes healthy. Terminal
records survive reboot and reconcile honestly, but detached terminal processes
are not claimed to survive a devbox reboot.

## D030 — Home and machine links share one carrier, not one authority

**Status:** Accepted on 2026-09-01.

**Decision:** The daemon's outbound relay transport is one deep carrier that
owns dialing, reconnect backoff, request cancellation, bounded request bodies,
response streaming, and socket backpressure. Small authority adapters supply
the first authentication frame and the controls allowed after authentication.
The legacy home adapter continues to emit its byte-compatible `auth` frame and
may advertise pairing codes. The machine adapter emits only `machine-auth`
with its exact pre-enrolled installation tuple and generation; it has no API
for pairing-code advertisement.

The carrier accepts the relay's greeting as routing metadata but never infers
authority from its base URL. This transport slice accepts an exact decoded
machine wire identity. Production construction is forbidden until the
activation slice defines and validates its private credential artifact;
constructing the link cannot mint, enroll, rotate, or copy a legacy home
identity. Until activation has enrolled that exact tuple, the relay refuses it
and the daemon remains unreachable on the machine route.

**Why:** The legacy and machine wires differ at the security boundary, while
their reconnect and byte-carry behavior is identical. Copying the home link (now the one
`createRouteLink` in `relay-link.ts`) would create two implementations of cancellation, limits, backpressure, and
redial behavior. Teaching the legacy gateway about machine authority would
instead risk exposing pairing and installation-wide device governance from a
devbox. A shared carrier with narrow adapters reuses mechanics without merging
capabilities.

**Behavioral proof required:** Existing home-link tests retain the exact first
frame, pairing-code behavior, `/h` route, streaming, cancellation, and redial
semantics. Against a real relay with one pre-enrolled tuple, the machine link
emits `machine-auth`, reaches only its `/i/<installation>/m/<machine>` daemon
route, answers a streamed request, and never opens an inbound listener or
advertises a pairing code. A missing or wrong fence never becomes routable.

## D031 — A live home authorizes idempotent machine enrollment

**Status:** Accepted on 2026-09-01.

**Decision:** Version one reuses the existing random 26-character legacy home
id as its stable installation routing id. This does not merge authorities:
`home:<id>` and `machine:<id>:<route>` remain distinct tagged relay keys,
`/h/<id>` remains byte-compatible A, and only the new
`/i/<id>/m/<route>` namespace carries machine endpoints. Changing this durable
id later requires an explicit alias or re-enrollment migration; it is not an
incidental implementation detail.

After an exact remote activation receipt has been durably confirmed in the
Mac ownership ledger, the Mac first durably mints or reuses one private
generation-zero route id and secret for that canonical devbox, then may submit
that exact tuple to the relay's private installation enrollment endpoint.
Concurrent activation attempts serialize behind that durable intent and lost
responses reuse its bytes; regenerating after an ambiguous commit is forbidden.
The request is authorized by the exact currently connected legacy home's id,
generation, and secret. The relay hashes the presented home secret, accepts
only the already-computed machine-secret digest, re-proves in one turn
that the same live home still owns a non-transitioning installation route, and
atomically calls the machine registry's `enroll`; a socket `machine-auth` still
never creates authority. Repeating the exact request returns the exact receipt.
A different secret for a standing tuple, another installation id, a
missing/departed home, or unavailable durable machine registry refuses without
mutation. Once admitted, an asynchronous registry commit may finish after the
home disconnects; that exact idempotent authorization is not rolled back.

The enrollment endpoint accepts one bounded, exact JSON machine candidate over
`POST`. The home secret rides the standard `Authorization: Tend-Home …`
channel, its canonical generation rides a dedicated header, and the bounded
TLS request body contains only the opaque route, generation, and SHA-256 digest
of the already-staged machine secret. This lets ordinary infrastructure redact
installation-root authorization and makes an accidentally recorded request
body insufficient to authenticate the machine. Raw secrets stay out of URLs,
responses, attachments, and application logs. The endpoint
sets `cache-control: no-store`, exposes no CORS permission, reflects no secret,
rate-limits attempts by source address, and treats any browser `Origin` as a
refusal. It is a relay control plane, not a daemon or phone route. It cannot
list machines, enroll devices, pair a phone, rotate a home, or route a request.
The Worker stores only a bounded SHA-256-keyed attempt window in its Durable
Object so hibernation cannot reset that minute; it never persists the raw
source address. Bun's one always-on process keeps the equivalent window in
memory.

Only the confirmed-ownership coordinator calls this endpoint. Discovery,
declaration, provisioning, `host.sync`, and an activation that has not durably
confirmed ownership cannot enroll. One canonical devbox reuses one durable
opaque route id and secret for every context it owns. Local-only installations
make no enrollment request, create no machine fence, and retain their exact
legacy link, URL, pairing, and mobile behavior.

The Bun program enables this authority only when
`TEND_RELAY_MACHINE_FENCE_PATH` names its owner-only SQLite file, passes that
one registry to both enrollment and machine authentication, and closes it only
after the relay stops. The hosted Fly deployment mounts one private regional
volume at `/data` and stores that file there under one active relay process.
Omitting the path is an intentional legacy-only runtime mode: `/h` remains
available while machine enrollment returns unavailable.

**Why:** Initial remote activation already requires the Mac and its outbound
home link, while the required steady state does not. Authorizing the durable
machine fence from that live, already-authenticated root avoids a new login,
anonymous first claim, copied home credential, or inbound devbox network. The
tagged path/key split prevents routing-id reuse from granting machine or
installation capabilities to the legacy home protocol.

**Tradeoff accepted:** A brand-new remote endpoint cannot be enrolled while
the Mac home is offline; adding a context is a desktop deployment action
anyway. Once enrolled, devbox authentication and reconnect no longer depend on
the Mac. This decision establishes machine transport authority only. The
installation shell, phone device authorization, machine directory, and mobile
federation remain required before Tend can claim the complete Mac-off phone
experience.

A live unfenced legacy home proves only the current route owner, not the
historical installation owner: legacy A intentionally permits a new secret to
reclaim an offline unmanaged id. Machine route ids are therefore fresh
unguessable values staged before enrollment, never enumerated by this endpoint,
and enrolled machine rows are not installation-directory membership. A false
current owner can create only an inert route the legitimate phone does not
know; future directory/device authority must use a durable installation-root,
device, recovery, or account proof and may not infer membership from the
machine-fence table. This preserves D019/D020's offline first-claim boundary.

**Behavioral proof required:** With a real home link connected, the exact
enrollment request returns one non-secret receipt; replay returns the same
receipt and the machine then authenticates and answers after the home stops.
Wrong home id/generation/secret, browser-originated input, unknown keys,
oversize input, rate excess, a departed/replaced/transitioning home, and a
conflicting standing machine all refuse without a greeting or route. A home
disconnect after authorization but before a delayed durable commit still
produces the one exact idempotent fence. Bun restart and Worker reconstruction
preserve the enrolled tuple. Existing `/h` suites remain unchanged, and a
local-only run performs no enrollment write.

## D032 — One private Mac ledger owns immutable machine endpoint intent

**Status:** Accepted on 2026-09-01.

**Decision:** The Mac stores one strict version-one machine-endpoint ledger in
a dedicated owner-only directory beneath its Tend state. The document binds
the existing installation id to at most one generation-zero opaque route id
and 256-bit secret per canonical devbox id. Entries are sorted, machine and
route ids are unique, and the exact tuple is immutable for this generation.
The only mutable field is an `enrolled` receipt bit.

An exact remote-context activation is first durably confirmed in the existing
ownership ledger. Only then may its serialized coordinator call `ensure` for
the canonical machine. A missing entry is minted once and fsynced before any
devbox install or relay request; an existing entry is always reused. After the
devbox holds the exact private credential and the relay returns the exact
non-secret D031 receipt, the coordinator may durably mark that same tuple
enrolled. A lost response, restart, or ambiguous directory sync therefore
replays the standing bytes instead of minting a replacement. Conflicting,
malformed, unsafe, wrong-installation, or wrong-tuple state fails closed.

The ledger contains no contexts, phone devices, host aliases, conversations,
or relay home secret. Its raw machine secret is intentionally present because
the Mac is the installation root that must install the credential on its
devbox; the dedicated directory is `0700` and the atomically replaced document
is a stable, single-link `0600` file. Shared relay-identity generation lives in
one module, while home and machine documents retain distinct schemas and
authorities.

Opening the ledger does not create its document, and local-only context flows
never call `ensure`. Creating or restoring an unconfirmed remote declaration,
`host.sync`, failed activation, and a remote tombstone likewise create no
endpoint intent. Confirmed restart reconciliation may idempotently ensure the
already-authorized machine so a lost post-confirmation continuation heals.

**Why:** The relay fence and devbox credential are two publications of one
installation-owned intent. Without a durable source tuple on the Mac, a crash
between them could generate a second credential, strand an inert fence, or
make retries destructive. Keying by canonical machine id also ensures that
many contexts on one devbox share one endpoint without making a context the
credential owner. The dedicated directory's parent is fsynced before the
ledger can be used, and persisted ordering uses explicit code-unit comparison
so neither first-create durability nor canonical bytes depend on locale.

**Behavioral proof required:** Concurrent ensures for one canonical machine
mint once and return byte-identical credentials; another machine gets a
distinct route. Close/reopen preserves staged and enrolled entries. A write
whose rename landed but whose completion was reported as failed adopts the
exact standing generation, while a different standing generation refuses.
Invalid ids, duplicate routes, wrong installation, foreign modes/links, and
corrupt or oversized bytes fail without replacement. Merely opening the
ledger and exercising local-only behavior creates no ledger document.

## D033 — A devbox credential is one immutable private endpoint document

**Status:** Accepted on 2026-09-01.

**Decision:** Each remote daemon layout names exactly one
`machine-endpoint-v1.json` inside its state directory. Its strict canonical
document contains only `version: 1`, the canonical machine id, installation
id, opaque machine route id, generation zero, and the 256-bit machine secret.
It does not contain the Mac home secret, phone devices, contexts, an enrollment
receipt, or a relay URL. Relay location remains operational configuration;
phone authorization remains a later, separate audience boundary.

The credential is readable only from a stable, owner-owned, single-link
`0600` regular file beneath an owner-owned, non-symlink `0700` state
directory. Unknown fields, invalid identities, another machine id, another
generation, unsafe custody, corrupt bytes, and oversized bytes fail closed.
The file is immutable for generation zero: deployment may publish it once or
prove that the exact bytes already stand, but may never replace different
standing bytes. Credential contents travel to SSH on stdin, never in process
arguments, logs, service unit text, or receipts.

The credential belongs to the canonical devbox rather than any one context,
so deleting or moving the last context does not delete it. Missing credentials
are allowed before the first confirmed remote activation and simply provide
no machine endpoint; once endpoint boot is wired, malformed or unsafe standing
credentials are a startup refusal rather than a fallback to a new identity.

The shared remote daemon plan exposes the credential path but does not yet
make its presence a startup condition in this slice. That condition is added
only with the private publisher and machine-link boot wiring, so this contract
checkpoint cannot regress current local or remote launch behavior.
Production publication is gated on the persistent systemd-user cutover: the
current legacy `/tmp` launcher is not accepted as durable Mac-off custody.

**Why:** The devbox must reconnect to the relay while the Mac is asleep, so it
needs durable private authentication of its own. Binding the document to the
canonical machine prevents accidental cross-machine installation. Keeping
location and phone authority out prevents this bearer credential from growing
into a directory, recovery, or device-auth source of truth.

**Tradeoff accepted:** Owner-only mode protects the credential from other
devbox users, not arbitrary code already running as the same Unix account.
Stronger isolation would require a separate service principal and is outside
this contained reach.

**Behavioral proof required:** Exact ledger intent renders one canonical
credential and reopens as the same machine-link identity after restart. A
different expected machine, unknown or malformed fields, invalid route or
secret, wrong mode or owner, a hard link or symlink, corrupt content, and an
oversized document all refuse without modifying standing bytes. Every remote
daemon layout derives exactly one credential path under its own state, while
its current launch arguments remain unchanged.

## D034 — Remote service cutover is a one-way, compatibility-sealed state machine

**Status:** Accepted on 2026-09-01.

**Decision:** Production remote provisioning performs D028/D029 through one
explicit cutover state machine rather than substituting `systemctl` for the
legacy launch command inline. Before mutation it proves the login home, user
manager, and `Linger=yes`. It then proves a current packaged legacy bridge
healthy, prepares the exact persistent unit and artifact generation while the
migration receipt keeps that unit inert, and only then begins the availability
cutover.

The legacy and persistent provision locks have one global acquisition order:
legacy then persistent, released persistent then legacy. Every preparation
mutation is admitted by both once both exist. Before stopping the bridge, Tend
atomically publishes a byte-exact nonempty versioned seal at the legacy gate.
Nested admission reserves descriptor 9 for the outer legacy gate and descriptor
8 for the inner persistent gate. Foreground mutations inherit both until they
exit. A detached child closes descriptor 8 and then descriptor 9 before
`exec`, so it cannot outlive the command while silently extending either lock.
The first production bootstrap acquires the legacy holder alone. Through a
legacy-admitted command it creates or proves the stable account's private
persistent root and exact empty persistent gate, and only then acquires the
persistent holder. The bootstrap never creates P from an unadmitted command,
never recreates a missing or nonempty P gate around visible ownership, and
never runs for an explicit bounded smoke root. After P exists, preparation
mutations require both holders in the same legacy-to-persistent order.
Pre-seal clients accept only the former empty gate and therefore refuse later
provisioning while that runtime root stands. After a runtime-filesystem wipe,
the lingering user service and every current provisioner reconstruct the seal
from exact persistent authority before launching a daemon. The sealing client
uses a versioned release/cleanup path that re-proves its exact holder and
sealed gate; it never asks the old empty-gate cleanup protocol to interpret the
new state. D035 records the exact transition and the residual no-admin boot
ordering limit.

After sealing, Tend gracefully drains the exact bridge, invokes the packaged
migration under the persistent lock, starts the exact systemd user unit, and
proves its fragment, absence of drop-ins, enabled/active state, main pid, and
daemon health at the unchanged runtime socket. Only a healthy service permits
previous-generation cleanup. Systemd is then the sole steady-state owner; a
direct launcher remains only the proven rollback bridge.

Rollback always observes filesystem authority again. With legacy authority,
the sealed current client ensures the proven bridge against untouched legacy
state. With persistent marker authority, it never copies bytes backward and
ensures a proven bridge against persistent state if the service candidate
cannot become healthy. Conflict performs no guessed mutation. Operation and
rollback failures are retained together in causal order. Cleanup failure after
a healthy service is maintenance failure, not a reason to destroy availability.

Explicit bounded `/tmp/tend-*` roots remain legacy smoke-test mode and do not
enter this production cutover. Local contexts never construct this state
machine and retain `Phone → Relay → Mac` unchanged.

**Why:** A monolithic command splice obscures the exact instant authority
becomes one-way and makes failure handling depend on in-memory progress. A
tested state machine exposes that boundary. The legacy seal is necessary
because the persistent socket can legitimately be absent during reboot or
restart; socket absence must not authorize an old client to start a stale
legacy owner.

**Behavioral proof required:** Prerequisite, unit-install, enable, and artifact
failures issue no bridge stop, migration, or service start. Success orders
healthy bridge, inert persistent preparation, seal, drain, migration, service
start, exact admission/health, and cleanup. Failure at every later boundary
re-observes authority and restores the bridge on the correct state root; a
conflict remains inert. Nested lock tests prove acquisition/release order,
holder-loss cancellation, and sealed cleanup. A pre-seal client refuses the
sealed gate, persistent retries never remigrate, and local-only suites issue no
systemd or migration command. A detached-child proof opens both reserved gate
descriptors and observes that the exact launcher passes neither to its child.

## D035 — The legacy seal preserves the old holder and is reconstructed from durable authority

**Status:** Accepted on 2026-09-01.

**Decision:** The compatibility fence is the pair of exact 30-byte files
`tend-provision-gate-sealed-v1\n` at `provision.gate` and
`tend-provision-lock-sealed-v1\n` at `provision.lock`: owner-held, mode `0600`,
regular, nonsymlink, and single-link. They are versioned compatibility bits,
not another authority record; neither contains a transaction token, pid, path,
or credential. D029's exact persistent target marker establishes durable state
authority even before the outer receipt is repaired; the receipt confirms that
authority but its absence never permits an empty legacy gate to be recreated.

The transaction that first seals a legacy root keeps the existing empty-gate
holder script byte-for-byte unchanged. That script is part of the holder's
`/proc/<pid>/cmdline`; changing it before publication would let an older client
misclassify a live current holder as stale. The seal publisher itself takes the
legacy gate exclusively on descriptor 9 and then the persistent gate
exclusively on descriptor 8, so direct use cannot bypass the drain and all
earlier shared mutations finish in the global legacy-to-persistent order.

Under both exact holders, Tend writes and syncs token-scoped gate-seal and
lock-tombstone temporaries, hard-links the empty legacy gate to the exact
token-scoped `provision.gate.unsealed-<token>` anchor, and syncs the root. The
two-link interval prevents a newly arriving old holder from passing its empty
gate contract. Tend then atomically replaces the standing holder lock with the
lock tombstone before atomically replacing the public gate with the seal,
syncing the root at each publication boundary. The lock path is never absent:
an old holder that passed gate validation before the link but paused before
claiming ownership therefore cannot publish after current cleanup. After the
gate rename, descriptor 9 and the anchor still name the drained old inode. A
lost response adopts only this exact topology; foreign bodies, modes, links,
symlinks, temporaries, anchors, or tombstones remain untouched and fail closed.

Recovery names two distinct one-way boundaries. Exact seal temporaries before
the anchor are still pre-publication work and are never proof that sealing
succeeded. Publishing the empty-gate anchor is the forward-only recovery
boundary: once the public gate and anchor are the same two-link inode, recovery
must not restore single-link empty admission. The exact single-link public
seal plus exact single-link public lock tombstone is the fence commit point and
is the only topology an ambiguous publisher response may adopt as success.
Anchored and lock-replaced states remain incomplete until a later recovery
step forward-completes them. The observer is read-only, requires at most one
exact transaction token across every reserved cutover name, and leaves partial
or foreign near-matches inert. Under legacy authority, exact pre-anchor
temporaries may later be abandoned; persistent marker authority always
forbids recreating an empty gate.

Forward completion of an anchored or lock-replaced state takes the same
exclusive legacy then persistent gate order. For exact `anchored-v1`, it first
atomically renames the already-synced lock temporary over the holder lock,
syncs the legacy root, and requires a fresh `lock-sealed-v1` observation. From
that state it atomically renames only the already-synced exact gate temporary
over the public gate, syncs again, and requires the read-only observer to
report the committed pair. This deliberately leaves the old-gate anchor and
exact holder/closing residue alone; their removal has a separate
holder-absence proof. A pre-anchor state, swapped or aliased descriptor,
foreign persistent gate, or ambiguous observer result is not eligible and
causes no mutation.
The mutation command composes the module-owned observer bytes internally and
accepts one exact argument shape; caller-supplied validation code can never
authorize the rename.

Post-seal commands prove the sealed public gate, permanent lock tombstone, and
still-empty persistent gate. During the first transition they additionally
prove the exact unchanged legacy holder and its anchored descriptor. Release
remains persistent then legacy. The persistent holder uses normal cleanup. The
current client closes and, if necessary, signals only the exact unchanged
legacy holder, then exclusively locks both the sealed path and anchor,
re-proves holder absence, and invokes cleanup that embeds both the module-owned
holder identity and read-only observer rather than accepting caller-supplied
process identity or validation. Cleanup
first proves the exact committed pair and token-scoped residue, removes an
optional closing marker and syncs the root, removes the candidate and syncs
again, then removes the anchor last and syncs once more. Every crash prefix is
re-observed before further mutation. Foreign or multi-token residue remains
inert. A lost cleanup response is idempotent: the already-clean exact seal and
lock tombstone are adopted as `clean-v1`. A clean retry treats that pair as a
retired legacy lock, acquires only the persistent holder, and admits commands
through the read-only sealed outer fence plus the empty persistent gate. Older
holders never accept the seal and already-prevalidated holders can never
replace the tombstone.

Because the legacy gate is under `/tmp`, its bytes cannot themselves survive a
runtime-filesystem wipe. Exact persistent authority therefore makes both the
systemd unit's authority-validated `ExecStartPre` and current-client entry first
create or prove the private runtime directory, then create or adopt the exact
seal-and-tombstone pair before socket creation or daemon launch. Clean legacy
authority alone may create an empty gate, and ambiguous authority refuses.
Current production clients obtain the stable account home from a UID-matched
passwd database record rather than mutable shell `$HOME`, run one extracted
read-only authority classifier before their first runtime-root mutation, and
stop the legacy direct-launch path after reconstructing a persistent
authority's runtime fence. Explicit bounded `/tmp/tend-*` smoke roots have no
persistent home authority and retain the byte-compatible legacy test path.
Already required lingering starts the user manager without a Mac login and is
the strongest unprivileged boot ordering available.

**Tradeoff accepted:** An arbitrarily early old SSH provisioner can race the
lingering user manager immediately after `/tmp` is wiped because old code does
not consult persistent authority. Removing that residual mixed-version boot
race requires an administrator-installed tmpfiles or mount fence and is
outside this contained, no-admin reach. The relay still never routes a remote
context through the Mac: direct machine authentication and persistent state
remain authoritative, and the current user service re-establishes the runtime
fence before it advertises the devbox endpoint.

**Why:** Updating the initial holder appears simpler but breaks compatibility
at the exact moment both versions must coexist. Anchoring the old inode makes
pre-seal drain and crash cleanup observable after atomic replacement. Reusing
the migration authority for reboot reconstruction avoids inventing a second
durable source of truth.

**Behavioral proof required:** Real Linux `flock` tests prove exclusive
legacy-to-persistent drain, exact atomic publication, old-client refusal,
post-seal admission, persistent-to-legacy cleanup, and holder-loss
cancellation. An adversarial old holder paused after empty-gate validation
cannot claim the never-absent tombstoned lock. Parameterized crash tests cover
temporary-only, linked anchor, replaced lock, renamed seal, live/stale holder,
and closing-marker states. Foreign near-matches remain inert. Removing the
runtime root while exact persistent authority stands causes service prestart
and current-client entry to reconstruct the pair before daemon launch;
local-only provisioning never constructs or interprets it.

**Addition (2026-10-18), failure after the seal:** The fresh managed setup
seals under both holders through the cutover runner before it stops the
transient, keeps the stop and the service start inside that lease (the
migration takes the persistent gate itself), and releases the legacy holder
through the sealed cleanup. A lost seal answer is adopted at `sealed-v1` or
completed forward from `anchored-v1` or `lock-sealed-v1`. Before the anchor,
the empty gate still stands and the bridge restore applies unchanged. After
the seal, failure follows D034's rollback, which never unseals: legacy
authority restores the bridge on legacy state, and persistent authority starts
the service again. Recovery is forward. With legacy authority and a clean
sealed pair, the next deploy is the clean retry above, under the persistent
holder only. Published persistent state beside a still-empty legacy gate (left
by clients before this addition, whose service then refused to start) is
sealed by current-client entry before it reconstructs the retired pair.

Residue an interrupted seal or cleanup leaves names a token no later deploy
holds, so the client's own observation is ambiguous while it stands. A fresh
deploy then surveys the reserved names and runs one module-owned recovery under
the exclusive legacy gate. A token is abandoned only when no running process
of the account names it, which covers its holder, its runner and any seal,
forward completion or cleanup acting for it. Abandoned pre-anchor temporaries
and orphan holder files (a candidate or closing marker not linked to the lock)
are removed: they are never proof that sealing succeeded. Under legacy
authority this is the abandonment above, and it never recreates an empty gate.
At most one anchored token is completed forward and then cleaned through the
same cleanup, which proves its holder absent again. A stale lock stays for the
lock's own recovery. A live token, two anchored tokens, foreign bodies and
reconstruction residue are left untouched. The seal itself refuses while any
other token's names stand, so it can no longer publish a fence its own cutover
runner cannot observe. Every refusal caused by leftovers names the files and
their directory. Persistent authority reads leftovers beside a sealed or
missing gate as inert: its deploys and reconnects take no legacy holder, seal,
recovery or stop for them.

A pending cutover belongs to the build that started it. The intent pins that
build's artifact generation, the persistent candidate is that generation, and
after the seal the retired fence admits only the persistent holder, so no
transient lease can carry a new build's artifacts into the legacy root. A new
build therefore does not re-source the candidate under the sealed fence: that
would publish persistent artifacts never proven against this machine's bridge,
the custody D036 protects, and D037 defers multi-version migration. It refuses
instead, naming the starting build (from the standing daemon's health, when it
answers for the intent's generation) and itself, and says to run the starting
build once to finish the cutover; the new build then upgrades the persistent
service as usual.

## D036 — Missing active refuses ambiguous generation custody

**Status:** Accepted on 2026-09-01.

**Decision:** Transaction recovery never treats a structurally valid active
generation as proof that its predecessor is disposable. While active stands,
every exact valid `active.previous-<token>` remains rollback custody until a
later health commit; exact incoming and invalid safe residue may still be
cleaned.

When active is missing, recovery restores only an unambiguous authoritative
class: exactly one valid previous generation wins, or, if no valid previous
exists, exactly one valid incoming generation may be promoted. More than one
valid generation in the winning class fails closed before any generation is
moved or deleted. Tokens, directory iteration order, timestamps, and mtimes
never select a winner. Recovery counts from one status-checked complete name
inventory with a read-only exact-generation validator; only the unique winner
may finalize a temporary manifest before promotion. The existing
`valid | invalid | missing` success contract remains unchanged; ambiguity is a
command failure. Local contexts do not construct or execute this remote
recovery path.

**Why:** Health-before-cleanup can legitimately retain custody across a crash,
and a later interrupted promotion can therefore expose multiple valid
generations while `active` is absent. Their names prove shape, not recency or
service health. Choosing one heuristically can restore stale arbitrary code;
temporary unavailability is safer than guessed rollback authority.

**Tradeoff accepted:** Ambiguous owner-held custody requires a later
transaction-aware repair instead of automatic recovery. The durable systemd
cutover will normally clean custody immediately after health, so ambiguity is
an exceptional crash state rather than a steady-state routing choice.

**Behavioral proof required:** A valid active retains a byte-exact valid
predecessor while discarding an unpromoted incoming generation. Missing active
restores one valid predecessor ahead of incoming. Two valid previous or two
valid incoming generations refuse without moving, deleting, or rewriting
either candidate. A partial failing generation inventory and an asymmetric
manifest digest both fail closed without selecting a winner. Existing local
and legacy provisioner suites remain green.

## D037 — The sole pre-product install may use a maintenance bootstrap

**Status:** Accepted on 2026-09-02.

**Decision:** Tend's one existing pre-product remote install may cross from the
legacy direct launcher to D028's persistent devbox service through an explicit,
idempotent maintenance bootstrap. The operator accepts a short outage. The
bootstrap reuses the durable migration, machine-enrollment, service-install,
and exact-health primitives already required for new installs; it does not add
a second migration protocol or promise a live mixed-version handoff. It
publishes and validates persistent authority before retiring volatile legacy
state, and stops with evidence when that authority cannot be proven. It never
copies persistent state backward.

This exception is migration policy, not product behavior. New remote contexts
must automatically enroll and install their owning devbox endpoint. Local-only
installs never run the bootstrap and keep the existing `/h/<home>` phone path
unchanged. Seamless legacy cutover, polished rollback, credential rotation,
and multi-version migration UX are deferred until there is more than one
installed user to migrate.

The maintenance command has two explicit runs. The first uses the live Mac home
only to enroll the immutable machine route and prepares an inert service and
artifact generation. It refuses the one-way boundary while the Mac Tend app is
running. For the second run the operator also temporarily moves the known
`/Applications/Tend.app` bundle aside; an observed quit was followed by an
automatic relaunch during migration, so one process snapshot alone is not a
sufficient maintenance boundary. The command proves both the generic Tend
process/SSH-owner absence and the default bundle absence, then stops the exact
legacy daemon, migrates under the persistent gate, installs the machine
credential and relay location, restarts the user service, and proves the phone
app, session door, and daemon routes through the relay. The bundle is restored
only after that proof. Every interrupted persistent migration reruns the
migration's existing adoption path so a missing receipt cannot strand the
service.

For this sole install, the bootstrap takes one validated snapshot of the Mac's
enabled gateway document and installs it as the devbox's temporary device
authority after durable-state migration. The legacy remote state did not own a
gateway document. The staged snapshot contains the paired devices' public
grants but deliberately omits the Mac home identity and secret; phone private
keys remain only on their phones. The independently enrolled machine
credential is the devbox's only relay carrier. Pairing is refused on a machine
route. The command prints one direct machine URL that an already-paired phone
can open and bookmark without a scan or login. A hosted installation shell,
automatic route discovery, grant synchronization/revocation, and mixed
Mac-plus-devbox federation remain the fresh-install product path, not promises
of this one-user migration exception.

**Why:** Building a general zero-downtime migration framework for one known
installation delays the actual `Phone → Relay → Devbox` reach without
improving the fresh-install path. A visible maintenance command is smaller,
recoverable from the proven durable authority (and this install's explicit
salvage copy), and honest about the only migration that currently exists.

**Behavioral proof required:** A legacy devbox bootstrap produces one private
persistent state tree and credential, one enabled lingering user service, and
one relay-routable daemon with the same remote contexts. Re-running it adopts
the exact installed identity without remigration or reminting. A failure never
reports success or mutates a local-only install. A failure before receipt
publication leaves legacy state intact; success retires it as specified by
D043.

## D038 — The maintenance machine serves a phone door but never pairing authority

**Status:** Accepted on 2026-09-02 for D037's sole pre-product install.

**Decision:** D037's direct remote-context path is uniformly
`Phone → Relay → owning machine`. Its pre-enrolled machine route may therefore
carry the bundled phone application, singular device-session routes, and the
daemon APIs in addition to context-specific streams. `/v1/pair` remains a
relay-enforced `404` and is also refused by the machine gateway. Legacy
`/h/<home>/…` routing and local-only installs are unchanged. The relay wire can
carry these paths, but automatic multi-machine setup must not install this
temporary machine phone door until the isolation below is resolved.

A machine phone door holds the installation's paired-device public grants and
no home identity or home relay secret. A phone proves its existing private key
against a fresh nonce from that machine; the resulting cookie is path-scoped to
that exact `/i/<installation>/m/<machine>/` route. The independently fenced
machine credential is the endpoint's only transport credential. The machine
cannot advertise pairing codes, mutate the installation device ledger,
authenticate a home route directly, or claim a peer machine route directly.

This deliberately trusts the sole devbox to serve the UI through which its own
contexts are used. All relay paths currently share one browser origin. A
compromised machine-served script could therefore use the phone's
non-extractable IndexedDB signing key, without exporting its bytes, to answer a
nonce from a home or peer path. Path-scoped cookies do not prevent that. The
known install has no peer devbox and accepts this temporary risk; it is not the
promised multi-machine isolation of D021. Before general automatic setup, the
trusted installation shell and phone credentials must become origin- or
audience-isolated while the data path remains direct to each owning machine.

**Why:** Requiring a separate hosted installation shell before a paired phone
can open one remote context makes the critical reconnect depend on an
unfinished directory product. Serving the exact machine-scoped door makes the
route work now and preserves the simpler ownership invariant the product chose:
the phone talks to the process that owns the context. Pairing remains the
installation boundary rather than silently moving onto the devbox.

**Supersedes and refines:** D023 is superseded for the D037 install. D021 and
D022 are temporarily relaxed where they prohibited machine-served
application/session routes. Their installation pairing, route fencing, and
opaque identity requirements remain valid; D021's peer-compromise isolation is
explicitly not met by this shortcut and remains a release gate for general
multi-machine activation.

**Behavioral proof required:** With the Mac absent, an already-paired P-256
phone opens the machine app, obtains a nonce and route-scoped session, and
reaches RPC plus board data. The same machine route returns `404` for pairing,
an unpaired request returns `401`, and a restart reconnects the same fenced
machine identity. A local-only install still serves its unchanged home route.

**Amended 2026-09-24 (LD-10a): audience binding. The gate stays closed until
Brian rules on the residual below.** A phone keeps one device key. Its session
proof is version 2 and signs
`tend-session/2.<nonce>.<deviceId>.<ts>.<route>.<fingerprint>`, where `route`
is `home` or the machine route id and `fingerprint` is that route's seal
fingerprint. The phone takes both from the native connection door that pinned
the line, never from the gateway answering it. The door stamps
`tend-line-audience` on the session nonce's answer alone, drops whatever a
gateway put there, and never lets that answer be cached. The one exception is
a page a home's arm serves on its own plain listener: that origin is the arm's
alone, so the arm names its own audience on the nonce there. The home and
every machine gateway accept only a proof naming the route its door serves and
its current seal fingerprint; each gateway learns that route from the door a
request came in by — the machine's from its own credential — never from the
request. They refuse version 1 with `session-proof-outdated` (status 426, so a
page from before the audience never mistakes it for an unpaired device), and
the phone asks the person to update Tend; it never asks for a pairing code.
A device secret names no audience: it opens only the home's own doors, a
machine's route refuses it as a proof and as a bearer, and the maintenance
bootstrap copies only key-holding phones to a machine. Because every route's
page shares one origin, the door lets no page register a service worker and
marks every answer a machine serves `no-store`, so a machine's code never
stands in for one of the home's cached assets after the phone moves back.
Pairing stays refused on every machine route, and the Mac's device ledger
stays the only authority.

What this closes: a proof made by the app's own code for one route opens no
other, including when a gateway hands the page another route's nonce, and no
proof can be replayed on another route.

What it does not close: the key lives in the one browser origin every route's
page shares, and each gateway serves that page's code — the app shell, its
assets and its context views. A compromised machine can serve a script that
asks the key to sign `home.<home fingerprint>`, or a peer machine's audience,
over a nonce its own daemon took from the home on a sealed line of its own,
which needs no credential; the home then opens a full session as the phone.
Binding the audience cannot stop a signer that chooses the audience. That is
the risk D038 names above, so D021's peer-compromise isolation remains unmet.
The D037 devbox keeps its door under the risk this decision accepted for that
one install.

**Open for Brian: whether this binding lifts the gate.** Brian's 2026-09-24
ruling named audience binding as D038's precondition, and this amendment builds
it as he ruled: one key, a versioned proof naming the route and its seal, each
gateway refusing another route's proof, and no per-route origins. His ruling
did not weigh the residual above, and LD-10's outcome forbids it: no page one
machine serves may use the phone's key to open another machine or the home.
So this amendment neither declares the precondition met nor sets his ruling
aside. It asks him again, with that fact. Until he rules, D037's automatic
setup still must not install a machine phone door, and LD-10's first
acceptance criterion stays open. The rest of LD-10 waits too, because its
enrollment at normal setup turns a machine's door on. Per-route origins stay
rejected. His options:

1. Keep machine-served code out of the shared origin. The door carries only
   `/v1/` from a machine's line, the app shell and its assets come from the
   home or the native bundle, and a machine's context views run isolated
   from the origin that holds the key.
2. Take signing out of page script: a signer the native shell holds, which
   names its own door's audience. This needs a new key the page cannot use,
   so it departs from the ruling that existing phones keep theirs.
3. Accept the residual for general multi-machine setup. The gate then lifts
   with the binding as built, and this amendment records the acceptance.

**2026-09-24 follow-up ruling — Brian chose option 1.** The question above is
answered: machine-served code stays out of the origin that holds the phone's
one device key. On a selected machine, the native door serves the trusted app
shell and assets from the mobile bundle; the machine supplies only canonical
`/v1/` API data. An authored view bundle is fetched as inert text and runs in
an opaque sandboxed frame with a bounded action-only bridge, never in the
key-holding page. The audience-bound proof remains, and per-route origins and
keys remain rejected.

This resolves the isolation choice, not LD-10's release gate. Automatic
machine doors remain off until normal enrollment, device-grant sync/revoke,
Mac-off failover and the remaining authored surfaces are implemented and
reviewed with signed mobile packages. The D037 direct-browser devbox is still
the one-install exception recorded above; it is not evidence that general
machine-served browser code is isolated.

## D039 — Migration preserves already-missing exited archive transcripts

**Status:** Accepted on 2026-09-02.

**Decision:** Legacy state may contain an exited archived conversation whose
transcript file was already removed. Durable migration preserves that archive's
metadata and rewritten persistent path without fabricating transcript bytes.
Published-state validation permits this absence only when the record is both
archived and exited. A missing transcript for any live context session still
refuses the entire migration and leaves legacy authority intact.

**Why:** The sole real legacy state contains one such exited archive. Creating
an empty file would invent user data; deleting the archive record would lose
metadata. Preserving the exact pre-existing absence is the only lossless
translation, while keeping the stronger invariant for sessions that can still
be resumed or acted upon.

**Behavioral proof required:** Migration succeeds with an absent exited archive
transcript, retains the rewritten archive record, and does not create a target
file. The same absence in a live context session fails before publication.

## D040 — Maintenance readiness allows context-heavy route startup

**Status:** Accepted on 2026-09-02 for D037's maintenance bootstrap.

**Decision:** A healthy persistent daemon may need up to three minutes after a
restart to restore existing remote context processes and establish its first
hosted machine uplink. D037's bootstrap therefore keeps retrying the public
machine route for that bounded window. It does not relax acceptance: success
still requires the expected build and artifact generation, gateway mode, a
working nonce route, an unauthenticated board refusal, disabled pairing, and
the bundled HTML application.

The sole legacy migration may also retain exact, non-authoritative transition
artifacts under explicit rollback names. In particular, after the Mac client
is quarantined and the old daemon, lock, and socket are proven absent, its
expected empty runtime gate may be moved aside so the persistent service can
reconstruct the permanent sealed pair. This is an operator action for D037,
not a second automatic migration protocol. Fresh remote installs begin on the
persistent path and local-only installs never enter this flow.

**Why:** The real migrated installation restores enough context processes that
the public route appeared after the old ten-second window, even though systemd
and the local daemon were already healthy. Reporting migration failure in that
state is a false negative. Reusing the strict end-to-end probes with a larger
bounded window proves the user-visible outcome without adding readiness state.

**Behavioral proof required:** A route that remains offline for fifteen seconds
after restart and then serves the exact app/session/daemon contract succeeds.
The existing strict route assertions remain the only success condition.

## D041 — The portable daemon owns a compressed phone application

**Status:** Accepted on 2026-09-02.

**Decision:** Both native and portable Linux daemon builds embed the exact
mobile distribution as independently gzip-compressed, base64-encoded file
bytes. The runtime inflates a requested file into a response body; it never
depends on a build-machine path. The Linux daemon bundle remains bounded, with
its artifact limit raised from 1 MiB to 2 MiB to carry both the daemon and the
mobile application. Existing digest, byte-count, owner, mode, and transport
validation applies to the enlarged bundle unchanged.

**Why:** Bun's compiled native file loader can resolve embedded build paths,
but the separately transferred Linux `.mjs` cannot. The real machine route
therefore passed health and session checks while returning “phone app was not
built.” Inline compressed bytes make the single transferred artifact portable;
2 MiB is the smallest round binary bound that fits the already near-1-MiB
daemon plus the compressed current app without removing the existing cap.

**Behavioral proof required:** Embedded text and binary files survive without
their source paths and decode byte-for-byte. A production sidecar build embeds
the mobile distribution in both daemon targets, fits the 2 MiB descriptor
bound, and the hosted machine root serves HTML rather than the missing-app
response.

## D042 — Persistent devboxes upgrade through their standing systemd owner

**Status:** Accepted on 2026-09-02.

**Decision:** A current Mac client distinguishes an exact-current persistent
devbox service from an exact-outdated one. Exact-current remains a read-only
adoption. Exact-outdated is admitted only after the unit, stable main process,
active generation, and health generation agree with each other; a generic
adoption failure is never treated as permission to mutate.

The outdated service upgrades under its existing persistent provision lock.
Tend stages the packaged artifacts, stops the exact systemd user unit, retains
the previous active generation, publishes the candidate, and starts that same
unit. Stopping before the filesystem swap is part of the protocol: every
pre-start crash state is quiescent, so a fresh client never has to interpret an
old process running from a renamed generation. Only an exact candidate
service/process/active/health proof permits previous-generation cleanup and
socket forwarding. Candidate start or health failure stops the unit, restores
the byte-bound predecessor, starts and proves it, and still reports the
candidate failure.

A fresh deployment also resumes the three durable interruption states under
the same lock. Missing active restores its sole valid predecessor; a promoted
desired candidate with a quiescent unit and sole predecessor rolls back before
retry; and a healthy desired service with retained predecessor custody commits
that predecessor before forwarding. A running unhealthy candidate may roll
back only after its exact unit, stable PID, process receipt, desired active
bytes, and sole predecessor are all proved. The ordinary systemd
`activating/auto-restart` restart state is admitted only with no main
process, exact desired active bytes, and sole predecessor custody; under the
lock Tend re-proves the exact unit bytes, stops it, proves quiescence, and
restores. Quiescence is `inactive/dead` or `failed/failed` with no main
process: a daemon that exits non-zero while systemd stops it leaves the unit
`failed`, `systemctl stop` does not clear that, and `systemctl start` runs
from it (the unit sets `StartLimitIntervalSec=0`), so a failed unit is a
stopped unit and a deploy proceeds from it instead of refusing every retry
(2026-10-14 incident). A
unit prerequisite failure is terminal for that attempt and can never fall
through into a lifecycle-state recovery branch. When a later build finds a healthy
older active with retained custody, that exact health is the prior cutover's
commit: Tend cleans the sole predecessor before beginning the next upgrade.
Ambiguous custody remains mutation-free. Persistent authority never uses
direct PID retirement or the detached legacy launcher. Legacy remote
provisioning and local-computer phone routing are unchanged.

**Why:** Persistent authority is the durable Mac-off path, but the current
client previously implemented it as exact-adopt-only. Installing a newer Mac
app therefore turned a healthy older devbox into “machine unreachable” before
any updater ran. Reusing the existing artifact transaction while adapting only
activation to systemd preserves one supervisor and the rollback custody the
transaction already models.

**Behavioral proof required:** An exact old service upgrades in the order
systemd stop, publish, systemd start, exact proof, cleanup, and forward, with no
direct retire or detached start. Candidate health failure stops the unit,
restores and proves the predecessor, never cleans rollback custody, and never
forwards. Fresh provisioner instances converge after losing the client at the
move, promote, healthy-start, and restart-backoff boundaries. A healthy middle
generation commits an older retained predecessor before upgrading to the next
generation. Exact-current adoption remains metadata-only, inconsistent
persistent custody remains mutation-free, and the existing legacy and local
suites remain green.

## D043 — Persistent migration retires volatile session state

**Status:** Accepted on 2026-09-02.

**Decision:** A persistent remote daemon keeps its socket and retired legacy
provisioning fence under `/tmp/tend-daemon-<uid>`, but no session or hosted
context state. The authoritative `state-document.json`, conversation
transcripts, hosted contexts and staging, context pins, gateway document, and
relay address live only under the daemon's private persistent state directory.

The v1 migration retires those exact legacy state entries only after the
persistent generation, migration marker, and receipt have all been validated.
It performs the same idempotent retirement when adopting an already-published
persistent authority, which repairs installs migrated by an earlier build.
The runtime root itself and its socket, lock, gate, active executable, artifact
cache, and derived adapters remain untouched. A linked, foreign-owned, or
wrong-kind legacy entry refuses retirement rather than following or deleting
it.

**Why:** Copying state to persistent storage fixed future writes but left a
complete stale session tree in `/tmp`. Besides violating the durability model,
that duplicate made the old volatile layout appear authoritative during
incident diagnosis. Receipt-first retirement preserves the crash boundary: a
failure before durable authority leaves legacy state intact, while a failure
during retirement retries from the already-proven persistent side.

**Behavioral proof required:** Initial publication and later adoption both
remove only the exact legacy state entries while persistent transcripts remain
readable and runtime-only files survive. A symlinked legacy entry is refused
without touching its target. Failures before state or receipt publication keep
the legacy source intact. On the real devbox, no transcript or state document
remains below `/tmp/tend-daemon-<uid>`, the systemd service reads the persistent
paths, and the machine relay route continues serving the same daemon after a
restart.

## D044 — Every relay carrier proves application-level liveness

**Status:** Accepted on 2026-09-02.

**Decision:** D030's shared carrier sends an application `ping` thirty seconds
after the authenticated `hello` and requires the relay to return the exact
nonce in a `pong` within ten seconds. A missed acknowledgement cancels carried
work, retires the apparently-open socket, and enters the existing reconnect
ladder. A valid acknowledgement schedules the next probe without changing
ownership generation. The rule applies equally to legacy home and direct
machine adapters; it does not merge their authentication or capabilities.

**Why:** TCP and WebSocket state can remain locally open after the Cloudflare
edge has lost the Durable Object route. Waiting only for `close` or `error`
therefore leaves a healthy daemon unreachable indefinitely. Cloudflare's
hibernation API cannot originate protocol pings, while an authenticated control
frame works in both Worker and Bun runtimes.

**Behavioral proof required:** An open fake socket whose peer stops answering
is closed and redialed; an exact pong keeps one connection; the relay answers
only a valid authenticated nonce; existing home and machine routing suites
remain unchanged.

## D045 — iOS may select only an exact direct-machine route

**Status:** Accepted on 2026-09-02 for D037's pre-product install.

**Decision:** The mobile shell consumes one native iOS opened URL and hands it
to the launcher. It accepts only this deployment's relay origin and the exact
`/i/<installation>/m/<machine>/` base with canonical 26-character identifiers,
no credentials, query, or fragment. A validated route replaces the remembered
target before reachability probing. Existing legacy `/h` storage remains
readable but is never inferred or migrated into a machine route. A registered
`tend://open?url=…` wrapper exists only to drive the same opened-event boundary
in Simulator; its nested URL passes the identical validator.

**Why:** A physical payload launch previously had no native-to-page contract,
so the shell silently reopened its remembered Mac route. Persisting only after
a successful probe would also lose the user's explicit selection during the
very outage that reconnect is meant to survive. Broad arbitrary-URL intake
would turn the shell into an open redirect and could expose device credentials
to another origin.

**Behavioral proof required:** Parser tests accept the canonical direct route
and reject foreign origins, legacy homes, malformed identifiers, queries, and
fragments. The packaged iPad Simulator app accepts the wrapper, reaches that
route's reconnect document during an outage, and returns to the same route on
a cold launch without another URL.

## D050 — One door: the sealed channel through a route relay

**Status:** Accepted on 2026-10-10 by Brian's rulings 1–7 in the plan.

**Decision:** No daemon listener answers a phone outside a sealed `/pipe`, and
that LAN listener ships switched off. A phone holds one kind of credential: a
non-extractable P-256 key it proved at pairing — the pairing request carries
the key's signature over the one-use code and the home's seal fingerprint, and
a key whose sender did not sign is refused without spending the code — and a
refused session makes it forget every saved trust and show the QR. The phone reaches HOME and every
machine only through a route relay, which knows each endpoint only as a route
id derived from that endpoint's own signing key. Each endpoint owns one P-256
ECDSA relay key: HOME mints its own at first boot into `gateway.json`
`relayKey`; each devbox mints its own during SSH activation into
`machine-endpoint-v2.json` and reports only its public route, which the Mac
records. The endpoint proves route ownership to the relay by signing its
challenge; the private key never leaves its machine. The relay stores nothing
durable, sees no installation id, and holds no secret. Every machine re-enrolls
over the SSH activation it already uses. No build from before the cutover can
be rolled back to, updated to, or selected for a devbox.

**Why:** Each cut deletes a class of states rather than adding a rule. Removing
every plaintext door deletes the states where a listener answers without the
seal and where a captured credential stands in for a key. Giving each endpoint
its own relay key, and making the route the hash of that key, deletes the
shared-secret states: there is no home secret to leak, no enrollment that makes
one machine vouch for another, and no fence that must persist to keep a stale
credential off a route. A relay that stores nothing deletes the states where a
disconnection or a restart leaves a route claimed by a key that no longer holds
it. Dropping the pre-cutover grants at first boot deletes the states where an old
credential outlives the door that admitted it.

**Supersedes:** D037's maintenance bootstrap is deleted; machines re-enroll
through the ordinary SSH activation. The first boot past the cutover drops every
pre-cutover phone grant. D038's machine route grammar
`/i/<installation>/m/<machine>/` is replaced by `/r/<route>/`; D038's option-1
isolation — the native door serves the trusted shell itself — is unchanged.
D010/D016–D019/D022/D025/D026's relay fences no longer exist.

**Behavioral proof required:** `apps/relay/route-relay.test.ts` — "two
independently created installations on one relay reach only their own routes",
"a claim by a key that does not own the route is refused", "a cross-tenant claim
is refused", "a replayed claim is refused", "the endpoint door's transitions are
exact", "nothing the relay receives or keeps names an installation or links two
machines", and "a fresh relay knows no route until its key holder claims again".
`apps/daemon/src/phone/phone-gateway-arm.test.ts` — "every arm listener answers
no plaintext, loopback included", "a canary through the arm's sealed line
never crosses in plaintext", and "pairing refuses a public key its sender did
not sign the code with, and spends no code". `apps/daemon/src/phone/phone-gateway.test.ts` —
"with the LAN line off, enabling opens no listener and names only the relay
line", "pairing without a P-256 key is refused on every door and spends no
code", and "the first boot past the cutover drops every pre-cutover phone
grant". `apps/daemon/src/phone/home-link.test.ts` — "two homes on one route
relay never answer each other's phones".
`apps/daemon/src/machines/machine-link.test.ts` — "a machine claims its route
with its own key and serves a sealed pipe with HOME absent".
`apps/daemon/src/machines/managed-phone-maintenance.test.ts` — "the devbox mints
its own endpoint key only inside an activation and reports only its route" and
"a pre-cutover phone route retires to inert and nothing else is touched".
`packages/renderer/src/client/use-phone-credential.test.ts` — "a refused session
forgets every saved store and shows the QR without minting a key".
`apps/cli/src/cli.test.ts` — "a rollback target older than the cutover is
refused before anything moves".

## In-flight decisions

New decisions are appended here before their implementation. Review findings
that change product behavior, trust boundaries, ownership, or public wire
contracts must either become a decision entry or be declined with the reason
recorded here.

### D046 — Board guidance states practices and a tool catalogue, and prescribes no route

**Status:** Proposed on 2026-09-15 with this change; accepted on merge.

**Decision:** The rules for a drawing live in the always-on `tend-board` skill,
not only in the on-demand pairing skill, and they are practices about the text
an agent writes before it calls anything: one diagram answers one question and a
second question is a second diagram; a node label is a noun or verb phrase of at
most 5 words / 40 characters; a sentence is a second node plus an edge label;
every node sits on an edge; the relation rides the edge in 1–3 words; arrows
bind to shape ids, never to hand-placed points; a new box or diagram is placed
beside existing content, never on top of it; a review finding is a colour or one
more node and never words appended to an existing label; one patch per
intention. The skill then lists the tools with what each is good at —
`board.patch` for any shape and every change to a drawing that exists,
`boardFlowchart` where a context publishes it for flowchart source becoming
routed native shapes, `boardPlace` for one box beside another — **without
ranking them and without a size threshold that routes the agent to one of
them**. The agent reads its catalogue and picks. The image is one line at the
end: look once, fix only what the text could not show.

**Why:** Agents drew boards as documents (labels of 90–335 characters,
unconnected tag rows, findings appended into labels) because the always-on skill
was API mechanics and the design rules were in a skill they loaded only after
being told. Telling an agent to draw and then inspect its own drawing does not
help a model that cannot read its own PNG, so the rules are about the text. An
earlier draft of this decision made flowchart source the default route for any
diagram above four nodes; Brian rejected that on review — a capable model can
write a great deal of Mermaid, including several diagrams at once, and a
prescribed route caps it below what it can already do. Good practices plus an
honest catalogue leave the choice where the evidence is.

**Behavioral proof required:** The bundled `tend-board` source carries the
practices, the tool catalogue and the one-line image check, and ranks no tool;
the pairing source references the practices without restating them. A fresh
conversation asked for a diagram draws labels within the limit, connects every
node, and is free to choose how it draws.

### D047 — A drawing made from source is changed through a difference, and the source is never stored

**Status:** Proposed on 2026-09-16 with this change; accepted on merge.

**Decision:** A flowchart inserted from Mermaid source can be read back as
source from the shapes under its namespace (`flowchartSource`) and changed by
handing over the whole source as it should now read (`reviseFlowchart`). The
board stores nothing beside the shapes: the source is derived on every read and
discarded on every write. A revision is a difference keyed on node ID and
directed pair, so a node or arrow that stays keeps every field the source has
no words for — position, size, colour, link, route and bends — and only the
fields the source owns change: label, kind, and the set of nodes and edges. The
reader lists those wordless facts beside the source as `unsaid`, and refuses
rather than guesses when a hand edit left a shape it cannot honestly spell,
naming the shape and pointing at `board.patch`. Both remain items in the tool
catalogue beside `board.patch`, unranked (D046).

**Why:** WB-06 named two options — reconstruct source from shapes, or store the
source redundantly — and the questions each raised: what survives a round trip,
which copy is truth once the user moves a box by hand, whether a re-insertion
replaces or adds beside. Storing the source creates a second truth that goes
stale on the first drag and a reader who cannot tell. Reconstructing and
re-inserting loses every hand edit. A difference keyed on identity needs neither:
there is one truth, and the round trip never writes anything the source did not
change. It also matches how an agent already edits code — a whole file back,
only the hunks applied.

**Behavioral proof required:** `examples/board-authoring/flowchart-revision.test.ts`
shows, through the daemon's pure patcher, a relabelled node keeping the position
and colour it was given by hand, a relabelled arrow keeping its bend, unchanged
source producing no ops, dropped nodes removed with their arrows first, new nodes
placed relative to the nodes that stayed, and every refusal. The bundled
`tend-board` skill names both tools and no longer calls `board.patch` the only
way to change a drawing.

### D048 — Relay authentication has a silent deadline and an active one

**Status:** Accepted on 2026-09-21.

**Decision:** A hosts socket that never authenticates is closed `4401 auth first`
after five silent seconds (`RELAY_AUTH_GRACE_MS`). The first complete,
structurally valid `auth` or `machine-auth` frame cancels that budget exactly
once and replaces it with a ten-second active operation budget
(`RELAY_AUTH_OPERATION_MS`) covering the digest and the ownership authority.
Arbitrary bytes, malformed frames and repeated auth messages never extend
either deadline, and a second valid frame is not admitted twice. At most 64
admitted operations run relay-wide (`RELAY_AUTH_OPERATIONS_MAX`); excess
sockets are closed `4430` as too many pending authentications — a transient
close the daemon backs off from, never a terminal refusal — and an
operation's slot is released only when it actually settles, so a stuck
authority cannot mint unbounded replacements.

An admitted operation whose deadline passes is closed `4409` with a specific
reason (`home authentication timed out` / `machine authentication timed out`)
and a diagnostic line; it is never presented as the silent `auth first`. The
socket is marked ended before a delayed authority can publish, every later
fence and identity check still runs after each await, and a late result is
discarded.

The Worker persists the pending phase and absolute deadline on an
unauthenticated socket before it waits for messages, replaces that attachment
when a home or machine authenticates, and recognizes a pending attachment
before its authenticated restores. A reconstructed silence keeps its remaining
deadline — it never restarts a fresh five seconds — and a reconstructed active
operation has no recoverable work: it keeps its original deadline and fails
explicitly at expiry without re-running authentication. The Durable Object
alarm always schedules the earliest pending deadline, serialized so a late old
schedule cannot restore a superseded one; auth success and close remove the
deadline and recompute. An adopted or authenticated socket is never closed by a
stale alarm. Pending attachments carry no secret.

The daemon's `RELAY_LINK_HELLO_DEADLINE_MS` is twenty seconds, longer than the
relay's own worst case (five silent plus ten active), so admission near either
budget still fits. A relay that times an admitted authentication out closes the
socket; the daemon surfaces the reason in link status and the diagnostic log and
redials on its existing bounded ladder, never at once.

**Why:** A single five-second limit over the whole authentication process turns
a legitimately slow authority into a reproducible close/retry loop, while
treating any running operation as if it were silent lets a stuck authority tie
up unbounded replacements and lets hibernation forget the socket entirely. Two
phases keep the fast disposal of silent sockets without punishing slow ones, and
the alarm keeps the silent bound true across a nap.

**Behavioral proof required:** Injected clocks prove silent expiry, one-time
budget replacement, no extension by arbitrary, malformed or repeated frames, a
stale silent deadline that cannot end an admitted or authenticated socket, an
authority answering after five silent seconds but inside the active budget, the
64-operation cap holding until settlement, and a late authority result that
cannot publish. Reconstruction proves a pending deadline survives at its
absolute time, an active attachment fails explicitly at its original deadline,
a delayed alarm never closes an adopted socket, and malformed attachments are
refused. `bun run check-types:core`, `bun run check-deps`, and the relay and
home-link suites stay green. Production hibernation remains a runtime proof,
not a core one.

### D049 — A planned stop cancels authored work and fits one shutdown budget

On 2026-10-14 a deploy's SIGTERM left the devbox daemon `failed`: the drain was
abandoned after five seconds with "admitted work never settled", and every
phase behind the one that held it — sessions, merger, writer — never drained.
Authored loop passes were joined until they settled and had no way to hear the
stop, and several owners each allowed themselves five seconds inside a
five-second total.

A stop now reaches authored code as `ctx.signal`, an ordinary `AbortSignal` on
the props every closure already receives: a loop pass's aborts when its loop
stops, every other closure's when the activation begins to retire. A pass that
ignores it is let go at `OWNER_STOP_BOUND_MS` and logged by station; letting
it go is not a failure. One module, `apps/daemon/src/runtime/shutdown-budget.ts`,
owns the five-second grace; per-phase deadlines and every owner's shutdown
stop bound derive from it. `runtime.shutdown` abandons a phase at its deadline
and begins the next, so the writer always drains. A stop in which every phase
drained exits 0; a failed or abandoned phase, or a fatal error, exits 1 naming
the phases.

The short bounds belong to the shutdown alone. Every stop callback a scope
runs receives a required `StopReason` — `"shutdown"` inside the drain,
`"ordinary"` otherwise — and an owner whose grace matters chooses its bounds
from it. An agent program put to rest, archived, switched or refreshed keeps
its ordinary grace (SIGKILL after 2 s, a 5 s drain) so it can save its
session; only the shutdown drain stops it within `OWNER_STOP_BOUND_MS`. The
terminal runtime likewise keeps its 5 s adapter bound for ordinary calls and
cuts every call still waiting at `OWNER_STOP_BOUND_MS` once its shutdown
begins.

**Why:** Authors write plain `async`/`await`, so cancellation has to be the
platform's ordinary signal, not an Effect interruption they cannot see. A
deadline per phase instead of one over the whole drain is what keeps a stuck
owner from costing the durable writes queued behind it. Deriving the bounds
from one grace makes "fits inside the supervisor's SIGKILL window" checkable
in one place.

**Behavioral proof required:** On injected clocks: an abandoned phase is
named and every later phase still drains, the writer last; unused phase time
carries forward; a planned stop whose owners finish exits 0 and an abandoned
phase exits 1 naming it (`daemon-runtime.test.ts`, `daemon-sidecar.test.ts`).
A loop stop aborts the running pass's signal and a pass that honours it ends
the stop at once; a pass that ignores it is released at the bound, logged
with its station named, and the shutdown stays clean (`loop-host.test.ts`,
`foreign-work.test.ts`). An activation's signal aborts as it begins to
retire, and an action's `ctx` carries it (`station-activation.test.ts`,
`station-hosting.test.ts`). A stop hears `"ordinary"` from a lone close and
`"shutdown"` from the drain (`daemon-runtime.test.ts`); an ordinary agent
program stop waits 2 s before SIGKILL and a shutdown one escalates within the
owner bound (`child.test.ts`); a shutdown cuts waiting terminal adapter calls
at the owner bound (`session-host.test.ts`); a PRs GitHub read's retry pause
and command end when the pass's signal aborts (`prs/io.test.ts`).

### D051 — A machine may remove a phone on its own; only HOME grants

**Status:** Accepted on 2026-10-14 by Brian's ruling on MRA unit 3.

**Decision:** A machine's device grants have two writers with opposite powers.
HOME writes the projection: the complete revision of paired public keys it
sends over the managed channel, which is the only way a phone is ever granted.
The machine's own user writes removals: `devices.revoke` on the machine's
daemon takes the id out of that machine's verifier at once, with HOME on or
off, and keeps it out for good. The removal is monotonic on that machine — it
lives beside HOME's projection in `machine-device-revocations-v1.json`, and no
later HOME revision that still lists the id lets it verify there again. A
phone that should come back is paired again at HOME and arrives under a fresh
id. The machine still acknowledges HOME's exact revision and digest, so HOME's
grant sync converges whatever the machine has removed. The machine gateway
refuses a revoke of its own; the grant owner is the only machine-side writer.

**Why:** Revocation must work where the phone is used, including on a peer
while the Mac is asleep or gone; waiting on HOME leaves a lost phone inside a
devbox for as long as HOME is off. Letting the machine only remove keeps the
installation the one pairing authority — a compromised or confused machine can
shut a phone out of itself but can never let one in. Keeping the removal beside
HOME's projection, rather than editing it, keeps HOME's acknowledgment exact,
so an unreachable peer is still the only thing HOME reports pending.

**Behavioral proof required:**
`apps/daemon/src/machines/machine-device-grants.test.ts` — "a device revoked at
the machine with HOME off is refused there at once, and HOME's later projection
that still lists it does not bring it back", "a machine's own revoke survives a
restart", and "the machine only removes: it cannot revoke a device it does not
verify, and granting still needs HOME's capability".
`apps/daemon/src/phone/machine-grant-verifier.test.ts` — "a phone revoked at
the machine with HOME off loses its session at once and cannot open another".
`apps/daemon/src/machines/home-machine-grant-sync.test.ts` — "a HOME revocation
reaches every peer it can reach, an unreachable peer stays pending until it
acknowledges, and a retry commits nothing twice" and "a peer that removed a
phone while HOME was off still acknowledges HOME's projection, and the phone
stays out".

### D052 — An upgrade under an unpinned marker starts the candidate inert; recovery runs on the active generation; restore is proved before the stop

**Status:** Proposed on 2026-10-17 with this change; accepted on merge.

**Decision:** A pending phone activation never ties a devbox to the generation
that wrote its marker. Recovery reads the generation the devbox has active and
retires the marker's files with that runtime, whatever build the Mac now
desires. A persistent upgrade whose phone files stand under an activation marker
and an unpinned endpoint starts the candidate, and the candidate starts inert
because startup denies the phone credential while the marker stands. A pinned
endpoint is never proved by a marker: its upgrade still needs the inert files or
the exact standing route. Before recovery stops anything it asks the active
runtime to prove the marker's files retirable, with the same parsed comparisons
retirement makes; a refusal leaves the daemon up and inert and the managed
client fenced. A failure after the stop starts the daemon again, inert under the
marker. When recovery refuses and the devbox is not yet on the Mac's generation,
the Mac deploys that generation inert under the marker so the next pass recovers
with the newer runtime; once the devbox runs the Mac's generation, a refusal
deploys nothing and only reports.

**Why:** The marker held two jobs — keeping the phone inert and naming a
generation — and the second one deadlocked a devbox whose runtime could not
retire its own files: recovery needed the newer runtime, and the upgrade that
would bring it refused while the marker stood (2026-10-17 dev-brian incident).
The marker alone is what keeps startup inert, so the generation it names adds
no safety. Proving retirement before the stop turns a recovery that can never
succeed into a standing refusal instead of a stop and restart on every
supervisor pass. Keeping pinned endpoints on their route proof keeps the
transient probe's authority, which still requires the marker's generation,
unreachable under an upgrade.

**Behavioral proof required:**
`apps/daemon/src/machines/pending-phone-recovery.test.ts` — "dev-brian as it
stands recovers without a manual step once the Mac runs the fixed build",
"files whose values differ for good are never retired, and the devbox is neither
stopped nor restarted on any pass", and "a retirement refused after the stop
restarts the daemon inert on its own, without a deploy".
`apps/daemon/src/machines/machine-provisioner.test.ts` — "pending recovery runs
on the generation the devbox has active, whatever build the Mac now desires",
"an upgrade under a standing activation marker starts the candidate inert beside
the marker's phone files", "an upgrade whose phone files stand without a marker
or a provable route never starts the candidate and keeps its predecessor", and
"an upgrade under a pinned route never takes a standing marker as proof, so the
candidate is not started".
`apps/daemon/src/machines/managed-phone-activation-recovery.test.ts` — "files
that can never be retired refuse the recovery before the stop, so nothing is
stopped or restarted".
`apps/daemon/src/machines/managed-phone-maintenance.test.ts` — "the restore
check proves the marker's files retirable without touching them, and refuses
where restore would".
