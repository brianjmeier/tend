**Ready to implement, conditional on real private OS-job proof. No remaining plan blockers within the stated scope.**

The [corrections](/Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/backlog/prs-rules-engine/controlled-terminal-crash-plan.md:29) address all five first-review findings against the current code:

- Successful bootstrap **and** authenticated handshake establish custody; non-reuse, conflicts and lost acknowledgments retain unresolved claims.
- Stop closes admission synchronously; controller loss, startup rollback and admitted-launch cleanup are bounded, with late readiness rejected.
- Authenticated root-bound supervisor operations replace persisted-PID restart/stop signals.
- An explicit fixture-program allowlist replaces arbitrary-executable admission.
- Passive descendant exit and sentinel survival precede bootout; helper timeout or uncertain retirement retains custody.

The exact platform boundary remains: [`launchctl`](/usr/share/man/man1/launchctl.1:247) targets service names, not receipt-authenticated generations. The protocol supplies custody under the controlled, never-reused-label contract. [`launchd.plist`](/usr/share/man/man5/launchd.plist.5:609) documents same-PGID cleanup, but its actual operation still requires the planned proof. A timeout establishes bounded failure, **not successful join**; killing the bootout helper does not establish completed job retirement.

Read-only review completed against code, tests and installed manuals/help. No files changed, tests run, jobs operated, signals sent, installs or configuration changes.