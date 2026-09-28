# Day computer-use QA — 2026-09-28

This is an observed desktop smoke result for the [Day QA plan](qa-plan.md),
not a pass for the full plan.

## Build and fixture

- Built and opened an isolated macOS debug preview from `2fc9d32acf56eb5ccc005ecd41a83f7cb0804d7b` (`codex/day-calendar-simplify`). The preview has private bundle ID `dev.tend.qa.391e1e15`, its own application data, and a disposable Day context. It did not replace the installed Tend app.
- The context uses a static QA calendar adapter with one event titled “All-day QA event,” no timed meetings, and no Google account or OAuth grant. The local day zone is `America/Argentina/Buenos_Aires`.
- This source commit precedes the PR's merge with current `main`; these observations do **not** verify the exact integrated PR head.
- The computer-use plugin failed to start its Node runtime before app selection. I operated the isolated native window with macOS mouse/keyboard events and captured that window with `screencapture` instead.

## Observed scenarios

| Flow | Result | Observation and evidence |
| --- | --- | --- |
| Open Day | Pass for this fixture | Day opened on the clock, with its own header, 0 blocks, and Wrap up at 17:00. |
| Calendar picker (part of C1) | Pass for static adapter | Opened Day's Calendars menu and selected “QA calendar” from the adapter's list. [Picker screenshot](evidence/desktop-calendar-picker.png). |
| All-day event (part of C3) | Pass for one event | Saving the selection showed **All day · 1** above the 09:00 clock. Pressing the row revealed “All-day QA event”; the timed lane remained empty. [Expanded screenshot](evidence/desktop-all-day-expanded.png). |
| Explicit AFK on and Back (part of A1) | Pass for manual toggle | AFK on displayed a persistent banner with the start time and Back. Back removed the banner and restored AFK off. [AFK on](evidence/desktop-afk-on.png) · [After Back](evidence/desktop-afk-back.png). |
| Goal and timed block (part of P1) | Pass for one Goal and block | Created repository-free “QA Goal,” cut “Review Day QA” from 09:00 to 10:00 as **Mine**, then attached the Goal through the block menu. The block and Goal appeared together in the clock. [Result screenshot](evidence/desktop-goal-block.png). |

The personal block displayed “Not started · Start needs a repository.” In this
fixture, the workflow profile manages repositories but none was attached to the
block. The block remained visible and editable. The stock Workers station also
showed “Failing” because this disposable context had no configured Worker
runtime; Worker scenarios were not exercised.

## Still unverified

The complete P1, C1, C3, and A1 scenarios need more than this smoke run.
Desktop Worker/Backlog handoffs, Needs you, command center, crowded layout,
meeting countdown, AFK doubles, persistence/restart, accessibility, live
calendar synchronization and writes, remote browser authorization, and phone
and iPad layouts have no computer-use result here. The [QA plan](qa-plan.md)
remains the checklist for those scenarios.
