ID: TP-10
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# Asking a reviewer is a PRs station flow: a ready predicate plus words rules, no session between

**Why**: The review herald was one session whose entire job is a monitor (ready = open, not draft, base main, required-ci green, mergeable, head SHA not yet announced) and a Slack message written to Brian's rules (one post per alert, `:pr-alert:`, thanks for merges, one heading per project, named reviewers, never Alan or Tiago, read the channel first, send nothing if nothing survives). It cost $0.86 and worked. The predicate is code; only the words need a model.

**What**: The PRs station carries the flow: a monitor-shaped check over the PRs it already tracks, a words rule file Brian edits, and a post action. A session is started only to write the words when the predicate fires, with the thread ledger as its state. Re-review asks follow the herald's rule: only when a human review predates the last push.

**How**: Lift the herald's `check3.ts` predicate and `herald-notes.md` rules into the station as code and a rules file; the thread ledger (`herald-threads.md`) becomes station state. Keep the runner lesson: GitHub reads through `sh -c` with a timeout.

**Ref**: dev-brian `~/.local/state/tend/workers/handoffs/document-identity/brief-herald.md`, `herald-notes.md`, `herald-threads.md`; herald session `sess-ac13b696-8c7c`

**Now**: A PRs station flow with a rules file.

**Toward Tendy**: The PR scarf ships it; Tendy only sees "asked Charvi 19:05" on the PR row. First proof that a scarf is code plus words, not a session.

## Comments
