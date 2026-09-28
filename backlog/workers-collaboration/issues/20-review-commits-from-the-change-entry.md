# WC-20 — `tend-replacement-review` commits with the change entry's subject, body and digests

ID: WC-20
Status: needs-triage
Type: feature
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [WC-08](08-context-change-record.md) acceptance criterion 4 (closing proof row #6: "NOT DONE (outside this repo, no home)")
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

WC-08 AC4 asks the review procedure `tend-replacement-review` to commit with the change entry's
subject and body, and to name the same digests. The procedure lives in ai-sharing
(`brian-setup/tend/scripts/replacements.ts`), not in this repo, and still rebuilds intent from
transcripts and `git diff`. The ai-sharing history and the daemon's `stations.history` can therefore
say different things about the same change. WC-08's own comment says the procedure "is not touched
here", and no other ticket carries it
([closing proof](../../closing-proof-2026-09-23.md), WC-08 row #6).

## Outcome

The procedure reads the landed entry (`stations.history { contextId }`, or the receipt's `change`).
It commits with that entry's subject and body verbatim, adds a reviewer trailer, and names the
entry's from → to digests, so the two histories agree.

## Acceptance criteria

- [ ] Brian decides the change is made in ai-sharing, or waives WC-08 AC4 (why this is
  `needs-triage`; the code is outside this repo).
- [ ] Reviewing a landed replacement produces an ai-sharing commit whose subject and body equal the
  entry's, with a reviewer trailer.
- [ ] The commit names the entry's `from` and `to` digests (and its `requestId`), and they match
  `stations.history`.
- [ ] The manual reconstruction steps that the record makes unnecessary are removed from the
  procedure.
- [ ] Evidence: one real replacement reviewed this way (e.g. the next Worker landing), with both
  histories quoted here.

## Comments
