# UPK-91 — askBrianSaid finds the session from the label Safety itself prints

ID: UPK-91
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-153 (report 87). Brian answered "yes and also list them please" in sandy-bear (sess-d6f9f3d6-248a) to "Eight stacked PRs are out of draft… Redraft them?". sage-yak's redraft presses for #3902, #3905, #3910 and #4071 were refused, while the herald's Slack post on Brian's word in the same session was allowed. sage-yak's Safety reviewer asked twice and both asks were rejected before reaching sandy-bear's reviewer: once with `prs` (the station) and once with `sandy-bear (sess-d6f9f3d6-248a)`, the label Safety's own `labelOf` prints. `resolve` in `examples/stations/brian/stations/safety/brian-said.ts` accepted only an exact session id or an exact callsign.

## What

- `resolve` matches each known session's id and callsign as a whole word inside the text, so `sandy-bear (sess-d6f9f3d6-248a)`, `sandy-bear's conversation`, the bare id and the bare callsign all resolve. A text naming two different sessions is refused as ambiguous rather than guessed.
- When nothing resolves, the refusal names the accepted forms and the sessions the check names, e.g. "Name the session by its id or callsign, e.g. sess-d6f9f3d6-248a or sandy-bear." The "names neither … nor a session that delegated it" guard is unchanged.
- The `session` input description of `askBrianSaid` shows the example forms.
- Tests (`brian-said.test.ts`): the label, the callsign, the id and a possessive each resolve and the question reaches sandy-bear's reviewer; `prs` is refused with the example forms; a text naming sandy-bear and odd-fox is refused as naming more than one session.

## Comments

- Fixed in the commit that adds this ticket (`fix(safety): askBrianSaid finds the session from the label Safety prints`).
