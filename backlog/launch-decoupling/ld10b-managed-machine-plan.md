# LD-10b managed machine setup (local design note)

The automatic door remains closed. The existing D037 SSH bootstrap is a
maintenance cutover: it proves the Mac app is closed before stopping the legacy
daemon. Calling it from `remote-contexts` would defeat that proof. The ordinary
provisioner still chooses a transient `/tmp/tend-daemon-<uid>` authority for a
fresh Linux machine, so a relay enrollment alone cannot provide Mac-off cold
start after a host reboot.

## Fresh persistent transaction

`managed-persistent-setup.ts` now owns the safety order, but its SSH adapter is
wired into ordinary fresh provisioning. The inert candidate command sequence
is extracted into `persistent-service-candidate.ts` and is used by D037; the
ordinary path does not invoke D037's closed-Mac coordinator. The managed SSH
connection completes this transaction before returning its daemon client to
any context. Deploy calls for the same machine share the provisioner's one
in-flight promise. Existing persistent installations keep the current adoption
path; bona fide legacy installations keep their existing transient path until
a separately reviewed migration is built.

An exact owner-only `managed-fresh-cutover-v1.intent` is published in the
persistent installation root before a fresh transient is started. It remains
through rollback to a running transient. A later daemon resumes the fresh
cutover from that exact `legacy + intent` state before admitting a client,
while a mismatched or malformed intent fails closed. Exact persistent adoption
retires the intent; a lost retirement answer is completed on the next
adoption. No phone credential or grant is published in this setup.

1. Prove canonical SSH account, runtime prerequisites, empty persistent
   authority, and a running systemd user manager with linger enabled. The
   privilege step remains an explicit prerequisite pending Brian's ruling.
2. Stage and health-check the desired artifact pair under the existing
   provision gate. Prepare the persistent root and inactive user unit, using
   the bounded D037 commands as reviewed primitives rather than invoking its
   CLI or its closed-Mac coordinator.
3. Create the installation-root machine endpoint intent, idempotently enroll
   its exact tuple with the relay, and stage the home gateway's current
   public-key-only device projection. Zero key phones is valid. Never copy a
   LAN secret.
4. Fence all local use of the transient client, stop its exact process, and
   migrate the state under the persistent gate. Publish the public projection
   and relay URL, then publish the private machine endpoint credential last.
   Start the user service and prove exact artifact/state identity and its
   sealed phone route. Persist the observed seal pin only after that proof.
5. Forward the persistent socket, create the managed client, and admit
   contexts. If a post-stop step fails, restore the exact transient service
   before returning failure. A failed restore is a combined failure, never a
   successful setup.

`managed-phone-activation.ts` separately owns the later-enable order: prove
home access is enabled, enroll, stage public grants, fence the managed client,
stop the service, publish projection and relay, publish the endpoint credential
last, restart, prove the sealed route, then save its pin. Its SSH adapter is
also pending. An activation failure after stop must restore the prior service
and grant/credential state. Neither coordinator publishes a phone door by
itself.

The transaction needs tests for a first install, concurrent resolve, restart
adoption, interruption at every publication boundary, conflicting legacy
authority, missing linger, failed restore, and no phone present. A live devbox
proof must reboot the user service with the Mac/home off and use a signed
native phone package, including reload and return-home behavior.

## Device grant convergence

The home gateway document is the grant authority. Its durable
`grantRevision` advances on pair, revoke, and rekey, but a revision alone is
not a remote acknowledgment. Pair/revoke must publish a bounded, versioned
public-key projection through the managed machine channel,
durably update the machine's gateway document, and replace its live in-memory
grant set. The machine must acknowledge the exact revision before home reports
it as converged. Offline machines need a pending state and catch-up on
reconnect; a Mac-side revoke cannot be described as complete while such a
machine still accepts the old key. No remote endpoint accepts a grant update
from a phone or relay carrier. The D037 stopped-target file publisher is not
a live sync mechanism.

## Phone behavior already in this local stack

The authenticated home `/v1/lines` answer supplies route and pin for each
enrolled machine. The native shell saves a bounded catalog only from the
selected pinned home origin, and keeps the phone's one key on the shared
installation origin. Cold launch tries home then a saved machine; a paired
home probes a machine after its transport ladder reports an outage, and a
ready machine probes home every 30 seconds. These paths require the fresh
persistent transaction and grant convergence above before the automatic door
can be enabled.
