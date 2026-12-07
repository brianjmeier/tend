ID: ASK-15
Status: needs-triage
Type: feature
Created: 2026-12-07
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# A toolkit says what a Tendy waits on

**Why**: Slice R of [the removal of handing](../../own-toolkits/remove-handing.md) wakes the Tendy that started another once that one finishes, and reminds a started Tendy that goes idle with no result. It counts a Tendy as waiting only on what the daemon can see: queued mail, background work its program reports, its own state, a listener it set, and Tendies it started that are not finished. A Builder waiting on a gate lift or a database lease, or a Tendy waiting on a peer's reply, looks idle: it gets one reminder too many, and its starter is told once too early, per round. Brian accepted that on 7 Dec, to be built when it shows up in use.

**What**: A toolkit's code can say that a Tendy waits on something of the toolkit's (a lease, a gate), and the finishing rule counts it as waiting until the toolkit says it is over.

**How**: When it shows up in use, add one SDK call beside `tend.trouble`, owned by the finishing module, with the toolkit's id on the wait so the toolkit ending clears it.

**Ref**: `apps/daemon/src/finishing/index.ts` (after slice R), the 7 Dec decisions in `backlog/own-toolkits/remove-handing.md`.
