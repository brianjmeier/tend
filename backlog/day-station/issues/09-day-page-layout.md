# DAY-09 — The Day page reads as one calm plan of the day

ID: DAY-09
Status: needs-triage
Type: task
Priority: soon
Created: 2026-10-02
Spec: [Day station plan](../plan.md)

## Problem

Brian, 2026-10-02, on alpha.64's Day page: "this also looks bad, not as bad but bad." (Second screenshot in the conversation; the first was DAY-08.)

What is wrong on screen:

- **A caption instead of design.** The first line under the header explains a setting ("Calendar read-only · Day blocks and edits stay here and do not sync to calendars.").
- **The same count, three times.** "Needs you 2 · new 2", then "DAY 2 · 2 new", then "TODAY 0 blocks 0 workers · 2 need you". Two badges per proposal, "block proposed" and "New", say the same thing.
- **The rail is empty where nothing happens and missing where things do.** Today has no blocks, yet hours 09:00–16:00 fill most of the page. The two proposed blocks are for 18:30 and 19:00, which the rail never reaches; they appear only as text in Needs you.
- **No shared left edge.** Goals start at one indent, Needs you at another, the hour labels at a third, and Wrap up at a fourth. Uppercase mono eyebrows ("GOAL", "DAY", "TODAY") and mono dates ("agreed Mon 28 Sep") are mixed with sans text.
- **Unlabelled controls.** Proposal rows end in three bare glyphs (✓ ↗ ⋯) and a "9m". Wrap up repeats its own name as a button, next to "Good night" and another ⋯.
- **Later** sits below the fold under an empty afternoon.

## Outcome

- One left edge and one type scale throughout, using the station view grid and named voices (`docs/design-system.md`). No explanatory caption lines.
- Each count is said once, where it acts.
- The rail shows the part of the day that matters: from now (or the first block) through the last proposed block. Proposed blocks sit on the rail where they would go, accepted with one labelled press.
- Goals, what needs Brian, the day's rail and Later all fit the first screen at 1440×900 when the day is this empty, and still read on the phone.
- Proposal actions are labelled presses with glyphs (no text-only and no glyph-only controls for the decision itself).

## Ref

- `examples/stations/brian/stations/day/` (view, `page`, needs-you, rail, wrap-up)
- Prior rulings: memory `tend-day-station-review-20260921` (timeline, needs-you, Later) and `tend-day-assistant-night-proposal`
- Companion: [DAY-08](08-assistant-reach-screen.md)

## Comments
