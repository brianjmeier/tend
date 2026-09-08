# Mobile connections

The mobile connection has three independent facts. A successful check of one
does not prove the others.

| Fact | Owner | Meaning |
| --- | --- | --- |
| Selected destination | Bundled launcher | The exact daemon page or sealed connection to reopen. |
| Pairing authority | Installation gateway | The endpoint that accepts a pairing code and enrols a device. |
| Device grant | Authenticating daemon | The public key this daemon accepts when the phone proves possession of its private key. |

`/h/<home>/` reaches the installation gateway. A code lookup names this pairing
authority. `/i/<installation>/m/<machine>/` reaches one machine directly; it is
not an obsolete spelling of `/h/`. Changing between them changes which daemon
serves the phone and therefore which contexts it sees.

Under [D037 and D038](decisions.md#d037--the-sole-pre-product-install-may-use-a-maintenance-bootstrap),
the existing maintenance devbox serves its own phone app and authenticates
existing public device grants. It refuses pairing. Pairing a new key with the
installation does not automatically add that key to this devbox. Automatic
grant synchronization and an installation-wide phone surface remain outside
this maintenance path.

## Code ownership

- `apps/mobile/bootstrap/pair-url.js` parses addresses, invitations and native
  incoming URLs. It does not select or persist a connection.
- `apps/mobile/bootstrap/connection-model.js` distinguishes machine, pairing
  authority, direct gateway and sealed destinations. Its store is the sole
  owner of the existing `tend.address` and `tend.line` keys. Remembering one
  replaces the other; pairing fragments are transient.
- `apps/mobile/bootstrap/launcher.js` owns the form, lookup, opening, retry and
  camera lifecycle. Ordinary startup reopens the exact saved destination.
  Explicit code entry selects the authority returned by lookup. An incoming
  machine URL selects that exact machine without performing pairing.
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

Lookup has an eight-second deadline spanning response headers and body;
page probing has a three-second deadline; native handoff preparation has an
eight-second deadline. Navigation reports an error after fifteen seconds if
the launcher has not departed. Retry remains available after these failures.
