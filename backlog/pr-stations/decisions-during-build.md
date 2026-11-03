# Decisions taken during the build

One line each: where the plan was wrong or silent, what was chosen. Anything Brian should look at again is also in `build-report.md`.

- Style ruling: "the PR sheet loses no class" cannot hold literally next to "an unimported lib module's class is absent". The PR sheet drops 34 tokens from 574321d85, none used: 14 appear only in test files, 9 only in `lib/ask-answer.tsx` (only Workers' view imports it), the rest are English words in daemon code (`visible`, `table`, `fixed`) or junk selectors. A script over every station's real import graph found 0 removed classes in any module the view reaches, against 7c30b905f.
