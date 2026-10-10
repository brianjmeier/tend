# Rules Engine

Pure TypeScript for decisions over arbitrary facts and for optional obligation accounting. Import from `lib/rules-engine`. The library does not schedule work, read sources, keep sessions, or persist state.

## Snapshot policy

A snapshot policy needs only named checks and the caller's own facts and input. The first failed check refuses; `wait` marks a refusal that can resolve without a press. Evidence includes **every** check, in policy order, whether it passed, and its reason. For a policy without a caller input, pass `undefined` explicitly.

```ts
import { evaluateSnapshot, rule, wait } from "./index"

type Facts = { ready: boolean; paused: boolean }
const checks = [
  rule<Facts, undefined>("ready", "not ready", (facts) => facts.ready),
  wait<Facts, undefined>("awake", "paused", (facts) => !facts.paused),
]
const result = evaluateSnapshot(checks, { ready: true, paused: false }, undefined)
```

`check`, `statesOf`, `blindSpotsOf` and the other finite-model tools also come from this entry. Existing `Rule`, `decide`, `stops`, `waits`, `pick` and related functions retain their lane-facing signatures, including the legacy default string input; new policies can supply any input type.

Rule reads come from the static analyzer and each station's checked-in `rules.reads.ts`. Fidelity checks pair those reads with `movedPathsOf` and `pinnedReadsOf` to name paths the model holds still.

## Obligation policy

The caller declares IDs and reasons from its own source facts. `route` separates independently reopened work, `scope` selects where credits apply, and `reopen` advances only the named route's generation. They are opaque strings: a PR policy can use a head as scope; a Backlog policy can use a durable ticket scope. The caller chooses and persists the ledger boundary. Routes must be unique within that ledger: the lane runtime owns one station-wide ledger, so PR/Backlog routes include the subject ID as well as the kind of work. A per-subject ledger is also valid when separately persisted; do not reuse an unqualified route across subjects sharing a ledger. The host correlates subject, session and assignment with reports; the engine neither knows nor infers a session.

```ts
import { begin, complete, emptyLedger, evaluateObligations, rule, type ObligationPolicy } from "./index"

type Facts = { allowed: boolean; pending: string[] }
const policy: ObligationPolicy<Facts, undefined> = {
  checks: [rule<Facts, undefined>("allowed", "not allowed", (facts) => facts.allowed)],
  obligations: (facts) => facts.pending.map((id) => ({ id, reason: `Handle ${id}` })),
}
const at = { route: "item:7:handle", scope: "current" }
const facts = { allowed: true, pending: ["a"] }
const initial = emptyLedger()
const evaluation = evaluateObligations(policy, facts, undefined, initial, at)
const { state, assignment } = begin(initial, { ...at, ids: evaluation.outstanding.map((item) => item.id) })
const finished = complete(state, { route: at.route, assignmentId: assignment.id, scope: at.scope })
```

`outstanding`, `assigned` and `satisfied` carry IDs, reasons and associated assignment IDs. `idle` means no unassigned debt remains after the checks pass. The snapshot and obligation result use the same check evaluator. Include only actual source obligations in the declaration; station policy owns identity, exclusions, and its legacy migration.

An assignment freezes route, generation, source scope and captured IDs. It receives the ledger's next durable integer ID; IDs are unique **within that persisted ledger**, including across reopen and JSON restart. `complete` unions exactly those captured IDs into the explicit completion scope, not the IDs currently present in facts. It returns the same state on duplicate, unknown, wrong-route, abandoned, or old-generation completion. An obligation that arrived during a run stays outstanding. `abandon(state, { route, assignmentId })` ends an assigned run without any credit: its identity and captured IDs remain in history, its reservation ends, and the work becomes outstanding again. A delayed completion of that abandoned assignment cannot credit it. Repeated abandonment and attempts to abandon a completed assignment do nothing. `continueCredit` explicitly projects a **completed, known, current-generation** assignment's frozen IDs to a later scope, for continuations such as ready-to-Push. Repeating that projection is idempotent. Neither completion, abandonment nor continuation changes earlier scopes or erases historical receipts. `reopen` retains all history but makes old-generation receipts inapplicable.

The runtime must evaluate against its **current** ledger and source facts, call `begin` on that current ledger, persist the result in its serialized durable commit, and only then dispatch work. A report must identify its assignment before any external effects: do not use the current session's newest assignment to credit a delayed report. Apply `complete`, `continueCredit` and `reopen` to the latest committed state, never to a saved pre-run snapshot. Serialize with `JSON.stringify`; on restore, call `decodeLedger(JSON.parse(contents))`. The decoder rejects malformed receipts, duplicate or reused assignment IDs, and invalid counters instead of silently manufacturing a fresh ledger. Legacy execution identity must be a domain-owned explicit migration path, never a fallback for absent modern assignment IDs.
