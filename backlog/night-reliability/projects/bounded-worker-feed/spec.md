# NIGHT-FEED — Bounded worker feed

ID: NIGHT-FEED
Status: ready-for-agent
Primary ticket: NIGHT-04
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

The recorded feed was 2,158,959 bytes against a 1,048,576-byte reader. It
included approximately 406 archived workers and repeated briefs. The
[double audit](../../evidence/2026-10-07/doubles.md) establishes the rejected
read/fallback/eligibility mechanism. Historical per-tick sizes and the last
successful read were not retained; those facts must stay unknown.

## Outcome

Workers publishes an explicitly bounded authored index or supported page
protocol. Day can distinguish a healthy empty roster from oversized, corrupt,
missing and stale observations while keeping known cohort/session identities
and direct links usable.

## In scope

[NIGHT-04](../../issues/04-bound-worker-feed-and-show-read-failure.md) alone:
publication bounds, removal of repeated archived detail from the live index,
bounded detail access, consumer error/freshness facts and Night-shaped feed
integration proof on desktop and phone.

## Out of scope

Double authority/dispatch stages (NIGHT-05/12), WAIT decision admission
(NIGHT-06), full Last night composition (NIGHT-08/09), remote-auth repair
(AL-06), or a worker-feed concept in Tend core. A failed projection cannot
assert that the durable worker is gone or that coverage is absent.

## Responsible modules

- [Feed contract and reader](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/day-worker-feed.ts).
- [Workers publisher](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/day-feed.ts)
  and [controller](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/controller.ts).
- [Day consumer](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/station.ts),
  [draw](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/draw.ts) and
  [presentation](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/presentation.ts).
  Error/freshness primitives belong here; broader result composition remains
  NIGHT-RESULTS.

## Dependencies

No NIGHT ticket prerequisite. Supply a narrow versioned feed/freshness
contract to NIGHT-05 candidate tracing and NIGHT-08 result projection.
Unblocking those consumers requires this ticket's M2/M3, not a new Tendy
policy or visual-design approval.

## Ordered milestones

1. **M1 — Bound the authored index.** Choose maximum bytes/rows or supported
   pages, detail references and archived-history behavior. Exercise at least
   406 archived workers with long briefs.
2. **M2 — Truthful read result.** Carry fresh/empty, missing, stale, oversized
   and corrupt results with an optional last-success time. No exception is
   normalized into a healthy empty roster.
3. **M3 — Identity-preserving consumers.** Preserve independently known
   session/request links when the index fails; source errors never disable a
   valid worker door merely by losing its projection.
4. **M4 — Night-shaped proof.** Fresh resting/dialog input permits claims;
   oversized input yields an explicit observation error without silent
   dispatch. Compare desktop/phone facts with independent session state.

## Concrete done gate

The large-history fixture obeys the selected bound, detailed history remains
accessible, and each failed/stale condition has a visible distinct reason.
Known Night workers still open using durable identity while the feed is
unreadable. Integration proves both the fresh eligible case and the explicit
feed-error case with independent disk/session reads and retained cleanup.

## Small first slice

Stop swallowing a reader refusal into NO_WORKERS. Return and display a
bounded error/freshness fact while preserving the known worker link; add an
oversized-feed regression before changing the publication layout.

## Open decisions

Record bounded-index versus paging, index/detail retention and schema
compatibility. Decide how an absent last-success timestamp is represented;
an invented timestamp is not a migration strategy.

## Design and evidence references

[Canonical acceptance](../../issues/04-bound-worker-feed-and-show-read-failure.md),
[exact feed/double evidence](../../evidence/2026-10-07/doubles-evidence.json),
[walkthrough](../../ui-walkthrough.md),
[proposed Today feed state](../../../tendy-companion/design-system-2026-10-07/screens/11-today.html),
[Last night design](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
These designs are optional references; the functional repair can land first.
