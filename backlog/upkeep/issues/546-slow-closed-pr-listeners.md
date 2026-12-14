# UPK-546 — A slow or closed pull request does not hold up its listener

ID: UPK-546
Status: needs-triage
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

Revisions 173–175, on 0.1.78, report listeners stalled on slow or closed pull requests. 0.1.78 carries UPK-524 (landed e2fdc796cc), so its fix missed this case. Stalled work across gardens ranks P0.

## How it is proved

Triage from the filings, then write the outcome here and move the ticket to `ready-for-agent`. A slow read is bounded and never a false success, as UPK-524 required. A closed pull request leaves the listener's set instead of being read again.

## Reports

Devbox, 3 filings.

- 173 `ac117850ceea` (0.1.78)
- 174 `1422e3157a78` (0.1.78)
- 175 `600b7f1ee095` (0.1.78)

## Comments

14 December 2026. Nobody held this. Codex takes it after UPK-545.
