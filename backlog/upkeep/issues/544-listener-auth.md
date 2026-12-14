# UPK-544 — pr.watch and fixer.owed sign in wherever pr.owes does

ID: UPK-544
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

On 0.1.77, `pr.watch` and `fixer.owed` failed for a missing sign-in, while a direct `pr.owes` on the same machine worked. A listener that cannot sign in stops watching, so its Fixer is never told of new work.

## How it is proved

`pr.watch` and `fixer.owed` reach GitHub with the same credentials `pr.owes` uses. When a sign-in is really missing, each says so in words and is not taken for an empty answer. Regression with controlled credentials only: a credential that `pr.owes` reads is read by both listeners, and a missing one is reported, not silent.

## Reports

Devbox, 3 filings. Last revision, report key prefix and build for each group

- 160 `dc7aa4d573c6` (0.1.77)
- 161 `b8e4f9ea1b87` (0.1.77)
- 162 `ef5a2d45317e` (0.1.77)

## Comments

14 December 2026. Nobody held this. Codex takes it after the Database lane (UPK-541 to 543).

14 December 2026, later. Triaged from the filings by Codex's lane, which holds UPK-541 to 546 as one lane.
