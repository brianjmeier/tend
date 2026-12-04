ID: MEM-04
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# A guardian on another machine

**Why**: the guardian pick leaves out Tendies on another machine: the handoff keeps its ask in the Reviewers store, which is one per daemon, and the guardian's `take` reads its own machine's store.

**What**: the watcher keeps the ask on the guardian's machine through a tool only Tend's hand may call (`reviewers.askHere` with `tend.onMachine`, as `memory.readHere` does), and the part's fills find the record there. Falls back here when that machine does not answer within 25 s.

## Comments
