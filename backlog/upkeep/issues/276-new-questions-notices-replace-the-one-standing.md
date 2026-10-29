# UPK-276 — "N new questions" notices no longer stack; a new one replaces the one standing

ID: UPK-276
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-392 (report 230). Every time new station questions arrived, Brian got another "N new questions" notice beside the ones already standing, each saying the same thing at a different count.

In `packages/renderer/src/shell/AskNotices.tsx` the read effect did `setNotices((current) => [...current, noticeOf(fresh)])`, so each read that found fresh asks appended a separate Suggestion.

## What

- At most one notice stands. Every read rebuilds it from the rows of the standing notice that are still in the open listing plus the fresh rows: "one" when a single row is left, otherwise "many" with the full count. A read that drops rows without bringing fresh ones shrinks the notice the same way; when none are left it goes.
- Its key changes with its rows, so the toast re-renders at the new count. A notice holding a waiting ask keeps `ttl: null`. Dismiss and Open drop it as before.
- The desktop OS notification path (one `notifier.notify` per fresh row while unfocused) is unchanged.

## Comments

- Tests in `AskNotices.test.tsx`: two reads bringing asks from two sessions leave one `[data-ask-notice]` reading "2 new questions"; a third read whose listing dropped one shows the remaining ask's own notice; a waiting ask merged into a non-waiting notice removes its time-left bar.
- Landed in the commit that adds this ticket (R-392 · UPK-276).
