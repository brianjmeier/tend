# UPK-34 — The Pull requests list scans at a glance: one quiet action per row, status in words, settings on demand, amber only for "needs you"

ID: UPK-34
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-84, from report 18: the PRs page (89 open) was a wall of equal-weight
controls. Each of Brian's rows drew a Draft switch, an "Auto merge" switch
whose label wrapped onto two lines, a full outlined press and a ⋯. The
CI/Review/Rebase/Merge bar was four colour segments labelled only in each
group header. The status phrase cut off mid-word ("Appr…"). Amber marked the
dot, the status word and the age on every "Needs you" row, so nothing stood
out. Each group header repeated the column labels, the modes read
"REVIEW off on", and Stop sat as a full red press beside running work.

## What

- `line.tsx`: the columns are dot · # · title · status (180px) · age ·
  actions (136px, down from 316px plus a 169px bar column).
  - The title cell carries the capped project chip (160px, full name in a
    Tip), neutral `draft` / `auto-merge` tags shown only when on, the plate
    fact, and the author on rows that are not Brian's.
  - The status cell is one phrase with an icon (`statusOf`) that clamps
    whole words to two lines. The full headline stays in its Tip.
  - Age is faint. Only Needs-you work waiting 72h or more turns red, with
    "waiting N days" as its title.
  - The gate breakdown, each gate named, sits in the row's Why disclosure and
    on the desk.
- `view-presentation.ts` `statusOf` / `gateStatusOf`: Brian's gate-speaking
  rows read their most important gate, ordered failing (CI failing, needs
  rebase, dropped from queue, then changes requested and other review asks)
  > waiting (checks running, awaiting review) > ready (ready to merge, in
  merge queue, merging when green).
  - Other rows read the first word of their headline: asked you, asks you,
    Fix ready, closing, and so on.
  - Words are red for failing and green for ready or landed. Everything else
    is neutral, never amber.
  - A word that only repeats a tag or the plate falls back to the gate status.
- `verbs.tsx`:
  - Only a Needs-you row wears its press as primary. Elsewhere the press is a
    ghost button that shows on row hover or focus-within. Its 104px slot is
    reserved, and the reveal is a 150ms ease-out opacity fade with
    motion-reduce honoured. It is also the ⋯ menu's first item, so keyboard
    and touch reach it.
  - Stop on a running row is a quiet icon button labelled "Stop", first in
    its ⋯.
  - Draft and auto-merge moved out of the row into the ⋯ ("Convert to draft"
    / "Mark ready for review", "Turn auto-merge on/off"). They run the same
    `set-draft` / `auto-merge` controls, keys and optimistic projections.
- `desk.tsx`: the desk keeps both switches. Auto merge stays on the Merge
  gate, and a Draft switch now sits under the gates. The desk ⋯ uses the same
  setting items.
- `region.tsx`:
  - One sticky column header ("Pull request · Status · Age") sits above the
    list, and the per-tier LandingLegend is gone.
  - Tier plates stick below that header.
  - Each mode is one labelled Switch, "Auto-review" or "Auto-fix", with the
    same action and keys.
  - Idle already started folded and remembered its fold.
- `lib/projects/group.tsx`: project sub-group headers use the tier plates'
  sentence-case style instead of an all-caps eyebrow. This lib is shared, so
  Backlog and Workers headers change the same way.
- Tests in `stations/prs/tend.view.test.tsx` cover:
  - no switch in any row
  - the draft tag, plus Convert to draft and Turn auto-merge on in the ⋯
    running the same controls
  - status words ("CI failing", "changes requested", "ready to merge",
    "asked you", "asks you"), with no LandingBar or legend in rows, one
    column header, and labelled gates on the desk
  - the primary press only in Needs you, a quiet revealed press elsewhere,
    first in the ⋯
  - Stop in the ⋯
  - Auto-review/Auto-fix switches with aria-checked
  - faint age, with "waiting 145 days" on overdue work
  - the desk's Draft switch

## Comments

- Landed in the commit that adds this ticket (size: reload).
- Screenshots: before and after at 1440px and at the 1100px breakpoint, from a
  throwaway harness page that renders `PrsView` with `drawOf` data. The
  `visual.html` PRs fixtures (`state=design-adoption`,
  `state=shell&layout=m3prs`) crash on "reading 'waiting'" on main today, so
  they could not be used.
- `bun run check-station-rules` fails on main before this change
  (`lib/lanes/lane.ts:81: cannot see what stampOf reads`). This change does not
  touch that file.
- Follow-up from Brian, looking at it live:
  - Status is tinted by meaning again, icon and words together: amber for
    what waits on him (Review ready, Fix ready, asked/asks you), green for
    work in progress or fine (fixing, self-review, ready to merge, merging
    when green), red for failing or refused, ink for waiting on others
    (checks running, awaiting review), faint when nothing is happening (not
    asked, later).
  - The list is one CSS grid. The column labels, every group header and
    every row share its columns through subgrid.
  - The status column is as wide as its longest phrase, and Age, the press
    and the ⋯ follow it with even 20px gaps. A row with no press puts its ⋯
    right after its age.
  - Tier and project headers share one header: 12px above every group
    except the first, 4px down to the first row. The tier label sits on the
    # column, and the project label sits on the titles.
  - The two mode switches sit 24px apart, against 8px from each label to its
    switch.
- Second follow-up from Brian: every row reserves the 104px press slot,
  including Running and Idle rows with no press, so every ⋯ sits in one
  column. A press that appears only on hover shows in that slot. The layout
  and the 20px gaps are unchanged.
