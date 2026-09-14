# SDK-08 intake prompt boundary

Base baf949de; branch codex/generic-intake-prompt. Eight assigned product paths.
Rename IntakePrefill.goal to prompt, three consumer reads and both board producers.
Authored goal models, labels, action inputs, trimming/empty handling and links remain.
Merged configured ToolBody and desk composition preserved.

Sol behavior-first red: 7 worker tests passed, 1 failed because prompt prefill
left the Goal textbox empty. Green worker test now uses the actual presenter,
including trimming, empty omission, UI editing and authored goal dispatch.
Parent combined Workers/Shell run: 55 pass, 0 fail, 284 expectations. Initial
command also named a nonexistent kit runtime path; it did not run a third suite.
Correct renderer contexts/tend-view-runtime.test.ts run: 13 pass, 534 expectations.
Total 68 tests, 818 expectations. Shell failure-boundary fixtures log expected
errors; no failures. Sol core/UI/examples type checks passed. Parent check-deps
(including runtime ownership) and desktop/mobile builds passed; normal large-chunk
warnings retained. No new dependency or manifest/lock changes.

Chromium using real exported Workers presenter and WorkersView with isolated
TendViewProvider/dispatch fixture: desktop1440x900, tablet820x1180, phone390x844.
All filled the form from trimmed board text, accepted an edit, submitted exact
authored goal and link, and produced no page errors. Phone screenshot inspected.
Screenshots: /private/tmp/tend-intake-prompt-{desktop,tablet,phone}.png.
Local fixture initially had incorrect relative imports and lacked the @fs React
preamble; these harness errors were corrected before successful runs. Server stopped.
No live daemon, native device, installed upgrade or full-suite acceptance claimed.

No new product questions. Shared SDK-06 files still await Runtime release.
