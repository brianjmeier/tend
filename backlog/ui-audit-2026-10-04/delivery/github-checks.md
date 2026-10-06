# PR #520 CI diagnosis

GitHub blocked all eleven failed jobs before runner allocation, citing failed account payments or a spending limit that needs increasing. Every failed check has that same failure annotation, runner ID 0, an empty runner name and zero steps. The twelfth check, soak, was skipped; its workflow requires a manual workflow_dispatch with nonzero soak_minutes. No CI test or build ran for this head. See the [GitHub gate job](https://github.com/brianjmeier/tend/actions/runs/37390269950/job/112033413415) and [full per-check API receipt](github-checks.json).

The macOS gate additionally reports capacity-related queue delays. That is a notice; its failure still comes from the common billing/spending block. We did not inspect private billing details, so the exact payment-versus-limit condition is unresolved.

A read-only failed-log request for the Tests run returns `log not found: 112033413156`. This agrees with the job never starting. No workflow rerun was attempted: this is an account gate, not an observed transient runner failure.

Head: `bf061b9a75de3b6d87d02ed15fdf1edecf6d396f`. The app-source comparison against built commit `59fc08d8b` is empty across apps/packages/examples/native/tooling and build manifests. [Local gate](final-gates.json) and [build](build.json) receipts remain separate evidence; they do not make hosted CI green. Brian authorized Root's admin merge, and Root owns that action. This inspection performed no merge, install, live-state change or billing mutation.

| Workflow | Job | Conclusion | Runner/steps |
| --- | --- | --- | --- |
| Fault harness | [smoke](https://github.com/brianjmeier/tend/actions/runs/37390269873/job/112033413286) | failure | unallocated / 0 |
| Gate | [gate](https://github.com/brianjmeier/tend/actions/runs/37390269950/job/112033413415) | failure | unallocated / 0 |
| Streaming performance | [performance](https://github.com/brianjmeier/tend/actions/runs/37390269970/job/112033413541) | failure | unallocated / 0 |
| Tests | [membership](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413156) | failure | unallocated / 0 |
| Fault harness | [native](https://github.com/brianjmeier/tend/actions/runs/37390269873/job/112033413099) | failure | unallocated / 0 |
| Gate | [gate-linux](https://github.com/brianjmeier/tend/actions/runs/37390269950/job/112033413787) | failure | unallocated / 0 |
| Tests | [shard (core)](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413458) | failure | unallocated / 0 |
| Tests | [shard (stations)](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413292) | failure | unallocated / 0 |
| Tests | [shard (machines)](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413605) | failure | unallocated / 0 |
| Tests | [shard (ui)](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413439) | failure | unallocated / 0 |
| Tests | [shard (examples)](https://github.com/brianjmeier/tend/actions/runs/37390269899/job/112033413303) | failure | unallocated / 0 |
| Fault harness | [soak](https://github.com/brianjmeier/tend/actions/runs/37390269873/job/112033414406) | skipped | skipped / 0 |
