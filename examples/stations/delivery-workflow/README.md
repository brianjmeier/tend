# Delivery continuation, authored and owned

This is a bounded local example for CB-02.2, WF-01.1, and the destination setup/routing recovery slices of WF-02.1 / WF-01.2. Copy `station.ts`,
`state.ts`, `source.ts` and `types.ts`, then supply your own ordinary
`tend.station.ts` that default-exports `deliveryStation(options)`. Each destination
template is another ordinary station directory, with its own default export,
terminal, agent program, tools and private state directory. No shared Tend workflow
schema, role registry or run identifier is involved.

`DeliveryOptions` requires an ID source for child identities and the clock
used for admission-lock retries, bound by
the authored entry; tests provide controlled `now`, `setTimeout` and
`clearTimeout` implementations. It makes the configuration owner explicit. The source template,
staged authored source, canonical stations root and state directory are paths on
the configuration daemon's local machine. Give every station a distinct
`stateDirectory` outside all loaded source trees. This copy does not implement
remote publication or pretend a remote worker owns local paths.

The originating station supplies `creation` with a fixed `templateDirectory`,
`sourceDirectory`, `stationsRoot`, `destinationName` and expected `stationId`.
The destination and a Planner-like station omit `creation`; their workers never
receive the originating station's create tool or its user-only retain/remove
actions. Every copy declares `move`, because continuing into an already-active
station needs no creation policy. The destination's optional
`childModel` configures its spawned children. Agent programs and terminals remain
normal declared `MachineDeclaration` values, supplied by the author.

The two compositions are deliberately separate:

1. A worker finishing a PR task calls its station's `create({requestId})`, waits
   for the actual `stations.load` receipt, then calls `move()`. Tend moves that
   same authenticated session. Its conversation file and program stay attached
   to it; the destination becomes its cleanup owner, and the source hands the
   session's resources over to it. The destination decides its next tools.
2. That worker calls the destination's `spawn({key, brief})`. This creates a
   distinct child using the destination's machine/program/model. The accepted
   child alone can call `report({key, result})`; the recorded result is a claim
   available for independent review, never an automatic completion decision.

This fixture does not open a real PR, consult reviews or dispatch the delivery
backlog. It supplies the create-and-continue composition those later authored
behaviors can use. `tests/worker-peer.ts` is a deterministic JSONL protocol peer
for acceptance, not a provider integration or production agent adapter.

## Recovery and custody

`delivery.json` is authoritative for child claims, source ownership and receipts. The local queue serializes
one declaration's operations; a built-in SQLite `BEGIN IMMEDIATE` write lock
excludes overlapping activations/processes for the whole asynchronous operation.
The `.lock.sqlite` file stores no workflow data. Its connection closes in `finally`,
and the operating system releases it if the process dies. A competing activation
refuses immediately and can retry after settlement. Keeping exclusion separate
lets each JSON intent save become durable before a session side effect; placing
that save in the same uncommitted transaction would lose the intent on a crash.
Lifecycle cleanup acquires the same exclusion as spawn/resource setup. A busy
cleanup can refuse after the process has stopped; the session remains recoverable
until cleanup succeeds.
Creation records the intended source fingerprint before `stations.load`; the
load service owns source admission, activation and replay receipts. An exact
retry uses the original operation even if its template and staging source have
vanished. `activationReceipt` is historical evidence, not a claim that the
station remains active today. The move primitive still checks actual routing.

Creation is not required for the ordinary case, and neither is a `creation`
block: `move` is declared in every copy. `move({id})` names a destination that
already exists and is active; without `id`, move uses this copy's creation
receipt as before, and a copy without `creation` refuses the id-less form by
saying it creates no destination. A named destination is not recorded in
`delivery.json`: the move verb judges it against the daemon's live hosting facts
and refuses an absent, not-yet-activated or incompatible destination before
changing location or custody, so a refused move is simply retried once the
destination has been activated. Either way the same authenticated session moves
with its conversation file and program, and the destination becomes its cleanup
owner (`docs/adr/2026-10-01-one-owner-per-clone.md`). After the move, `move`
opens a `delivery-resources` request to the destination carrying the session's
resource files. The destination writes them into its own resources and settles
the request, and the source then removes its copy, so exactly one station holds
them. A worker that has moved no longer holds this station's tools; its next
tools are the destination's.

Porting this into an existing copy touches `station.ts` only: declare `move`
among the ordinary actions rather than inside the `creation` spread, give its
input the optional `id`, and fall back to `state.ready` only when `creation` is
configured. `state.ts` is unchanged; a named destination writes nothing.

A child claim is written before spawn. Its unique authored display name permits
a fresh action invocation to reconcile a committed session after resource setup
or the final authored write failed. Concurrent same-key attempts serialize.
A changed brief or caller is refused. If a pending claim has zero or multiple
matching current sessions, it refuses and requires inspection; it never guesses,
auto-spawns a replacement or announces completion. Renaming a session in this
small recovery window therefore needs manual reconciliation. A claim with a
recorded session ID remains a historical accepted identity even if that session
later moved or was removed. Read current sessions to determine liveness/location.

Use the same `invocationId` to recover an exact accepted public action response.
A terminal failed action receipt remains failed; after repairing setup, use a
new invocation ID with the same chunk key to request authored reconciliation.
The source and destination have independent writers. A station-local `parentId`
is not cross-station lineage; `originSessionId` records this example's caller.

Successful child setup creates a small resource directory containing its brief. Only
its recorded lifecycle owner removes that resource. Keeping source requires no
operation beyond leaving the directory in place (`retain` returns inspection).
The user-only `remove` verifies the originally authored source fingerprint and
refuses later edits/replacements or symlinks before removing that directory.
Coordinate source editing and removal under this one authored owner; this helper
does not provide a filesystem transaction against an external racing editor.

Removal leaves existing sessions visible under the unavailable station. Archiving
a session whose cleanup owner was removed (a child, or a worker that moved there)
refuses until that source is restored; the resource remains available. Restoring
the ordinary source restores cleanup.
No automatic garbage collection or retention policy exists in Tend.

## Human Pause and admission

The user-only `pause` action closes this copy's admission and requests abort of
observed station conversations and saved accepted child identities. `control.json`
is authoritative for the running/paused mode and generation; it has independent,
short SQLite exclusion, so a busy claim cannot hold Pause. Spawn, create and move
check that generation when dispatching an SDK call. The lock releases before
waiting for the SDK result. `resume` opens a fresh generation and does not prompt,
revive or restart a conversation. A paused mode survives a daemon restart.

A newly accepted or reconciled child ID is saved before its final generation
check. If its persistence or admission check fails, the action requests abort and
returns an error naming that actual ID, preserving the original failures and any
abort refusal. If an intent never reached the SDK, it may be retried after Resume;
a dispatched call with an uncertain answer still requires reconciliation.
Pause reads committed claims without waiting for in-flight setup. Either that
read sees an accepted ID or the child's later check observes the changed
generation. An older Pause cannot dispatch abort against work admitted after a
newer Resume. Its response includes the requested generation and observed mode.

Abort acceptance does not prove settlement. Pause reports each actual request or
refusal and one observed transcript status, or its observation error. A moved
child remains subject to the SDK's current station ownership check. If the claim
file cannot be read, known station conversations are still attempted and the
claim-read failure remains explicit. Inspect and the loop expose last committed
claims and observed admission while work is busy; they do not announce that
in-flight work has settled. This is local authored admission and observed/claimed
conversation scope, not a global stop of other stations or external work.

`deliveryStation` accepts an optional `DeliveryFiles` dependency at its JSON
read/atomic-replacement boundary. The default uses ordinary local files; the
self-contained tests hold or reject that boundary explicitly, without module
mocking or global substitutions. All cooperating activations use the same state
paths and exclusion protocol.

## Executed evidence

From the repository root, using Bun 1.3.5:

```sh
TEND_TEST_NO_INSTALL=1 bun test tests/acceptance/worker-station-continuation.test.ts
```

The self-contained acceptance tests start real daemon hosting/load/session/conversation
services, bind an isolated Unix socket and run a real local protocol peer. They
cover initially absent source, catalogue/scope denial, activation receipts,
same-session movement and history, distinct child/model/brief/result, exact and
fresh retry, interruption through daemon restart, invalid source and evaluation
failure, failed resource setup after accepted spawn, concurrent recovery, keep,
removal consequences, refusal to delete edited source and an old authored operation
across ordinary public reload. `state.test.ts` also proves competing declaration
exclusion, process-death recovery of a durable claim/paused mode, and generation
checks that do not hold Pause across pending SDK calls. `station.test.ts` covers
held and rejected accepted-ID saves, reconciliation, superseded Pause, unreadable
claims, truthful per-session outcomes and provably unsent retry. The shared acceptance
world now restores load reservations before its first hosting reconciliation.

The Pause acceptance scenarios also use a real active deterministic peer to prove
abort despite busy claims, restart preserving admission without an automatic
prompt, and actual refusal to abort a child that moved to another station.

This is not Linux/SSH, actual provider, Personal-profile, browser, phone or iPad
proof. Cross-station steering, redirect, PR review policy and full queue delivery
remain later slices. See [frontend-contract.md](frontend-contract.md) for the
presentation and action surface.


## Destination setup and routing recovery

A destination may declare `setup: { model: { provider, modelId }, instructions }`.
A committed move keeps its session ID, history, agent program and original cleanup
owner. Its asynchronous `arrival` records `{sessionId}` in `arrivals`; it does not
configure or prompt the worker. A failed arrival appears on the destination frame
without undoing the move. An absent or incompatible destination refuses the move
before changing location or custody. Restoring arrival storage does not replay
arrival automatically: the current worker can explicitly request setup.

The scoped `setup({id, requestId})` action reads actual SDK ownership, checks local
admission, records the requested policy, rechecks the SDK after persistence, then
configures the model. An agent may target only itself. The returned receipt carries
`sessionId`, `requestId`, captured `policy` (including authored instructions), and
`status: "configured", acceptance: "accepted"`. Instructions are an action result for the worker to use;
they are not an SDK system-prompt setting and no additional prompt is sent.

`setups` records are historical attempts: `requested` means the model outcome may
be unknown, `failed` records the last SDK/action error with `acceptance: "unknown"`, and
`configured` records confirmed configuration with `acceptance: "accepted"`.
A thrown SDK error is not proof of provider refusal: the model may have changed
before local reconciliation failed or its acknowledgement was lost. None proves the model remains current
forever or that the worker followed its instructions. A successful request replay
returns its original policy without configuring again, even after source reload.
A fresh request ID captures the currently active authored policy. A retry of an
incomplete/failed request uses its originally captured policy. Public action
failures require a fresh RPC invocation ID while retaining the authored request ID.

A process interruption or failed receipt write can leave `requested` after model
acceptance. The action error explicitly reports acceptance if final persistence
fails. Retrying sets that same desired model again; this is an idempotent desired
configuration, not an exactly-once provider command. It creates no replacement
session and claims no rollback. Pause during a save, loss of current session
ownership, or retirement of the action's SDK scope prevents a later SDK call
when detected before call admission. This authored guard does not promise to
cancel an SDK operation already admitted or recheck ownership inside its queue.
Pause after configuration may fail the action while the configured receipt remains
truthful history. Inspect current session state alongside the receipt.

Spawn remains a different operation and never triggers arrival. With `setup`
configured, its initial conversation explicitly uses that model (taking precedence
over `childModel`) and prepends its authored instructions to the supplied child
brief. Without `setup`, existing `childModel`/brief behavior is unchanged. A later
explicit setup action can configure a spawned session, but is not required to
supply its initial model or instructions. No setup control is added to the Fable UI
in this backend slice, and no automatic workflow progression is implied.
