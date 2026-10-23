# UPK-60 — `tend call` and `tend action` refuse stray arguments instead of dropping them

ID: UPK-60
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-119 (report 42): `tend call actions.prs.find '{"limit":3}'` ran the action
with empty input. `parseArguments` (`apps/cli/src/cli.ts`) collected every
bare argument as a positional, and `need` only checked there were enough of
them; `call` read `[name]`, `action` read `[stationId, name]`, and any extra
positional was dropped without a word. The caller got an answer to a
different question, which led to a wrong bug report (R-117's first version).

## What

- `need` is exact: a command given more positionals than its usage names is
  refused, "tend <command> takes <usage>; '<arg>' is extra." Commands that
  take input add "Pass input with --input '<json>' or k=v." Variadic bodies
  (`reply`, `send`, `prompt`) still take every word; `tools` and `comments`
  take at most one; `health`, `board`, `sessions` and `gateway` take none.
- `call` and `action` take one lone JSON object after their positionals as
  the input, the same as `--input`, when there is no `--input`. JSON beside
  `--input`, non-object JSON and bare words that are not k=v are refused.
- The usage text shows the lone JSON form for both.

## Comments

- Fixed in the commit that adds this ticket; tests in
  `apps/cli/src/cli.test.ts` ("stray arguments (R-119)"). Size: install.
