# UPK-209 — The Pull Requests list holds in a narrow pane: every title shows, the press and ⋯ stay inside

ID: UPK-209
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-310 (report 179). In a pane about 740 px wide, some PR rows showed no title, and on others only a cut-off project chip. The Push/Post/merge presses ran off the right edge, the ⋯ menu was off-screen, the column header wrapped into "Pull / request / Status", and the lead slot's Open was clipped. In `prs/line.tsx` the title column was `minmax(0,max-content)`, so under pressure it gave way to 0 before the max-content status, age and acts columns did. In the title cell the project chip, tags, plate word and author were `flex-none` siblings of the truncating title, so the title gave way first there too. The press slot was a fixed 104 px, and the list adapted only at one 1100 px container width.

## What

- The title column is `minmax(12ch,max-content)`, so wide panes look as they did before. Status, age and acts keep their content width.
- In the title cell the title is the truncating span (`data-title`). The fold chip, stacked-on, tags, plate word and author sit in one group after it that shrinks first (`shrink-[999]`) and drops whole chips onto a clipped second line, so no chip is sliced. The project chip stays whole before the title. All of them hide below 640 px.
- Below 640 px (`@max-[640px]/prs`): number and title on line one; status and age on line two; the press and ⋯ on the right across both lines. The press drops to its icon (the word becomes screen-reader-only, so the press keeps its name), and age and acts tighten their left padding.
- The column labels never wrap (`whitespace-nowrap`, `overflow-hidden`) and still hide below 1100 px.
- The lead slot (Open/Reset) and the mode switches wrap instead of clipping.
- The design-adoption fixture's PRs sample has long titles, a project chip, an author chip and an auto-merge tag, and its 800 px pane is now 740 px.

Tests: `prs/tend.view.test.tsx` covers three things: the title column and the truncating title span with the shrink-first group after it; the narrow layout's classes (status and age on line two, an icon-only press, the column labels hidden and not wrapping); and the wrapping lead slot. The mode-switch test now asserts wrapping. Measured in the visual harness at 1400, 1000, 740, 420 and 360 px: every title is visible, every press and ⋯ sits inside the pane, and nothing scrolls sideways.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
