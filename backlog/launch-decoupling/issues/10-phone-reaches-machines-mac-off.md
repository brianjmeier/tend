# LD-10 — A phone reaches any remote machine with the Mac off

ID: LD-10
Status: ready-for-agent
Type: feature
Priority: launch (Brian chose "Automatic" for launch, 2026-09-23)
Created: 2026-09-23
Blocked by: none (D038's precondition is this ticket's first criterion)
Spec: [Launch decoupling](../spec.md)
Was: LD-07 (closed 2026-09-23). Its review found the Mac-off path works for one machine only.
Difficulty: L. If it cannot be one PR, split it in two: LD-10a (the D038 precondition, enrollment and key sync), then LD-10b (the machine link and phone failover).
Model: Opus 5.5
Effort: xhigh (security: device keys, origins, relay routes)

## Problem

The relay and the seal already carry phone → remote machine with the Mac off.
The relay forwards a machine pipe without consulting the home
(`apps/relay/relay-core.ts:470-480`, `:1144-1180`), and the remote daemon seals
with its own gateway key (`apps/daemon/src/bootstrap/daemon-sidecar.ts:649-660`).
`apps/daemon/src/phone/phone-home-sidecar.test.ts:475` proves it: "a paired
phone reaches a credentialed devbox directly with the Mac absent". Only
enrollment (`POST /_tend/v1/machine-enroll`, `relay-core.ts:677-685`) needs the
Mac's live home.

Only Brian's devbox has that direct route. It got the route from the one-time
D037 maintenance command (`tooling/maintenance/bootstrap-remote.ts`, run from
the paired Mac). A machine added the normal way (`ssh({host})`) never gets a
route, so a stranger's phone reaches their remote machine only while their Mac
is on. Four pieces are not built:

1. **Automatic enrollment at normal machine setup (D037).**
   - The one caller of `enrollMachineEndpoint` is
     `apps/daemon/src/machines/remote-maintenance-bootstrap-ssh.ts:468`.
   - The only writer of the machine credential is `publishCredential` (`:603`).
   - The ordinary provisioner (`machine-provisioner.ts`) never enrolls and
     never writes the credential. Its plan names the credential path
     (`remote-daemon-plan.ts:100-101`), but nothing fills it.
   - D037 already requires this step: "New remote contexts must automatically
     enroll and install their owning devbox endpoint."
2. **Per-machine phone key sync and revoke.**
   - The bootstrap copies the Mac's paired devices into the machine's gateway
     document once (`remote-maintenance-bootstrap-ssh.ts:405-417`).
   - Nothing syncs them afterwards, and nothing revokes them.
     `docs/mobile-connections.md:21-26` says so.
   - Pairing on a machine route is refused (`phone-gateway.ts:1084`, D038),
     and that refusal stays.
3. **Handing the phone the machine link without a command line.**
   - The bootstrap prints `https://<relay>/i/<inst>/m/<route>/#key=<fingerprint>`
     (`remote-maintenance-bootstrap-ssh.ts:644`).
   - The phone accepts it only as an opened link
     (`apps/mobile/bootstrap/pair-url.js:52-84`, `launcher.js:325-339`).
   - No screen in the desktop app or the phone app produces the link.
4. **The phone choosing a destination when the Mac is unreachable.**
   - `createDestinationStore` remembers either the home's sealed line or one
     machine's (`apps/mobile/bootstrap/connection-model.js:41-70`).
     Remembering one removes the other (`:69`).
   - The native shell also holds one selection at a time
     (`native/tend-shell/src/connection/mod.rs:25`).
   - A phone on the home gets `4502 home-away` when the Mac is off and never
     falls back.

Before any of this ships there is a security precondition. D038
(`docs/decisions.md`, "The maintenance machine serves a phone door but never
pairing authority") says automatic multi-machine setup "must not install this
temporary machine phone door" until the phone's credentials are isolated by
origin or audience. See criterion 1.

Evidence: `scratchpad/ld07-facts.md` of session 013KaDYUPBW3wtypEzH7dTjp,
and the commit that closed LD-07 (closed 2026-09-23). That commit deleted
LD-07's ticket file, and `git log -- backlog/launch-decoupling/issues/07-drop-page-door.md`
shows it.

## Brian's decision (2026-09-23)

> "Automatic" — when Tend sets up any remote machine (Mac on, once), it
> registers that machine with the relay (enrollment), gives it the phones the
> Mac has paired and keeps that list in step (sync and revoke), and when the
> Mac is unreachable the phone switches to that machine by itself and shows
> its stations.

He chose this over two other options: a per-machine link the person opens
once and then picks from, or no Mac-off reach at launch.

## Outcome

A stranger sets up a remote machine in Tend the ordinary way, with the Mac on,
once. Nothing more is asked of them. Their paired phone can then reach that
machine through the relay with the Mac off. When the Mac is unreachable the
phone switches to the machine by itself and shows that machine's stations.
When the Mac comes back, the phone returns to the Mac's full board. A phone
paired or revoked on the Mac is added to or removed from every machine. No
machine can pair a phone, and no page one machine serves can use the phone's
key to open another machine or the home.

## Acceptance criteria

- [ ] **D038 precondition, first.** Phone credentials are isolated by origin
  or audience before automatic setup installs any machine phone door.
  - *Checked 2026-09-23 against main 615df5b3: the native launcher does not
    satisfy this yet.*
    - It isolates installations from each other: `selection_identity` in
      `native/tend-shell/src/connection/mod.rs:166-193` gives each
      installation its own 127.0.0.1 port.
    - The home and every machine of one installation share one origin. The
      test `home_and_machine_share_only_their_derived_installation_origin`
      (`:310`) pins that on purpose, so the device key in that origin's
      IndexedDB (`apps/mobile/web/src/main.tsx:32`) signs for all of them.
    - The signed proof is `${nonce}.${deviceId}.${ts}`
      (`packages/renderer/src/shell/device-credential.ts:152`). It names no
      audience.
    - So a page served by one machine can still answer a nonce taken from
      the home or from a peer machine. That is the D038 risk.
  - Close the gap in one of two ways, and record the choice as an amendment
    to D038 in `docs/decisions.md`:
    - bind the audience: the signed message names the route and the seal
      fingerprint, the gateway checks both, and a key cannot be used from a
      page of another route; or
    - give each route its own origin and its own device key, and have the
      grant sync (criterion 3) carry each key to its own route.
  - Proof: a test in which a proof signed for the home, or for machine A, is
    refused by machine B and by the home, and the same proof succeeds on its
    own route. It must fail on main today.
- [ ] **Enrollment at normal setup.**
  - The ordinary provisioner enrolls the machine route with the Mac's live
    home, installs the machine credential at the path
    `remote-daemon-plan.ts` names, and turns on the machine's phone door.
  - It reuses the bootstrap's primitives (`enrollMachineEndpoint`,
    `publishCredential`) and does not copy them.
  - It is idempotent: a rerun adopts the existing identity without reminting.
  - A local-only install never enrolls.
  - Proof: provisioner tests on a fixture machine for a first setup, a rerun
    and local-only. Then the Mac-absent sidecar test from
    `phone-home-sidecar.test.ts:475`, run against a machine set up by the
    ordinary provisioner rather than the bootstrap.
- [ ] **Key sync and revoke.**
  - The Mac's device ledger stays the only authority.
  - A phone paired on the Mac reaches every enrolled machine's gateway
    document.
  - A revoked phone is removed from every machine, and its next session proof
    on a machine route is refused.
  - A machine that was unreachable during a change catches up on its next
    connection to the Mac.
  - A machine route still refuses pairing and cannot change the ledger.
  - Proof: daemon tests for pair → grant present, revoke → refused, offline
    machine → caught up, and machine pair → refused.
- [ ] **Machine links reach the phone without a command line.**
  - While the phone is on the Mac's home, it learns each enrolled machine's
    route and seal fingerprint over the sealed home line, and remembers them.
  - The phone opens no URL, runs no CLI and scans no second QR.
  - A rekeyed machine's old pin is still refused, as it is today.
  - Proof: a connection-model and launcher test in which, after pairing and
    one machine setup, the destination store holds the home plus that machine.
- [ ] **The phone switches when the Mac is unreachable.**
  - The destination store keeps the home and the machines side by side.
    Remembering one no longer removes the other (`connection-model.js:69`).
  - On `4502 home-away`, or when the home line cannot be dialed, the phone
    switches to a machine and shows that machine's stations.
  - When the home is back, it returns to the home.
  - It says which machine it is on, and that the Mac is away.
  - Proof: `connection-model` unit tests for the order of choice and the
    switch back. Then a sidecar test with `relay.connectedHomes()` equal to
    `[]` that reads the machine's board through the phone's choice of route.
- [ ] **Visual proof.** A video under `../evidence/` of the phone switching to
  the machine with the Mac off, run on the local Docker devbox (allowed
  2026-09-23; systemd and sshd in a container, torn down afterwards). It
  shows:
  - the machine set up through the ordinary path with the Mac on;
  - the phone paired;
  - the Mac's daemon stopped;
  - the phone switching by itself and showing the devbox's stations;
  - the Mac restarted and the phone returning.

  Name the phone surface used (simulator, emulator, or the mobile web bundle
  at phone size if no simulator runs in the container).
- [ ] **Docs.**
  - `docs/mobile-connections.md:21-26` and D037's deferred list ("automatic
    route discovery, grant synchronization/revocation, and mixed Mac-plus-devbox
    federation") describe what is now built.
  - The maintenance bootstrap is either routed through the same enrollment
    path or noted as the D037 exception it remains.

## Open questions

- With more than one machine, which does the phone pick first? Default,
  isolated and easy to change: the machine it used last, with the others one
  tap away.
- A revocation made while a machine is unreachable stays pending until that
  machine reconnects. Should Settings show which machine has not received it?
  Default: yes, one line per machine.

## Comments

2026-09-23 — Filed after LD-07 closed. The LD-07 review found that the
transport already works with the Mac off, but only for the D037 devbox. Brian
answered "Automatic" (see `backlog/decisions.md`, 2026-09-23).
