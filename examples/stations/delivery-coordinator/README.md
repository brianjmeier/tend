# Copy-owned delivery coordination

This small backend example adds ready-unit claims, path reservations, evidence
submission and independent review to the reviewed delivery continuation example.
It advances bounded WF-01/WF-02/WF-05 and WC-02 policy proofs. It does not complete
those parent tickets or the real provider, PR, visual or device pilots.

Copy this whole directory into an isolated station directory. Its
`lib/delivery/{station,state,source,types}.ts` files are verbatim owned copies of
the reviewed delivery helpers. The coordinator imports them using in-station
paths. A sibling `../delivery-workflow` import is rejected by real source capture;
a local TypeScript pass cannot waive that boundary. The copies are not silently
synchronized with their origin and have no shared state directory by default.

The author supplies the ordinary entry, machine and private state directory:

```ts
import {local} from 'tend'
import {pi} from 'tend/agents'
import {zellij} from 'tend/terminals'
import {coordinatorStation} from './station'
import guidance from './guidance'

export default coordinatorStation({
  newId: () => crypto.randomUUID(),
  clock: { now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
  id: 'delivery',
  stateDirectory: '/private/tmp/my-isolated-delivery/state',
  machine: local({terminal:zellij(), agent:pi({guidance:{source:guidance}})}),
  units: [
    {id:'WF-01.1', brief:'Implement the assigned bounded worker fixture',
      dependsOn:[], paths:['backend'], evidenceRequirements:['Focused checks']},
    {id:'WF-01.2', brief:'Use the independently reviewed fixture',
      dependsOn:['WF-01.1'], paths:['frontend'], evidenceRequirements:['Review evidence']},
  ],
})
```

Choose the actual terminal, provider/model policy and isolated checkout through
normal authoring. The snippet does not run a provider or replace installed
configuration. The state directory isolates coordinator data only; terminal
isolation belongs to the selected adapter and needs its own native pilot proof.
State must be private to this station, outside its captured source.
Optional delivery `setup`, `creation` and `childModel` retain their copied behavior.

## One vertical policy

Existing `spawn` creates a distinct session with a brief. It does not claim a unit.
The coordinator admits sessions already present, using authenticated callers; its
claim write is never combined with a resource-creating SDK call. The added actions
are scoped to the current station. Users may inspect, but cannot impersonate a
worker by passing a session ID to a claim, submission or review action.

- `inspectWork()` returns current scoped session facts and authored definitions,
  captured claims, submissions, review decisions, dependency/path blockers and
  admission. Undeclared retained claims remain visible separately. No UI is added.
- `claimUnit({unitId})` reserves a dependency-ready unit for that exact worker.
  Another active claim cannot reserve the same path or an ancestor/descendant.
  `backend` conflicts with `backend/a.ts`, while `backend2` is distinct. Paths are
  exact relative strings/subtrees, without traversal or glob expansion. These are
  cooperative policy checks, not protection against arbitrary external editors,
  symlink aliases or workers outside this coordinator.
- `submitWork({unitId,submissionId,summary,changedPaths,evidence})` records the
  implementer's claims. Reported paths must fit captured scope. Submission does
  not release paths or unblock dependencies. Reusing an ID with different content
  is refused; a correction needs a fresh submission ID.
- `claimReview({unitId,submissionId})` reserves the current exact submission for
  a different authenticated session. Another identity demonstrates separation
  of roles, not an independent quality check by itself.
- `reviewWork({unitId,submissionId,decision,summary,evidence})` records that
  assigned reviewer's `accept` or `changes` decision. The reviewer must inspect
  real code/evidence independently; Tend does not run checks described by strings.
  Changes requested keeps the worker's scope for a fresh submission. Acceptance
  releases reservations and satisfies dependent admission under this example's
  policy. Accepted units cannot silently reopen through another submission.

Review and submission share one exclusive state operation. If a new submission
wins the race, an old review fails without accepting or unblocking anything. If
acceptance wins first, a later new submission refuses the already accepted unit.
A decision cannot be flipped for the same submission; changed work requires a new
submission. Historical exact RPC receipts remain historical action results.

## Identity, edits and recovery

Use the canonical delivery unit IDs unchanged. Every claim captures its ordinary
unit definition and SHA-256 fingerprint. Source edits to a claimed definition are
shown as `definitionChanged`; mutation refuses pending explicit authored
reconciliation under the same ID. Dependent admission also requires accepted
reviews matching the dependencies' current definitions. Renaming a unit is not a
reconciliation mechanism. No mandatory global version/run schema is introduced.

There is no built-in reassignment, forced release, expiry or definition migration
in this first slice. Missing workers and incompatible definitions remain visibly
blocked until the author deliberately reconciles owned state/source and evidence.
Dependency cycles likewise remain unmet authoring dependencies. Never delete or
rewrite a retained claim just to make it available. A future authored recovery
action must define its own custody and evidence consequences before use.

`coordinator.json` alone is authoritative for this example's unit/review policy.
Atomic JSON replacement supplies durable observations; a separate SQLite write
transaction holds exclusion across asynchronous work and concurrent activations.
SQLite stores no workflow records. Process death releases its lock, and a competing
activation refuses while the prior owner remains in flight. This file does not
share fact ownership with delivery.json, which retains spawn/setup history.

New claim/review admission reuses the delivery Pause generation. Evidence can be
submitted while paused because it records existing work. After a saved decision,
a changed generation or lost SDK scope is reported with the retained record;
there is no rollback claim. Inspect after an uncertain filesystem failure before
retrying. Same-worker claim and same-content submission/review retries recover
existing decisions. A failed terminal RPC needs a fresh invocation ID to ask the
authored action to recover. Resume admits fresh work without automatic prompting.

The selected `guidance.ts` is editable ordinary Pi skill source. It teaches this
flow, existing move/spawn/creation differences and owned cleanup; it grants no
capabilities. Its source/launch selection is testable without a provider. Actual
model adherence, board communication, code quality, PR feedback, Fable UI and
native custody remain separate live proofs. This directory introduces no frontend,
core SDK verb, mandatory workflow journal or provider-export policy.
