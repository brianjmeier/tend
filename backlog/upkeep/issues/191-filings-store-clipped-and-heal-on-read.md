# UPK-191 — A filing's title is clipped before it is stored, and one bad filing no longer takes the PRs station down

ID: UPK-191
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-291. From about 02:09Z on 2026-10-28 every `actions.prs.*` call on the devbox failed with `Invalid PR filings file.` A flake filing for #4097 had a 237-character title ("Flaky: <check>"), over `TITLE_AT_MOST = 200`. `withFlakeFiled` and `withFollowupsFiled` stored the raw request; `fileAndSpecOf` clipped it only when it was sent to Backlog. On the next open, `readFilings` rejected the whole file because of that one filing. ivory-otter repaired the file by hand.

## What

- `withFlakeFiled` and `withFollowupsFiled` store `fileAndSpecOf(request)`, the same request Backlog is sent.
- `readFilings(text, warn)` heals the file. A filing whose request `fileAndSpecOf` can make valid (an over-long title) is read clipped. Any other unreadable filing is dropped with one warning naming its PR and purpose. The rest of the file loads. A wrong version or file shape still throws.

Tests: `examples/stations/brian/stations/prs/filings.test.ts`. A 237-character flake or follow-up title is stored clipped to 200. An older file with an over-long title reads clipped. A file with corrupt filings reads the others and warns once for each one.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
