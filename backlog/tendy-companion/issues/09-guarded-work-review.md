# TENDY-09 — Review changed facts and recover uncertain action outcomes

ID: TENDY-09
Status: needs-triage
Project: [TD-REVIEW — Guarded work review and uncertain outcomes](../projects/guarded-work-review/spec.md)
Type: feature
Created: 2026-10-06
Blocked by: TENDY-07
Spec: [Tendy](../spec.md)

## Outcome

Refine the provisional Work review pattern with one authored proposal beside current facts. Current Day Take can relocate expired proposals; exact-placement application is a separate capability, not a cosmetic rename.

## Acceptance when the owner contract is selected

- Bind proposal ID plus effective contents/version, referenced work, reviewed resolved span and relevant occupancy/constraints inside the serialized owner mutation.
- A changed basis performs no write and offers Review updated placement; unrelated Goal/layout/distant-event edits do not invalidate everything.
- Disclose overlap policy separately: exact placement is not conflict freedom, and external calendars are not transactionally locked.
- Separate Applied in Today, Calendar sync pending and failed.
- Recover the original invocation after a lost response before enabling another attempt; restart cannot fabricate success or duplicate work.
- Preserve proposed versus live versus committed content, exact target, editable draft and conversation association.

## Open choices

Pattern name remains provisional. Draft/context attachment and comparison placement need concrete review; no hidden apply endpoint or new authority is implied.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.

### 2026-10-07 — Exact or refuse (Brian)

Take applies exactly the placement the person saw. When the proposal or the
slot changed since it was shown, Take writes nothing and shows a refreshed
proposal. The guard lives in Day's own Take action; today's re-placement of an
expired block is no longer acceptable behaviour for Take.
