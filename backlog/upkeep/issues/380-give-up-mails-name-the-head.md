# UPK-380 — A PR station's give-up mail names the head it stopped at

ID: UPK-380
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-519 (report 234). The Fixers lead got four "its worker gave up" mails for #4352's fix lane, at devbox mailbox revisions 101, 155, 156 and 161, and read them as one notice repeated at an unchanged head. The devbox mailbox and #4352's force-push history (7 Nov 23:32 → 7c6cddf7, 8 Nov 01:32 → 3cd41254, 17:17 → 439b38c7) show that each mail followed a new head, where a fresh fix worker again gave up without reporting. Each time, `isTroubleStanding` cleared the trouble on a real head change; nothing flapped at one head. The station was right and the mail misled: `stuckPr` (`lib/pr-station/store.ts`) said "the station stopped trying at this head" without saying which head.

## What

`stuckPr` names the head in both places. The first line reads "Station trouble on #4352 at 439b38c7 (… fix lane)" and the stop reads "the station stopped trying at head 439b38c7". The requestId key is unchanged, because each mail was a real, new event. Backlog's wording is untouched.

Test: `lib/pr-station/ticks.test.ts`, "each give-up mail names the head it stopped at, so a give-up after a push reads as new".

## Comments

- Landed in the commit carrying the trailer `R-519 · UPK-380`.
