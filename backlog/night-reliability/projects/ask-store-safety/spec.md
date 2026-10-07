# NIGHT-ASKS — Ask store safety

ID: NIGHT-ASKS
Status: ready-for-agent
Primary ticket: NIGHT-10
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

Workers persisted a generated 2,247-character replacement question against
the 2,000-character limit. Later reads failed, including normal answering.
[Deployment recovery](../../evidence/2026-10-07/deployment-gaps.md) records the
explicitly authorized backup and bounded display-field repair. That live
recovery is evidence, not a required deployment ritual.

## Outcome

Validate a complete ask before atomic persistence. A rejected record leaves
the existing store readable and answerable. A supported human recovery can
repair a bounded display field while preserving immutable approval meaning,
full review detail and prior answers.

## In scope

[NIGHT-10](../../issues/10-validate-asks-before-persistence.md) alone:
write-time bounds/schema, atomic refusal, separation of short question/full
review detail, and backed-up audited human recovery.

## Out of scope

Changing approved action/source identity while shortening copy; silently
approving or dropping an existing ask; raw shared-file repair permission for
agents; reinterpreting a tool/issuer denial as a model-compliance fallback.
Structured WAIT creation remains NIGHT-06, which consumes this write boundary.

## Responsible modules

- [Ask shape/validation](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/asks.ts),
  [record owner](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/asks-record.ts) and
  [actions](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/asks-actions.ts).
- [Generated station draft](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/replacement/station-draft.ts)
  and [replacement owner](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/replacement/station-replacement.ts).
- [Human answer view](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/ask-answer.tsx)
  only for bounded inspection/recovery presentation. Full reviewed changes and
  original authority stay with the existing authored owner.

## Dependencies

No NIGHT prerequisite. NIGHT-06's new shared-store writes consume this
project's M1 validation boundary; they do not wait for the later human
recovery interface or a new Tendy visual design.

## Ordered milestones

1. **M1 — Validated writes.** Exercise exact/over-limit questions, malformed
   options/answers and generated replacement descriptions before the atomic
   save. One bad candidate cannot poison existing asks.
2. **M2 — Bounded display, complete review.** Preserve approval identity,
   fields, action, source hashes and full detail separately from its short
   readable question.
3. **M3 — Supported human recovery.** Inspect an invalid display field,
   capture a backup/audit receipt and repair only allowed display data while
   retaining immutable semantics and previous answers.
4. **M4 — Real persistence gate.** Replay the original length failure in
   isolated state; verify later normal decline/approve and restart behavior,
   with no agent repair or authorization bypass.

## Concrete done gate

A 2,000-character valid record persists; a 2,247-character or malformed
candidate is refused without changing stored bytes or other asks. Existing
asks still read and answer normally. Human repair yields a backup/audit
receipt, unchanged approval identity/source/action/full detail/prior answers,
and subsequent normal decline/approve. Agents cannot invoke raw repair.

## Small first slice

Validate the entire replacement question record through the existing decoder
before its atomic write. Add a real-store regression proving the old asks
remain readable after the oversized candidate is refused.

## Open decisions

Choose the human inspection/recovery entry and short-display versus full-detail
storage form. Record which display fields may be repaired and the retained
audit bounds. None of these decisions changes what an approval authorizes.

## Design and evidence references

[Canonical ask failure](../../issues/10-validate-asks-before-persistence.md),
[authorized recovery record](../../evidence/2026-10-07/deployment-gaps.md),
[question/refusal specimens](../../../tendy-companion/design-system-2026-10-07/screens/12-workers.html),
[Night decision context](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
The first write guard can land independently of any proposed recovery styling.
