ID: BOARD-8
Status: backlog
Landed:
Type: bug
Created: 2026-12-26
Project: boards

# A phone that never answers the design check is not asked for ever

**Why**: Before a design's scripts run on a phone, the app checks how the
phone frames a page. Where the check gets no answer, `useFramesHere`
(`apps/app/src/descriptions/region-kinds/page-frame.tsx`) starts it again at
once. On a phone that never answers, that is a new check every ten seconds
for as long as the page is open.

**What**:

- The check is tried a few times and then rests. The design shows without
  its scripts, and its line says so.
- One answer serves every design on the page.

**How to verify**:

- With an injected clock and a check that never answers, the checks stop
  after the last try, and the design's line says that its scripts do not run
  here.
- An answer on the second try runs the scripts.
