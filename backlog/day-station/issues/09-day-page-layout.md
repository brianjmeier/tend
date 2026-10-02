# DAY-09 — The Day page reads as one calm plan of the day

ID: DAY-09
Status: done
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

- 2026-10-02 — done in 2cfc44640 (fix(day): one calm plan of the day, a reach screen that decides, calendars in settings) and 79edd7c43 (feat(settings): a station's own settings open from its Configure sheet) on main.
  - Captions: the read-only calendar line and the keyboard legend are gone (the legend was the same explanation-instead-of-design smell; the keys still work and ⌘K lists Day's commands).
  - Counts: said once. The Needs you plate carries its count; the crumb no longer says "N need you" (the sidebar badge does); group heads carry the station's name only; the Today plate counts nothing the rail shows; no row wears a New badge (one badge per proposal: its kind word).
  - Rail: `shownRailOf` in draw.ts — from the hour of now, or of the first block, meeting or proposed block before it, through the working hours' end or the last thing after it, whole hours inside the planning day. A carry is judged against the same rail. Proposed blocks the assistant filed stand on the rail where they would go (dashed), Take a labelled press, Drop and Ask Day about this in their ⋯; on the rail they leave the Needs you list so each is decided in one place (the badge still counts them). An empty rail draws its hours at 48px.
  - One left edge: every section (Goals, norths, Needs you, Today, Later, Log, the boxes under the rail) stands on the rail's 60px edge; Goal and north words start where row titles do. Uppercase eyebrows and Day's own mono facts are now the sans note voice (the kit's hour labels and chips are the kit's).
  - Labelled decisions: a Needs you row's lead is a glyph and its word; a row with none offers its hop the same way (Talk to the worker, Open in PRs); the hop moves into ⋯ when a lead stands. A proposed north's Agree and the proposal Take are worded. Wrap up's band names what it will do and says "Wrap up" once, on its pill.
  - Calendars: Day's settings hold the calendar connection and the chosen calendars (a box takes effect as it is ticked, no Save of its own); the ⋯ Calendars entry is gone; an empty rail with no calendar chosen offers Connect a calendar; Settings › Stations › Day › Configure names the field "Google Calendar account" and offers More in Day (generic `presentation.configure`). On the phone the settings form opens from Edit settings so the calendars and the reach screen stand on their own.
  - Talk to Day: the station's ⋯ is the one way in (the header sun is gone); Plan with Day is retired (action, ⋯ entry, ADR 2026-09-30 line); Talk to Day's composer opens holding "Re-cut the rest of today" the first time each day. The per-row hop is "Ask Day about this"; the assistant's own question row says "Answer Day".
  - Rulings changed here, recorded for Brian: (1) 2026-09-22 "a row's press is a glyph only" now holds for a block's own lead (Park, Start, Plan) but not for a decision in Needs you or a proposal, which carry glyph + word per this ticket; (2) Q1's sun in the header is retired for one entry in ⋯; (3) a proposed block on the rail is not listed again in Needs you.
  - Not done here (owned elsewhere): the kit HourRail still draws its hour labels in mono, and the kit Row chips are mono.
  - Evidence (harness `state=day-today`, alpha.64's afternoon): ../evidence/2026-10-02-day-cleanup/before-day-today-1440.png → after-day-today-1440.png, after-day-today-phone.png, after-day-today-dark-1440.png; before/after-day-needs-*, before/after-day-empty-*, before/after-day-menu-1440.png, after-connect-calendar-1440.png, after-settings-stations-configure-1440.png.

