# UPK-544 — A listener keeps working credentials, and says so when they fail

ID: UPK-544
Status: needs-triage
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

Revisions 160–162, on 0.1.77, report listeners failing on authentication. No done ticket covers listener credentials.

## How it is proved

Triage from the filings: which listener, which credential, and what it did on failure. Write the outcome here and move the ticket to `ready-for-agent`. Regressions use controlled credentials only.

## Reports

Devbox, 3 filings. Last revision, report key prefix and build for each group

- 160 `dc7aa4d573c6` (0.1.77)
- 161 `b8e4f9ea1b87` (0.1.77)
- 162 `ef5a2d45317e` (0.1.77)

## Comments

14 December 2026. Nobody held this. Codex takes it after the Database lane (UPK-541 to 543).
