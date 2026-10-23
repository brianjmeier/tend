ID: TP-08
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# Archiving a session checks for unpushed work, and a stop asks where the session stopped

**Why**: Before archiving 45 Workers, sandy-bear read every checkout for unpushed commits by hand and saved what it found as patches under `handoffs/saved-work/`. Its stop messages got back "rested after your message" mails that repeated old last messages, so it re-read eight transcripts to find real stopping points.

**What**: `archive` refuses, or saves as patches into the station's saved-work folder, when the session's checkout has commits not on origin. A stop request carries a required reply shape: branch, head, what is unpushed, what was left undone, in the session's own words, written to state.

**How**: The unpushed check is `git log @{upstream}..` in the workspace; the saved-work folder and README already exist on the devbox and can be the format. The stop reply is a typed outcome the session writes, like a done report.

**Ref**: sandy-bear transcript [134–147], [261], [266–285]; dev-brian `~/.local/state/tend/workers/handoffs/saved-work/README.md`

**Now**: Two checks in the Workers station actions.

**Toward Tendy**: A sprout that rests or ends always leaves its outcome in state (Q9's "state before any switch"); this is the same rule for the two exits that exist today.

## Comments
