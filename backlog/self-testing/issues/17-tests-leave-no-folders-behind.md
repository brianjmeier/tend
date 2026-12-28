ID: QA-17
Status: backlog
Landed:
Type: task
Created: 2026-12-27
Project: self-testing

# Tests leave no folders behind

**Why**: About a day of test runs on one machine left 14,000 folders in its
temporary folder, some 6 GB: `tend-daemon*`, `tend-code*`,
`tend-antigravity-homes-*` and `tend-tpl*`. It is not known yet whether tests
that pass leave them, or only runs that were cut off.

**What**:

- Find out which runs leave them.
- One helper makes a test's folder and removes it.
- What a cut-off run left is removed by a later run, and only once the run
  that made it has ended.

**How to verify**:

- A run that passes leaves the temporary folder as it was.
- Two runs at once never remove each other's folders.
