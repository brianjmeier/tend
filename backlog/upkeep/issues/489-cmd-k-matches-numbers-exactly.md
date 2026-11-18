# UPK-489 — Cmd K matches numbers exactly and lists each PR once

ID: UPK-489
Status: done
Type: bug
Created: 2026-11-18
Project: upkeep

## Why

R-714 (report 351). Brian typed 4455 in Cmd K to find PR #4455. The list offered #4459 (twice, under two PULL REQUESTS headers) and a session named #3455, plus 'PRs by @author' filter rows with no 4455 in them. "Filters here are totally broken."

- `packages/renderer/src/shell/search-match.ts` `typoHit` forgave one edit in any word of four or more characters, digits included, so 4455 matched 4459 and 3455. Numbers also matched mid-word (4455 inside v14455).
- The Reviewers and Fixers stations share one view (`examples/stations/brian/lib/pr-station/region.tsx`), so each presented its own "Pull requests" and "PR filters" sections, and a PR on both lists showed up twice.
- The filter rows' own words (author, project, "author") hold no digits; they reached a number query only through the digit typo forgiveness.
- #4455 is Brian's open draft. When a PR station's draw holds it, the query now puts its row first. Whether the live Fixers draw held it on 18 Nov could not be read from the clone.

## What

- A word that is all digits (after `#` is dropped) never takes typo forgiveness and matches only at a word start: the whole number or its prefix.
- Authored sections with the same label merge into one section. A row whose title another station already listed in that section is dropped; rows of one station that share a title all stay.
- Typo forgiveness for ordinary words is unchanged (R-559).
- Tests: `search-match.test.ts` (4455 against #4459, #3455, #4455, v14455, #44550; filter row with a digit count) and `palette-index.test.ts` "a PR number typed in ⌘K (R-714)" (PR row first, then the Worker naming it; no #4459 or #3455; filter rows only for their own words; one Pull requests section; same-titled rows of one station both stay).

## Comments

- Landed in the commit carrying `R-714 · UPK-489`.
