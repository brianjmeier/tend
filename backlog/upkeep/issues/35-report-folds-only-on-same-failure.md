# UPK-35 — A report folds into another only when it is about the same failure

ID: UPK-35
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

`reports.file` folded four unrelated keeper reports into report 18 (the PR list
redesign), and R-84 reopened as "the same trouble came back" (R-85, from report
19). `foldOf` in `apps/daemon/src/reports/reports.ts` keyed on the last refused
or unknown call anywhere in the reporter's last five journaled calls, whether or
not the report was about it. The keeper's old `actions.upkeep.writeSpec` refusal
sat in that window, so every report it filed got the same fold key.

## What

- `foldOf` takes the report input. A failed call is the fold key only when it is
  the reporter's very last journaled call before filing, or when the report's
  title, tried, happened or evidence contains the first line of the call's
  answer, trimmed. Otherwise the evidence key folds as before; with no
  evidence, there is no fold. `fileByStation` is unchanged.
- New reports tests: an old refusal followed by two successful calls no longer
  folds an unrelated report (failed before the fix); a last-call refusal folds
  with an earlier report of it; a report quoting the answer folds when the
  refusal is not its last call. The evidence-only test is unchanged.

## Comments

- Landed in the commit that adds this ticket (size: install).
