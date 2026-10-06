# ES2022 and Testing Library compatibility

Changed only the assigned production line in Backlog command-center.ts and ByRole test options in Day/WorkerDesk. Replaced toSorted with sort on the new filter/map result returned by valueRows; comparator, stable ordering and source choices are unchanged. No TypeScript target/lib change. Removed exact:true from role queries only; string names remain exact by Testing Library's role-query contract. ByText exact flags remain.

Root independently corrected the Worker roster role-query options and Tunnels test's HTMLElement boundary; those files were not edited by this agent.

Verification:

- Five relevant behavior suites: **349 pass / 0 fail**, 1,896 assertions. `integration-compat-green.log`.
- `/opt/homebrew/bin/bun run check-types:examples`: **passed**, exit 0. `examples-types-green.log`.
- Scoped diff whitespace check: passed.

Day and Backlog patch artifacts and affected plans are current. Day's root-owned phone alignment is preserved. No runtime activation, CUA action, dependency install, suppression or broad configuration change occurred. No additional rerun is needed absent a new source change.
