# Lifecycle workload fixture checkpoint

This is repository-owned authored context code, exercised through the public
SDK and a real local daemon. It is not an installed-context copy or a live-model
acceptance claim. The shared acceptance world now uses this fixture; see
`../../README.md` for the complete preserved case map and migration evidence.

- `context.ts`: durable admission, child/sibling ancestry, inspection, mail/rest
  reconciliation, lifecycle cleanup, stopTree, dismissal, and arrival draws.
- `store.ts`: serialized atomic JSON replacement; its `update` and `read` API is
  also used by `admitPending`, which seeds an interrupted admission through the
  same store owner rather than a concurrent external writer.
- `workspaces.ts`: explicit local Git origin, state root, executable and command
  runner; real isolated/shared clones and quarantine cleanup.
- `scenario-program.ts` / `scenario-runner.ts`: typed scenario configuration
  injected in each launch environment, with JSONL conversation protocol and
  authenticated daemon wire calls. `delegate.scenario` transports JSON text;
  nested lane scenarios are serialized explicitly. Goals contain no controls.
- `terminal.ts`: direct process transport implementing the public Terminal API.

The caller supplies `workspaces(tend)` so Git uses the repository's existing
`createCommandRunner(tend)` and participates in context retirement. The daemon
proof installs only these owned files and that existing command helper into a
temporary context directory. It mutates no process globals or PATH entries.

Verification: `bun test tests/acceptance/fixtures/lifecycle`; focused TypeScript
configuration extending the repository tsconfig and including this directory.
The real-daemon test requires local Unix socket permission. The tests cover
durable concurrent store updates, actual Git sharing/isolation, real chmod
cleanup refusal/retry, configured JSONL prompt refusal, and a daemon-driven
coordinator/reporting lane flow with ancestry, mail, archive, PID death, and
clone removal. Review regressions additionally hold real Git completion across
two workspace factories and move a three-deep supervisor through the daemon;
shared preparation waits for completion and the detached subtree keeps all
descendants under its new root.

The focused fixture tests alone do not establish the complete 18-case Worker
contract. Those retained cases now pass through the shared world, including
restart/resume, three-deep archive ordering, move re-adoption, authorization,
model routing/revive and rest-notification idempotence. Live Pi remains outside
this deterministic protocol workload proof.
